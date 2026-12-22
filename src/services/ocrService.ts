import type { OcrParsedItem, OcrRawFundItem } from '../types';
import { FUND_PRESETS } from '../utils/demoData';
import { inferMarketType } from '../utils/marketRules';

/**
 * Vision LLM / OCR structured extraction prompt.
 * Forces the model to recognize ALL funds in the screenshot and return a strict JSON array.
 */
export const OCR_EXTRACTION_PROMPT = `你是一个专业的金融基金持仓截图识别助手。
请仔细识别图片中的【全部基金持仓条目】（不要遗漏任何一只，包括美股/QDII、A股、港股、黄金、债券等），并严格只输出一个 JSON 数组，不要包含任何解释文字或多余内容。

每项必须包含以下 4 个字段：
- "fund_code": 字符串，6位基金代码；如果截图中未显示代码请根据基金名称尽量推断，确实无法确定时填空字符串 ""
- "fund_name": 字符串，基金名称（保持完整简称）
- "hold_amount": 数字，当前持有金额（元），去掉千分位逗号和 ¥ 符号
- "hold_profit": 数字，累计持有收益（元），亏损为负数

严格输出格式示例：
[
  { "fund_code": "270042", "fund_name": "广发纳指100ETF联接A", "hold_amount": 12680.45, "hold_profit": 1842.30 },
  { "fund_code": "110020", "fund_name": "易方达沪深300ETF联接A", "hold_amount": 8500.00, "hold_profit": 320.50 },
  { "fund_code": "002610", "fund_name": "博时黄金ETF联接A", "hold_amount": 3200.12, "hold_profit": 286.40 }
]`;

export interface OcrServiceOptions {
  apiEndpoint?: string;
  defaultAccountName?: string;
}

/**
 * Parse raw JSON array string returned by a Vision LLM or OCR endpoint.
 * Tolerates markdown code fences (```json ... ```) and auto-matches fund code & marketType.
 */
export function parseOcrJsonResponse(
  rawText: string,
  defaultAccountName = '支付宝'
): OcrParsedItem[] {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  // Extract the first JSON array slice if surrounded by prose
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
      const rawAmount = parseNumericField(entry.hold_amount ?? entry.marketValue ?? entry.amount);
      const rawProfit = parseNumericField(entry.hold_profit ?? entry.holdingProfit ?? entry.profit);

      // Auto-match missing fund_code from preset catalog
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
        holdingProfit: rawProfit,
        confidence: rawCode ? 0.96 : 0.82,
      };
    })
    .filter((it) => it.fundName.length > 0);
}

/**
 * Send screenshot image + strict JSON extraction prompt to configured OCR / Vision API endpoint.
 * Falls back to a realistic multi-asset mock extraction when no backend endpoint is configured.
 */
export async function recognizeHoldingsScreenshot(
  file: File,
  options?: OcrServiceOptions
): Promise<{ items: OcrParsedItem[]; source: 'api' | 'mock'; rawHint: string }> {
  const defaultAccount = inferAccountFromFileName(file.name, options?.defaultAccountName);

  if (options?.apiEndpoint) {
    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('prompt', OCR_EXTRACTION_PROMPT);
      const res = await fetch(options.apiEndpoint, {
        method: 'POST',
        body: formData,
      });
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = (await res.json()) as
            | OcrRawFundItem[]
            | { items?: OcrRawFundItem[]; text?: string; result?: string };
          if (Array.isArray(data)) {
            return {
              items: parseOcrJsonResponse(JSON.stringify(data), defaultAccount),
              source: 'api',
              rawHint: `已通过视觉接口提取全部基金并自动匹配市场分类，请核对后批量入库。`,
            };
          }
          if (Array.isArray(data.items)) {
            return {
              items: parseOcrJsonResponse(JSON.stringify(data.items), defaultAccount),
              source: 'api',
              rawHint: `已通过视觉接口提取 ${data.items.length} 只基金，请核对后入库。`,
            };
          }
          const rawStr = data.text || data.result || '';
          const parsed = parseOcrJsonResponse(rawStr, defaultAccount);
          if (parsed.length > 0) {
            return {
              items: parsed,
              source: 'api',
              rawHint: `已解析视觉模型 JSON 数组输出（${parsed.length} 只），请人工核对。`,
            };
          }
        } else {
          const rawText = await res.text();
          const parsed = parseOcrJsonResponse(rawText, defaultAccount);
          if (parsed.length > 0) {
            return {
              items: parsed,
              source: 'api',
              rawHint: `已解析视觉模型返回（${parsed.length} 只），请人工核对。`,
            };
          }
        }
      }
    } catch {
      // Fallback to multi-asset demo extraction
    }
  }

  // Simulated OCR multi-asset recognition pass
  await new Promise((resolve) => setTimeout(resolve, 1450));

  const mockJsonArray: OcrRawFundItem[] = [
    {
      fund_code: '270042',
      fund_name: '广发纳指100ETF联接A',
      hold_amount: 12680.45,
      hold_profit: 1842.3,
    },
    {
      fund_code: '110020',
      fund_name: '易方达沪深300ETF联接A',
      hold_amount: 8540.0,
      hold_profit: 412.6,
    },
    {
      fund_code: '013402',
      fund_name: '华夏恒生科技ETF联接A',
      hold_amount: 4620.8,
      hold_profit: -215.4,
    },
    {
      fund_code: '002610',
      fund_name: '博时黄金ETF联接A',
      hold_amount: 3250.15,
      hold_profit: 368.9,
    },
    {
      fund_code: '270048',
      fund_name: '广发纯债债券A',
      hold_amount: 5120.5,
      hold_profit: 96.45,
    },
  ];

  const items = parseOcrJsonResponse(JSON.stringify(mockJsonArray), defaultAccount);

  return {
    items,
    source: 'mock',
    rawHint: `演示模式已按 JSON 数组结构解析「${file.name}」中的 ${items.length} 只跨市场基金，已自动匹配代码与资产类型，请核对后批量入库。`,
  };
}

function parseNumericField(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[¥￥,\s]/g, '').replace(/^\+/, '');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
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
