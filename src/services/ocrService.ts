import type { OcrParsedItem } from '../types';

/**
 * Reserved Vision / OCR screenshot parsing service.
 *
 * Accepts an uploaded Alipay / Tiantian / WeChat Licaitong holding screenshot.
 * When `apiEndpoint` is configured, it sends FormData { image } to your backend
 * Vision/OCR endpoint (e.g., Gemini Vision, PaddleOCR, Tencent OCR, etc.) and
 * expects `{ items: OcrParsedItem[] }` in response.
 *
 * Without a backend endpoint, it simulates a realistic recognition pass so users
 * can test the full review → edit → batch import workflow end-to-end.
 */
export interface OcrServiceOptions {
  apiEndpoint?: string;
  defaultAccountName?: string;
}

export async function recognizeHoldingsScreenshot(
  file: File,
  options?: OcrServiceOptions
): Promise<{ items: OcrParsedItem[]; source: 'api' | 'mock'; rawHint: string }> {
  if (options?.apiEndpoint) {
    try {
      const formData = new FormData();
      formData.append('image', file);
      const res = await fetch(options.apiEndpoint, {
        method: 'POST',
        body: formData,
      });
      if (res.ok) {
        const data = (await res.json()) as { items?: OcrParsedItem[] };
        if (Array.isArray(data.items) && data.items.length > 0) {
          return {
            items: data.items,
            source: 'api',
            rawHint: '已通过外部 OCR API 完成解析，请核对后导入。',
          };
        }
      }
    } catch {
      // Fallback to mock parser so UX loop remains testable
    }
  }

  // Simulated OCR scanning duration for clear visual feedback
  await new Promise((resolve) => setTimeout(resolve, 1450));

  const inferredAccount = inferAccountFromFileName(file.name, options?.defaultAccountName);

  const items: OcrParsedItem[] = [
    {
      id: `ocr-${Date.now()}-1`,
      selected: true,
      fundName: '广发纳指100ETF联接A',
      fundCode: '270042',
      accountName: inferredAccount,
      marketValue: 12680.45,
      holdingProfit: 1842.3,
      confidence: 0.97,
    },
    {
      id: `ocr-${Date.now()}-2`,
      selected: true,
      fundName: '华宝纳斯达克精选股票C',
      fundCode: '017437',
      accountName: inferredAccount,
      marketValue: 3560.2,
      holdingProfit: 298.65,
      confidence: 0.92,
    },
  ];

  return {
    items,
    source: 'mock',
    rawHint: `演示模式已模拟解析「${file.name}」，你可以在下方修改任意字段后再导入（真实 OCR 接口预留于 services/ocrService.ts）。`,
  };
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
