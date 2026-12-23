import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { OcrParsedItem } from '../types';
import { FUND_PRESETS } from '../utils/fundCatalog';
import { inferMarketType } from '../utils/marketRules';
import { runOfflineChineseOcr } from './offlineOcr';
import { cleanOcrFundName, extractShareClass, parseOcrLayout } from '../utils/ocrLayoutParser';
import { searchFundsEastmoney } from './marketApi';

/**
 * Vision LLM / OCR structured extraction prompt.
 * Strictly distinguishes cumulative holding profit (持有收益) from daily profit (日收益 / 昨日收益).
 */
export const OCR_EXTRACTION_PROMPT = `你是一个专业的金融基金持仓截图识别助手。
请仔细识别图片中的【全部基金持仓条目】（不要遗漏任何一只，包括美股/QDII、A股、港股、黄金、债券等），并严格只输出一个 JSON 数组，不要包含任何解释文字或多余内容。

【极其重要：严格区分「持有收益」与「日收益」】
- "hold_profit" 只能填写截图中明确标注为「持有收益 / 累计收益 / 累计盈亏」的数值（亏损为负数）。
- 如果截图中只显示「金额 + 日收益（或昨日收益 / 当日盈亏）」而【没有】累计持有收益，则必须把 "hold_profit" 填为 null，严禁把日收益误填进 hold_profit！
- 如果截图中同时有日收益，可填入可选字段 "daily_profit" 供用户参考；没有则填 null。

每项包含以下字段：
- "fund_code": 字符串，6位基金代码；若截图未显示代码请根据基金名称推断，无法确定时填 ""
- "fund_name": 字符串，基金名称（保持完整简称）
- "hold_amount": 数字，当前持有金额（元），去掉千分位逗号和 ¥ 符号
- "hold_profit": 数字或 null，累计持有收益（元），未展示时必须为 null
- "daily_profit": 数字或 null，昨日收益/日收益（元），仅参考

严格输出格式（字段结构）：
[
  { "fund_code": "6位代码", "fund_name": "基金简称", "hold_amount": 0.00, "hold_profit": 0.00, "daily_profit": null },
  { "fund_code": "6位代码", "fund_name": "另一基金简称", "hold_amount": 0.00, "hold_profit": null, "daily_profit": 0.00 }
]`;

export interface OcrServiceOptions {
  apiEndpoint?: string;
  provider?: 'openai' | 'gemini';
  apiBaseUrl?: string;
  apiKey?: string;
  model?: string;
  defaultAccountName?: string;
}

/**
 * Parse raw JSON array string returned by a Vision LLM or OCR endpoint.
 * Detects missing `hold_profit` (null/undefined) and marks `profitMissing: true`
 * so the review UI highlights it for manual completion instead of misusing daily profit.
 */
export function parseOcrJsonResponse(
  rawText: string,
  defaultAccountName = '支付宝'
): OcrParsedItem[] {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    return [];
  }

  const arr = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
  if (!Array.isArray(arr)) return [];

  return arr
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry, idx) => {
      const rawName = String(entry.fund_name ?? entry.fundName ?? '').trim();
      let rawCode = String(entry.fund_code ?? entry.fundCode ?? '').replace(/\D/g, '').slice(0, 6);
      const rawAmount = parseNumericField(entry.hold_amount ?? entry.marketValue ?? entry.amount) ?? 0;

      const rawProfitCandidate = entry.hold_profit ?? entry.holdingProfit ?? entry.profit;
      const parsedProfit = parseNumericField(rawProfitCandidate);
      const profitMissing = parsedProfit === null;

      const dailyProfitHint = parseNumericField(entry.daily_profit ?? entry.dailyProfit ?? entry.yesterday_profit);

      const matchedPreset =
        (rawCode && FUND_PRESETS.find((f) => f.code === rawCode)) ||
        FUND_PRESETS.find(
          (f) =>
            rawName &&
            (f.name.includes(rawName) ||
              rawName.includes(f.shortName.replace(/[AC]$/, '')) ||
              f.shortName.includes(rawName))
        );

      if (!rawCode && matchedPreset) {
        rawCode = matchedPreset.code;
      }
      const fundName = rawName || matchedPreset?.name || `未命名基金 ${idx + 1}`;
      const marketType = matchedPreset?.marketType || inferMarketType(fundName, rawCode);

      return {
        id: `ocr-${Date.now()}-${idx}`,
        selected: rawAmount > 0,
        fundCode: rawCode,
        fundName,
        marketType,
        accountName: String(entry.account_name ?? entry.accountName ?? defaultAccountName),
        marketValue: rawAmount,
        holdingProfit: parsedProfit ?? 0,
        profitMissing,
        dailyProfitHint,
        confidence: rawCode ? 0.96 : 0.82,
      };
    })
    .filter((it) => it.fundName.length > 0);
}

function fileToBase64(file: File): Promise<{ mimeType: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('图片读取失败'));
        return;
      }
      const header = result.slice(0, commaIdx);
      const mimeMatch = header.match(/data:([^;]+);base64/);
      resolve({
        mimeType: mimeMatch?.[1] || file.type || 'image/jpeg',
        data: result.slice(commaIdx + 1),
      });
    };
    reader.onerror = () => reject(new Error('图片读取异常'));
    reader.readAsDataURL(file);
  });
}

async function postJsonDual(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>
): Promise<{ ok: boolean; status: number; text: string }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.post({
      url,
      headers: { 'Content-Type': 'application/json', ...headers },
      data: body,
      connectTimeout: 20_000,
      readTimeout: 45_000,
    });
    const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
    return { ok: res.status >= 200 && res.status < 300, status: res.status, text };
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
}

/**
 * Send screenshot image + strict Vision LLM prompt to the configured API.
 * Strictly NO silent fallback to mock data! Throws explicit error if unconfigured or request fails.
 */
export async function recognizeHoldingsScreenshot(
  file: File,
  options?: OcrServiceOptions
): Promise<{ items: OcrParsedItem[]; source: 'api'; rawHint: string }> {
  const defaultAccount = inferAccountFromFileName(file.name, options?.defaultAccountName);

  const baseUrl = (options?.apiBaseUrl || '').trim().replace(/\/+$/, '');
  const apiKey = (options?.apiKey || '').trim();
  const model = (options?.model || '').trim();
  const provider = options?.provider || 'openai';
  const legacyEndpoint = (options?.apiEndpoint || '').trim();

  // Case 1: OpenAI-compatible or Gemini Vision LLM config
  if (baseUrl && apiKey) {
    const { mimeType, data: base64 } = await fileToBase64(file);

    if (provider === 'gemini') {
      const targetModel = model || 'gemini-2.0-flash';
      const url = `${baseUrl}/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await postJsonDual(url, {}, {
        contents: [
          {
            parts: [
              { text: OCR_EXTRACTION_PROMPT },
              { inline_data: { mime_type: mimeType, data: base64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0 },
      });

      if (!res.ok) {
        throw new Error(`Gemini 视觉接口返回 HTTP ${res.status}：${res.text.slice(0, 160)}`);
      }
      const json = JSON.parse(res.text) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawContent = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n') || '';
      const items = parseOcrJsonResponse(rawContent, defaultAccount);
      if (items.length === 0) {
        throw new Error('模型已响应但未解析出有效基金 JSON 数组，请确认截图清晰且包含基金名称与金额');
      }
      const missingCount = items.filter((i) => i.profitMissing).length;
      return {
        items,
        source: 'api',
        rawHint:
          missingCount > 0
            ? `已识别 ${items.length} 只基金（${missingCount} 只截图仅含日收益/缺持有收益，已高亮提示补填）。`
            : `已通过 Gemini 视觉模型识别 ${items.length} 只基金，请人工核对后入库。`,
      };
    }

    // OpenAI-compatible Vision Chat Completions (supports OpenAI, SiliconFlow, Qwen-VL, DeepSeek, OneAPI, etc.)
    const targetModel = model || 'gpt-4o-mini';
    const chatUrl = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`;
    const res = await postJsonDual(
      chatUrl,
      { Authorization: `Bearer ${apiKey}` },
      {
        model: targetModel,
        temperature: 0,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: OCR_EXTRACTION_PROMPT },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${base64}` },
              },
            ],
          },
        ],
      }
    );

    if (!res.ok) {
      throw new Error(`视觉接口返回 HTTP ${res.status}：${res.text.slice(0, 160)}`);
    }
    const json = JSON.parse(res.text) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = json?.choices?.[0]?.message?.content || '';
    const items = parseOcrJsonResponse(rawContent, defaultAccount);
    if (items.length === 0) {
      throw new Error('模型已响应但未解析出有效基金 JSON 数组，请确认截图清晰且模型支持视觉输入');
    }
    const missingCount = items.filter((i) => i.profitMissing).length;
    return {
      items,
      source: 'api',
      rawHint:
        missingCount > 0
          ? `已识别 ${items.length} 只基金（${missingCount} 只截图仅含日收益/缺持有收益，已高亮提示补填）。`
          : `已通过视觉模型（${targetModel}）识别 ${items.length} 只基金，请核对后入库。`,
    };
  }

  // Case 2: Legacy custom multipart OCR endpoint
  if (legacyEndpoint) {
    const formData = new FormData();
    formData.append('image', file);
    formData.append('prompt', OCR_EXTRACTION_PROMPT);
    const res = await fetch(legacyEndpoint, { method: 'POST', body: formData });
    if (!res.ok) {
      throw new Error(`自定义 OCR 接口返回 HTTP ${res.status}`);
    }
    const rawText = await res.text();
    const items = parseOcrJsonResponse(rawText, defaultAccount);
    if (items.length === 0) {
      throw new Error('自定义 OCR 接口未返回有效的基金 JSON 数组');
    }
    return {
      items,
      source: 'api',
      rawHint: `已通过自定义 OCR 接口识别 ${items.length} 只基金，请人工核对后入库。`,
    };
  }

  // Strictly NO silent demo fallback!
  throw new Error(
    '尚未配置视觉识别接口。请先前往「工具 → 偏好与数据备份」填写 API Base URL、API Key 与模型名（支持 OpenAI 兼容 / Gemini 视觉格式）。'
  );
}

function parseNumericField(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (!trimmed || /^null$/i.test(trimmed) || trimmed === '--') return null;
    const cleaned = trimmed.replace(/[¥￥,\s]/g, '').replace(/^\+/, '');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function inferAccountFromFileName(name: string, fallback = '支付宝'): string {
  const lower = name.toLowerCase();
  if (lower.includes('tiantian') || name.includes('天天')) return '天天基金';
  if (lower.includes('licaitong') || lower.includes('wechat') || name.includes('理财通') || name.includes('微信')) {
    return '理财通';
  }
  if (lower.includes('alipay') || name.includes('支付宝')) return '支付宝';
  return fallback;
}

const CORE_THEME_TOKENS = [
  '纳斯达克科技',
  '纳斯达克100',
  '标普500等权重',
  '标普500',
  '日经225',
  '恒生科技',
  '恒生指数',
  '沪深300',
  '创业板',
  '科创50',
  '中证500',
  '中证1000',
  '纳指科技',
  '纳指100',
  '黄金',
  '红利',
];

const BOND_OR_CASH_WORDS = ['纯债', '短债', '债券', '债', '货币', '现金', '存单', '理财'];

function normalizeThemeAlias(s: string): string {
  return s
    .replace(/纳指科技/g, '纳斯达克科技')
    .replace(/纳指100/g, '纳斯达克100')
    .replace(/纳指/g, '纳斯达克')
    .replace(/[（()）\[\]【】\s]/g, '')
    .toLowerCase();
}

/**
 * Fuzzy-match a fund name against Eastmoney FundSearch API while strictly checking:
 * 1. Core theme tokens (e.g. 纳斯达克科技 / 纳斯达克100 / 标普500 / 日经225)
 * 2. Excluding bond / money-market funds when querying equity / QDII funds
 * 3. Preferring RMB share class (人民币) over USD (美元现汇 / 美元) unless queried
 * 4. Strict trailing share class (A / C / E / H / I / Y) so A/C classes are NEVER confused!
 */
export async function matchFundCodeWithShareClass(
  fundName: string,
  existingCode = ''
): Promise<{ code: string; matchedName: string; marketType: OcrParsedItem['marketType']; matchedShareClass: string }> {
  const targetClass = extractShareClass(fundName);
  const cleanQuery = fundName
    .replace(/[（()）\[\]【】]/g, '')
    .replace(/ETF联接/gi, '联接')
    .replace(/QDII-?LOF/gi, '')
    .trim();

  if (/^\d{6}$/.test(existingCode)) {
    const preset = FUND_PRESETS.find((f) => f.code === existingCode);
    const mt = preset?.marketType || inferMarketType(fundName, existingCode);
    return {
      code: existingCode,
      matchedName: preset?.name || fundName,
      marketType: mt,
      matchedShareClass: extractShareClass(preset?.name || fundName),
    };
  }

  const normQuery = normalizeThemeAlias(cleanQuery);
  const requiredThemes = CORE_THEME_TOKENS.filter((t) => normQuery.includes(normalizeThemeAlias(t)));
  const primaryTheme = requiredThemes[0] ? normalizeThemeAlias(requiredThemes[0]) : '';
  const queryIsBondOrCash = BOND_OR_CASH_WORDS.some((w) => normQuery.includes(w));
  const queryMentionsUsd = /美元|usd/i.test(fundName);

  const scoreCandidate = (candName: string): number => {
    const candClass = extractShareClass(candName);
    const normCand = normalizeThemeAlias(candName);
    let score = 0;

    // 1. Strict core theme token check
    if (primaryTheme) {
      if (normCand.includes(primaryTheme)) {
        score += 60;
      } else {
        // Hard reject unrelated funds when a clear theme exists
        return -500;
      }
    }
    // Check extra themes (e.g. 等权重)
    for (const theme of requiredThemes.slice(1)) {
      if (normCand.includes(normalizeThemeAlias(theme))) score += 20;
    }

    // 2. Reject bond / money-market funds when query is equity / QDII / index
    if (!queryIsBondOrCash && BOND_OR_CASH_WORDS.some((w) => normCand.includes(w))) {
      return -500;
    }

    // 3. Strict share-class preservation: strong bonus on exact match, heavy penalty on mismatch!
    if (targetClass && candClass) {
      if (targetClass === candClass) score += 50;
      else score -= 120;
    } else if (!targetClass && candClass) {
      score -= 15;
    }

    // 4. Currency class preference: strongly prefer 人民币 over 美元现汇 / 美元
    if (!queryMentionsUsd) {
      if (candName.includes('人民币')) score += 28;
      if (/美元现汇|美元现钞|美元/.test(candName)) score -= 65;
    }

    // 5. Exact / substring / company prefix match
    if (normQuery === normCand) score += 45;
    else if (normCand.includes(normQuery) || normQuery.includes(normCand)) score += 25;

    // Company prefix (first 2-4 Chinese chars)
    const companyPrefix = normQuery.slice(0, 2);
    if (companyPrefix.length === 2 && normCand.startsWith(companyPrefix)) {
      score += 20;
    }

    let shared = 0;
    for (let i = 0; i < Math.min(normQuery.length, normCand.length); i++) {
      if (normQuery[i] === normCand[i]) shared += 1;
    }
    score += shared * 1.5;
    return score;
  };

  // Build search keyword (prefer shorter clean theme + company when OCR name is very long)
  const searchKeyBase = cleanQuery.replace(/QDII/gi, '').replace(/[ACEHIY]类?$/i, '').trim() || cleanQuery;
  const searchKeys = [searchKeyBase];
  if (searchKeyBase.includes('市值加权')) {
    searchKeys.push(searchKeyBase.replace(/市值加权/g, '').trim());
  }

  // 1. Live Eastmoney FundSearch fuzzy match
  for (const key of searchKeys) {
    if (!key) continue;
    try {
      const searchRes = await searchFundsEastmoney(key, 4500);
      if (searchRes.results.length > 0) {
        const ranked = [...searchRes.results].sort((x, y) => scoreCandidate(y.name) - scoreCandidate(x.name));
        const best = ranked[0];
        const bestScore = scoreCandidate(best.name);
        if (bestScore >= 60) {
          return {
            code: best.code,
            matchedName: best.name,
            marketType: best.marketType,
            matchedShareClass: extractShareClass(best.name),
          };
        }
      }
    } catch {
      // Proceed to next search key or local static metadata catalog
    }
  }

  // 2. Local static metadata catalog match (codes/names only, strict theme + A/C/E check)
  const presetRanked = [...FUND_PRESETS].sort((x, y) => scoreCandidate(y.name) - scoreCandidate(x.name));
  const bestPreset = presetRanked[0];
  if (bestPreset && scoreCandidate(bestPreset.name) >= 80) {
    return {
      code: bestPreset.code,
      matchedName: bestPreset.name,
      marketType: bestPreset.marketType,
      matchedShareClass: extractShareClass(bestPreset.name),
    };
  }

  // Unmatched -> return empty code so review UI flags it for manual confirmation
  return {
    code: '',
    matchedName: fundName,
    marketType: inferMarketType(fundName, ''),
    matchedShareClass: targetClass,
  };
}

export class OfflineOcrBatchError extends Error {
  rawBoxDebugText: string;
  constructor(message: string, rawBoxDebugText = '') {
    super(message);
    this.name = 'OfflineOcrBatchError';
    this.rawBoxDebugText = rawBoxDebugText;
  }
}

function formatRawBoxesDebug(
  fileName: string,
  boxes: Array<{ text: string; nx1: number; ny1: number; nw: number; nh: number }>
): string {
  const header = `=== ${fileName} (${boxes.length} 行) ===`;
  const lines = boxes.map(
    (b) => `[x=${b.nx1.toFixed(3)}, y=${b.ny1.toFixed(3)}, w=${b.nw.toFixed(3)}, h=${b.nh.toFixed(3)}] ${b.text}`
  );
  return [header, ...lines].join('\n');
}

function scoreOcrItemCompleteness(it: OcrParsedItem): number {
  let score = 0;
  if (/^\d{6}$/.test(it.fundCode)) score += 3;
  if (!it.profitMissing) score += 2;
  if (it.marketValue > 0) score += 2;
  if (it.dailyProfitHint !== null && it.dailyProfitHint !== undefined) score += 1;
  if (it.totalProfitHint !== null && it.totalProfitHint !== undefined) score += 1;
  if (it.holdProfitRate) score += 0.5;
  score += Math.min(1, Math.max(0, it.confidence));
  return score;
}

function dedupeLocalOcrItems(items: OcrParsedItem[]): OcrParsedItem[] {
  const map = new Map<string, OcrParsedItem>();
  for (const it of items) {
    const cleanName = cleanOcrFundName(it.fundName).toUpperCase();
    const key = /^\d{6}$/.test(it.fundCode) ? `CODE:${it.fundCode}` : `NAME:${cleanName}`;
    const existing = map.get(key);
    if (!existing || scoreOcrItemCompleteness(it) > scoreOcrItemCompleteness(existing)) {
      map.set(key, it);
    }
  }
  return Array.from(map.values());
}

/**
 * 100% pure-local, zero API Key, zero cloud LLM batch offline OCR pipeline:
 * 1. ML Kit Chinese Bundled OCR (Line-level bounding boxes + imageWidth/imageHeight)
 * 2. `占比 X.XX%`-anchored horizontal slicing parser (`parseOcrLayout`)
 * 3. Multi-image dedupe keeping most complete record while preserving A/C/E & suffix-less coexistence
 * 4. Eastmoney FundSearch fuzzy matching with strict A/C/E suffix check & `qdii_global` classification
 */
export async function recognizeHoldingsOfflineBatch(
  files: File[],
  defaultAccountName = '支付宝',
  onProgress?: (msg: string) => void
): Promise<{
  items: OcrParsedItem[];
  engine: string;
  rawBoxDebugText: string;
  rawHint: string;
}> {
  if (files.length === 0) {
    throw new OfflineOcrBatchError('请至少选择 1 张持仓截图');
  }

  let engine = 'mlkit-chinese-bundled';
  const rawParts: string[] = [];
  const allParsed: OcrParsedItem[] = [];
  const headerLabels: string[] = [];
  let usedFallbackAny = false;
  let totalSkippedCash = 0;
  let totalSlices = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const tag = files.length > 1 ? `(${i + 1}/${files.length}) ` : '';
    onProgress?.(`${tag}正在离线提取行级文字并按「占比」切片解析...`);

    const defaultAccount = inferAccountFromFileName(file.name, defaultAccountName);
    const ocrOut = await runOfflineChineseOcr(file);
    engine = ocrOut.engine || engine;

    const layout = parseOcrLayout(ocrOut.boxes, ocrOut.imageWidth, ocrOut.imageHeight);
    totalSlices += layout.sliceCount;
    totalSkippedCash += layout.skippedCashCount;

    const sliceHeader = `=== ${file.name} 切片调试 (共 ${layout.sliceCount} 个切片 / 跳过现金 ${layout.skippedCashCount} / 丢弃底部残框 ${layout.discardedTailBoxCount}) ===`;
    rawParts.push(
      [sliceHeader, layout.sliceDebugText, '', formatRawBoxesDebug(file.name, layout.normalizedBoxes)].join('\n')
    );

    if (layout.usedFallbackBuckets) usedFallbackAny = true;
    if (layout.header && headerLabels.length === 0) {
      headerLabels.push(...layout.header.columns.map((c) => c.label));
    }

    for (let idx = 0; idx < layout.rows.length; idx++) {
      const row = layout.rows[idx];
      const cleanedName = cleanOcrFundName(row.fund_name);
      if (row.asset_type === 'cash') continue;
      allParsed.push({
        id: `ocr-local-${Date.now()}-${i}-${idx}`,
        selected: !row.amountMissing,
        fundName: cleanedName,
        fundCode: row.fund_code,
        marketType: inferMarketType(cleanedName, row.fund_code),
        accountName: defaultAccount,
        marketValue: row.hold_amount ?? 0,
        holdingProfit: row.hold_profit ?? 0,
        profitMissing: row.profitMissing,
        dailyProfitHint: row.daily_profit,
        totalProfitHint: row.total_profit,
        holdProfitRate: row.hold_profit_rate,
        assetType: 'fund',
        confidence: row.confidence,
      });
    }
  }

  const rawBoxDebugText = rawParts.join('\n\n');

  if (allParsed.length === 0) {
    throw new OfflineOcrBatchError(
      '离线 OCR 已识别到文字，但未解析出有效持仓行。可展开下方「查看/复制原始 ML Kit 切片调试日志」排查截图排版或是否裁切了「占比」。',
      rawBoxDebugText
    );
  }

  const deduped = dedupeLocalOcrItems(allParsed);

  onProgress?.(`正在为 ${deduped.length} 只基金匹配东财 6 位代码与 A/C 份额...`);
  const matchedItems = await Promise.all(
    deduped.map(async (item): Promise<OcrParsedItem> => {
      const targetClass = extractShareClass(item.fundName);
      const matched = await matchFundCodeWithShareClass(item.fundName, item.fundCode);
      const classMismatch = Boolean(
        targetClass && matched.matchedShareClass && targetClass !== matched.matchedShareClass
      );
      const finalCode = classMismatch ? '' : matched.code;
      const finalName = finalCode && matched.matchedName ? matched.matchedName : item.fundName;
      const finalConf = classMismatch ? Math.min(item.confidence, 0.65) : item.confidence;
      return {
        ...item,
        fundName: finalName,
        fundCode: finalCode,
        marketType: matched.marketType,
        confidence: finalConf,
      };
    })
  );

  const fundCount = matchedItems.length;
  const missingProfitCount = matchedItems.filter((i) => i.profitMissing).length;
  const missingCodeCount = matchedItems.filter((i) => !i.fundCode).length;
  const lowConfCount = matchedItems.filter((i) => i.confidence < 0.78).length;

  const headerNote =
    headerLabels.length > 0 && !usedFallbackAny
      ? `表头：${headerLabels.join(' / ')}`
      : '已启用默认 4 列 X 区间兜底';

  const alerts: string[] = [];
  if (missingProfitCount > 0) alerts.push(`${missingProfitCount} 只缺持有收益`);
  if (missingCodeCount > 0) alerts.push(`${missingCodeCount} 只缺代码`);
  if (lowConfCount > 0) alerts.push(`${lowConfCount} 只置信偏低`);

  return {
    items: matchedItems,
    engine,
    rawBoxDebugText,
    rawHint: `100% 本地离线 OCR（${engine}）合并 ${files.length} 张截图（${totalSlices} 切片）：${fundCount} 只基金${
      totalSkippedCash > 0 ? `，已剔除 ${totalSkippedCash} 项现金类` : ''
    } · ${headerNote}${alerts.length > 0 ? ` · 请重点核对：${alerts.join('、')}` : ''}`,
  };
}

export async function recognizeHoldingsOffline(
  file: File,
  defaultAccountName = '支付宝'
): Promise<{ items: OcrParsedItem[]; engine: string; rawBoxDebugText: string; rawHint: string }> {
  return recognizeHoldingsOfflineBatch([file], defaultAccountName);
}


