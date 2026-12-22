import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { OcrParsedItem } from '../types';
import { cleanOcrFundName, extractShareClass } from '../utils/ocrLayoutParser';
import { serializeOcrLinesToCoordText } from '../utils/ocrCoordSerializer';
import { inferMarketType } from '../utils/marketRules';
import { runOfflineChineseOcr } from './offlineOcr';
import { matchFundCodeWithShareClass } from './ocrService';

export type TextLlmPresetId = 'zhipu' | 'siliconflow' | 'custom';

export interface TextLlmPreset {
  id: TextLlmPresetId;
  label: string;
  baseUrl: string;
  defaultModel: string;
  altModels?: string[];
  badge?: string;
  note: string;
}

export const TEXT_LLM_PRESETS: TextLlmPreset[] = [
  {
    id: 'zhipu',
    label: '智谱免费',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4.5-flash',
    altModels: ['glm-4-flash'],
    badge: '推荐',
    note: '国内直连免费额度高，支持 GLM-4.5-Flash / GLM-4-Flash',
  },
  {
    id: 'siliconflow',
    label: '硅基流动免费',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen3-8B',
    altModels: ['Qwen/Qwen2.5-7B-Instruct'],
    note: '支持 Qwen3-8B 等免费开源模型（会自动剥离 <think> 标签）',
  },
  {
    id: 'custom',
    label: '自定义',
    baseUrl: '',
    defaultModel: '',
    note: '任意 OpenAI 兼容 /chat/completions 接口',
  },
];

export interface TextLlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export class TextLlmParseError extends Error {
  coordText: string;
  rawResponse: string;
  constructor(message: string, coordText: string, rawResponse = '') {
    super(message);
    this.name = 'TextLlmParseError';
    this.coordText = coordText;
    this.rawResponse = rawResponse;
  }
}

export const ALIPAY_COORD_SYSTEM_PROMPT = `你是支付宝「全部持有」基金持仓截图的坐标文本结构化解析助手。
输入是端侧离线 OCR 提取的行级归一化坐标文本，格式为：[y=0.xx, x=0.xx] 文本内容（同一行用 | 分隔，y/x 范围 0.00~1.00）。

请严格遵守以下规则，只输出一个纯 JSON 数组，严禁输出任何解释、寒暄或多余文字：

1. **切掉表头上方**：忽略「名称/金额」（或类似表头行）以上的状态栏时间、导航栏以及被裁切露出半截的顶部残字/图标。
2. **修复常见 OCR 错字（严禁胡乱补后缀）**：
   - 将 \`QDIDC\` / \`(QDIDC\` 修正为 \`(QDII)C\`
   - 将 \`QDIDA\` / \`(QDIDA\` 修正为 \`(QDII)A\`
   - 将 \`(DII)A\` 修正为 \`(QDII)A\`，\`(DII)C\` 修正为 \`(QDII)C\`
   - 如果原名称本身就没有 A/C/E 后缀（例如 \`国泰纳斯达克100指数(QDII)\`），必须保持原样，严禁自行补 A 或 C！
   - 同名不同份额（如 \`南方纳斯达克100指数(QDII)A\` 和 \`南方纳斯达克100指数(QDII)C\`）必须作为两条独立记录全部保留。
3. **按 X 坐标严格对齐 4 列**：
   - 依据表头「名称/金额」「日收益」「持有收益」「累计收益」的 X 坐标，分别提取每条持仓的：
     * \`hold_amount\`: 左侧无符号正数金额（去掉逗号、¥）
     * \`daily_profit\`: 「日收益」列数值（亏损为负数，缺失为 null）
     * \`hold_profit\`: 「持有收益」列数值（亏损为负数，缺失为 null）
     * \`total_profit\`: 「累计收益」列数值（亏损为负数，缺失为 null）
     * \`hold_profit_rate\`: 可选，下方小字百分比收益率（如 "-2.91%"，缺失为 null）
   - **严禁左移串列**：如果某一列为空（例如「余额宝」中间没有持有收益，最右侧数字在累计收益列），必须把 \`hold_profit\` 填为 \`null\`，把最右侧数字填进 \`total_profit\`！
4. **过滤标签噪声与标记现金项**：
   - 跳过 \`基金\`、\`进阶理财\`、\`定投\`、\`金选指数基金\`、\`指数基金\`、\`占比 X.XX%\`、\`今日收益更新\`、\`昨日收益更新\`、推广横幅等非持仓数据。
   - 对于 \`余额宝\`、\`灵活取用\`、\`活期\` 等货币/现金理财项，输出 \`"asset_type": "cash"\`；普通公募/ETF联接/指数基金输出 \`"asset_type": "fund"\`。

输出 JSON 数组字段规范（纯 JSON，无 Markdown 围栏）：
[
  {
    "fund_name": "南方纳斯达克100指数(QDII)C",
    "fund_code": "",
    "asset_type": "fund",
    "hold_amount": 316.59,
    "daily_profit": 0.82,
    "hold_profit": 1.59,
    "total_profit": 12.46,
    "hold_profit_rate": "+0.50%"
  }
]`;

export function buildCoordUserPrompt(coordText: string): string {
  return `以下是端侧 ML Kit 提取的持仓截图行级归一化坐标文本，请严格按规则解析为 JSON 数组：\n\n${coordText}`;
}

export function buildCopyablePromptPackage(coordText: string): string {
  return `${ALIPAY_COORD_SYSTEM_PROMPT}\n\n---\n${buildCoordUserPrompt(coordText)}`;
}

function parseNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed || /^null$/i.test(trimmed) || /^--+$/.test(trimmed) || trimmed.includes('%')) {
      return null;
    }
    const cleaned = trimmed.replace(/－/g, '-').replace(/[¥￥,\s+]/g, '');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const CASH_ITEM_RE = /(余额宝|灵活取用|零钱通|活期|朝朝宝|天天宝|小金库|现金宝)/;

/**
 * Fault-tolerant cleaner for text-only LLM responses:
 * 1. Strips `<think>...</think>` reasoning blocks (Qwen3 / DeepSeek-R1 etc.).
 * 2. Strips Markdown code fences (` ```json ... ``` `).
 * 3. Extracts from first `[` to last `]` and runs JSON.parse.
 * 4. Cleans QDII OCR typos WITHOUT inventing missing A/C suffixes.
 * 5. Preserves `hold_profit: null` when missing (never shifts total_profit into hold_profit!).
 */
export function cleanAndParseLlmJson(
  rawResponse: string,
  defaultAccountName = '支付宝',
  coordText = ''
): OcrParsedItem[] {
  if (!rawResponse || !rawResponse.trim()) {
    throw new TextLlmParseError('模型返回内容为空', coordText, rawResponse);
  }

  // 1. Strip <think>...</think> blocks
  let cleaned = rawResponse.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  // 2. Strip Markdown code fences
  cleaned = cleaned.replace(/```json\s*/gi, '').replace(/```/g, '').trim();

  // 3. Slice outermost JSON array brackets
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw new TextLlmParseError(
      '模型返回文本中未找到有效的 JSON 数组（缺少 [ ... ]）',
      coordText,
      rawResponse
    );
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(cleaned.slice(start, end + 1));
  } catch (err) {
    throw new TextLlmParseError(
      `JSON 解析失败：${err instanceof Error ? err.message : String(err)}`,
      coordText,
      rawResponse
    );
  }

  if (!Array.isArray(parsedUnknown)) {
    throw new TextLlmParseError('解析结果不是 JSON 数组', coordText, rawResponse);
  }

  const now = Date.now();
  const items: OcrParsedItem[] = [];

  parsedUnknown.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const rawName = String(obj.fund_name ?? obj.fundName ?? obj.name ?? '').trim();
    if (!rawName) return;

    const fundName = cleanOcrFundName(rawName);
    const rawCode = String(obj.fund_code ?? obj.fundCode ?? '')
      .replace(/\D/g, '')
      .slice(0, 6);
    const holdAmount = parseNullableNumber(obj.hold_amount ?? obj.marketValue ?? obj.amount) ?? 0;
    if (holdAmount <= 0) return;

    const dailyProfit = parseNullableNumber(obj.daily_profit ?? obj.dailyProfit);
    const holdProfit = parseNullableNumber(obj.hold_profit ?? obj.holdingProfit);
    const totalProfit = parseNullableNumber(obj.total_profit ?? obj.totalProfit);
    const holdProfitRate =
      obj.hold_profit_rate !== undefined && obj.hold_profit_rate !== null
        ? String(obj.hold_profit_rate)
        : null;

    const declaredType = String(obj.asset_type ?? obj.assetType ?? '').toLowerCase();
    const isCash = declaredType === 'cash' || CASH_ITEM_RE.test(fundName);
    const assetType: 'fund' | 'cash' = isCash ? 'cash' : 'fund';
    const marketType = isCash ? 'bond' : inferMarketType(fundName, rawCode);

    items.push({
      id: `ocr-llm-${now}-${idx}-${Math.floor(Math.random() * 1000)}`,
      // Cash/money-market items default unchecked so they don't mix into index fund holdings!
      selected: !isCash && holdAmount > 0,
      fundName,
      fundCode: rawCode,
      marketType,
      accountName: defaultAccountName,
      marketValue: holdAmount,
      holdingProfit: holdProfit ?? 0,
      profitMissing: holdProfit === null,
      dailyProfitHint: dailyProfit,
      totalProfitHint: totalProfit,
      holdProfitRate,
      assetType,
      confidence: isCash ? 0.9 : rawCode ? 0.95 : 0.88,
    });
  });

  return items;
}

/**
 * Deduplicate merged multi-screenshot OCR items.
 * Key = 6-digit fundCode (when present) OR normalized full fundName (preserving A/C/E suffix!).
 * Guarantees `南方纳斯达克100指数(QDII)A` and `南方纳斯达克100指数(QDII)C` NEVER overwrite each other.
 */
export function dedupeOcrItems(items: OcrParsedItem[]): OcrParsedItem[] {
  const seen = new Map<string, OcrParsedItem>();
  for (const it of items) {
    const cleanName = cleanOcrFundName(it.fundName).toUpperCase();
    const key = /^\d{6}$/.test(it.fundCode) ? `CODE:${it.fundCode}` : `NAME:${cleanName}`;
    if (!seen.has(key)) {
      seen.set(key, it);
    }
  }
  return Array.from(seen.values());
}

async function postOpenAiChatDual(
  config: TextLlmConfig,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  timeoutMs = 25_000,
  maxTokens = 2048
): Promise<{ ok: boolean; status: number; text: string }> {
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const apiKey = config.apiKey.trim();
  const model = config.model.trim();
  if (!baseUrl || !apiKey || !model) {
    throw new Error('尚未完整配置纯文本大模型（Base URL / API Key / 模型名），请前往「工具 → 偏好与数据备份」填写');
  }

  const chatUrl = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const body = {
    model,
    temperature: 0,
    max_tokens: maxTokens,
    messages,
  };
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };

  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.post({
      url: chatUrl,
      headers,
      data: body,
      connectTimeout: 15_000,
      readTimeout: timeoutMs,
    });
    const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
    return { ok: res.status >= 200 && res.status < 300, status: res.status, text };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(chatUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return { ok: res.ok, status: res.status, text: await res.text() };
  } finally {
    window.clearTimeout(timer);
  }
}

function extractChatContent(rawHttpText: string): string {
  const json = JSON.parse(rawHttpText) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (json?.error?.message) {
    throw new Error(json.error.message);
  }
  return json?.choices?.[0]?.message?.content || '';
}

/**
 * Connectivity test button in ToolsTab: minimal 1-line request with 25s timeout.
 */
export async function testTextLlmConnectivity(
  config: TextLlmConfig
): Promise<{ ok: boolean; latencyMs: number; reply: string }> {
  const t0 = Date.now();
  const res = await postOpenAiChatDual(
    config,
    [{ role: 'user', content: '请只回复：OK' }],
    25_000,
    32
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}：${res.text.slice(0, 180)}`);
  }
  const reply = extractChatContent(res.text).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  return {
    ok: true,
    latencyMs: Date.now() - t0,
    reply: reply.slice(0, 40) || 'OK',
  };
}

/**
 * Send compact coordinate text ONLY (zero images uploaded!) to configured text-only LLM.
 */
export async function parseCoordTextWithTextLlm(
  coordText: string,
  config: TextLlmConfig,
  defaultAccountName = '支付宝'
): Promise<{ items: OcrParsedItem[]; rawResponse: string }> {
  const res = await postOpenAiChatDual(
    config,
    [
      { role: 'system', content: ALIPAY_COORD_SYSTEM_PROMPT },
      { role: 'user', content: buildCoordUserPrompt(coordText) },
    ],
    25_000,
    2500
  );

  if (!res.ok) {
    throw new TextLlmParseError(
      `大模型接口返回 HTTP ${res.status}：${res.text.slice(0, 180)}`,
      coordText,
      res.text
    );
  }

  let content = '';
  try {
    content = extractChatContent(res.text);
  } catch (err) {
    throw new TextLlmParseError(
      `响应结构解析失败：${err instanceof Error ? err.message : String(err)}`,
      coordText,
      res.text
    );
  }

  const items = cleanAndParseLlmJson(content, defaultAccountName, coordText);
  return { items, rawResponse: content };
}

/**
 * Complete hybrid batch pipeline for 1 or more screenshots:
 * For each image:
 *   1. On-device ML Kit offline Chinese OCR (Line-level bounding boxes)
 *   2. Normalize to [0.00..1.00] compact coordinate text
 *   3. If text LLM is configured -> call text-only LLM (never sends image!)
 *   4. Match 6-digit fund code via Eastmoney FundSearch with strict A/C/E suffix check
 *   5. Merge & deduplicate across multiple screenshots preserving A/C coexistence
 */
export async function recognizeHoldingsBatchHybrid(
  files: File[],
  config: TextLlmConfig,
  defaultAccountName = '支付宝',
  onProgress?: (msg: string) => void
): Promise<{
  items: OcrParsedItem[];
  combinedCoordText: string;
  rawResponses: string[];
  rawHint: string;
}> {
  if (files.length === 0) {
    throw new Error('请至少选择 1 张持仓截图');
  }

  const hasLlmConfig = Boolean(
    config.baseUrl.trim() && config.apiKey.trim() && config.model.trim()
  );

  const coordParts: string[] = [];
  const rawResponses: string[] = [];
  const allItems: OcrParsedItem[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const tag = files.length > 1 ? `(${i + 1}/${files.length}) ` : '';
    onProgress?.(`${tag}正在运行端侧 ML Kit 提取行级坐标文本...`);

    const ocrOut = await runOfflineChineseOcr(file);
    const coordText = serializeOcrLinesToCoordText(
      ocrOut.boxes,
      ocrOut.imageWidth,
      ocrOut.imageHeight
    );
    if (!coordText.trim()) {
      throw new TextLlmParseError(
        `第 ${i + 1} 张截图未识别到任何文字，请确认截图清晰`,
        ''
      );
    }

    coordParts.push(
      files.length > 1 ? `=== 截图 ${i + 1} (${file.name}) ===\n${coordText}` : coordText
    );

    if (!hasLlmConfig) {
      // Strictly NO mock fallback! Carry the extracted coordText so the user can copy it manually!
      if (i === files.length - 1) {
        throw new TextLlmParseError(
          '尚未配置免费纯文本大模型 API Key。你可以前往「工具」一键选择「智谱免费 / 硅基流动免费」填入 Key，或直接点击下方「复制坐标文本 + Prompt」去任意免费对话模型粘贴并导回 JSON。',
          coordParts.join('\n\n')
        );
      }
      continue;
    }

    onProgress?.(`${tag}正在发送坐标文本至 ${config.model} 解析持仓...`);
    const { items, rawResponse } = await parseCoordTextWithTextLlm(
      coordText,
      config,
      defaultAccountName
    );
    rawResponses.push(rawResponse);
    allItems.push(...items);
  }

  const deduped = dedupeOcrItems(allItems);

  // Match 6-digit fund codes via Eastmoney FundSearch (strictly verifying A/C/E suffix!)
  onProgress?.(`正在为 ${deduped.length} 项记录匹配东财 6 位基金代码与份额后缀...`);
  const enriched = await Promise.all(
    deduped.map(async (item): Promise<OcrParsedItem> => {
      if (item.assetType === 'cash') {
        return item;
      }
      const targetClass = extractShareClass(item.fundName);
      const matched = await matchFundCodeWithShareClass(item.fundName, item.fundCode);
      // Strictly verify trailing A/C/E suffix consistency
      const classMismatch = Boolean(
        targetClass && matched.matchedShareClass && targetClass !== matched.matchedShareClass
      );
      const finalCode = classMismatch ? '' : matched.code;
      return {
        ...item,
        fundCode: finalCode,
        marketType: matched.marketType,
        confidence: classMismatch ? Math.min(item.confidence, 0.65) : item.confidence,
      };
    })
  );

  const fundCount = enriched.filter((i) => i.assetType !== 'cash').length;
  const cashCount = enriched.filter((i) => i.assetType === 'cash').length;
  const missingCodeCount = enriched.filter((i) => i.assetType !== 'cash' && !i.fundCode).length;

  return {
    items: enriched,
    combinedCoordText: coordParts.join('\n\n'),
    rawResponses,
    rawHint: `端侧 ML Kit + ${config.model} 已合并识别 ${files.length} 张截图：${fundCount} 只基金${
      cashCount > 0 ? ` + ${cashCount} 项现金（已默认取消勾选）` : ''
    }${missingCodeCount > 0 ? ` · ${missingCodeCount} 只缺代码已标黄` : ''} · 仅上传坐标文本，未上传原图`,
  };
}
