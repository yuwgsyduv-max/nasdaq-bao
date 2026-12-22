import assert from 'node:assert/strict';
import { serializeOcrLinesToCoordText } from '../ocrCoordSerializer';
import { cleanAndParseLlmJson, dedupeOcrItems } from '../../services/ocrTextLlmService';
import type { OcrTextBox } from '../../services/offlineOcr';

// =========================================================================
// 1. Verify normalized line-level coordinate serialization
// =========================================================================
const sampleBoxes: OcrTextBox[] = [
  { text: '12:30', left: 50, top: 40, right: 160, bottom: 90, confidence: 0.99 },
  { text: '名称/金额', left: 60, top: 480, right: 240, bottom: 528, confidence: 0.96 },
  { text: '日收益', left: 420, top: 480, right: 560, bottom: 528, confidence: 0.95 },
  { text: '持有收益', left: 650, top: 480, right: 800, bottom: 528, confidence: 0.95 },
  { text: '累计收益', left: 880, top: 480, right: 1030, bottom: 528, confidence: 0.96 },
  { text: '南方纳斯达克100指数(QDIDC', left: 60, top: 620, right: 640, bottom: 672, confidence: 0.93 },
  { text: '316.59', left: 60, top: 760, right: 220, bottom: 810, confidence: 0.97 },
  { text: '+0.82', left: 420, top: 760, right: 560, bottom: 810, confidence: 0.96 },
  { text: '+1.59', left: 650, top: 760, right: 790, bottom: 810, confidence: 0.96 },
  { text: '+12.46', left: 880, top: 760, right: 1020, bottom: 810, confidence: 0.96 },
];

const coordText = serializeOcrLinesToCoordText(sampleBoxes, 1080, 2400);
assert.ok(coordText.includes('[y=0.21, x=0.06] 名称/金额'), 'Header line should be normalized & sorted');
assert.ok(coordText.includes('| [y=0.33, x=0.39] +0.82 |'), 'Same-row numeric columns must join with |');

// =========================================================================
// 2. Simulate 2-screen Alipay 「全部持有」 LLM responses wrapped in:
//    - <think>...</think> reasoning block (Qwen3 / DeepSeek-R1 style)
//    - ```json ... ``` Markdown code fences
//    - trailing prose noise
//    - 余额宝 with missing middle hold_profit (must stay null, no shifting!)
//    - QDIDC typo, suffix-less 国泰纳斯达克100指数(QDII), A/C coexistence
// =========================================================================
const screen1Raw = `<think>
已切掉表头「名称/金额」上方的状态栏 12:30 和半截残字。
发现余额宝中间「持有收益」列为空，最右侧 +3.47 位于「累计收益」列，因此 hold_profit 必须填 null，asset_type 为 cash。
南方纳斯达克100指数(QDII)A 保留 A 后缀；国泰纳斯达克100指数(QDII) 原无后缀，不添加后缀。
</think>
以下是解析结果：
\`\`\`json
[
  { "fund_name": "摩根标普500指数(QDII)A", "fund_code": "", "asset_type": "fund", "hold_amount": 857.34, "daily_profit": 5.16, "hold_profit": -25.66, "total_profit": -25.66 },
  { "fund_name": "南方纳斯达克100指数(QDII)A", "fund_code": "", "asset_type": "fund", "hold_amount": 669.42, "daily_profit": 1.77, "hold_profit": -10.58, "total_profit": -10.58 },
  { "fund_name": "大成标普500等权重指数(QDII)A", "fund_code": "", "asset_type": "fund", "hold_amount": 614.18, "daily_profit": 1.56, "hold_profit": -5.82, "total_profit": -5.82 },
  { "fund_name": "余额宝", "fund_code": "", "asset_type": "cash", "hold_amount": 580.09, "daily_profit": 0.00, "hold_profit": null, "total_profit": 3.47 },
  { "fund_name": "国泰纳斯达克100指数(QDII)", "fund_code": "", "asset_type": "fund", "hold_amount": 521.85, "daily_profit": 1.90, "hold_profit": -38.15, "total_profit": -38.15 },
  { "fund_name": "大成纳斯达克100ETF联接(QDII)A", "fund_code": "", "asset_type": "fund", "hold_amount": 484.94, "daily_profit": 1.82, "hold_profit": -10.06, "total_profit": -10.06 }
]
\`\`\`
如有疑问请对照原图。`;

const screen2Raw = `<think>
第二屏出现 南方纳斯达克100指数(QDIDC，修正为 (QDII)C，与第一屏的 A 类共存。
华安三菱日联日经225ETF联接(QDII)A 属于海外/全球 QDII。
</think>
\`\`\`json
[
  { "fund_name": "南方纳斯达克100指数(QDIDC", "fund_code": "", "asset_type": "fund", "hold_amount": 316.59, "daily_profit": 0.82, "hold_profit": 1.59, "total_profit": 12.46, "hold_profit_rate": "+0.50%" },
  { "fund_name": "华安三菱日联日经225ETF联接(QDII)A", "fund_code": "", "asset_type": "fund", "hold_amount": 245.44, "daily_profit": -1.80, "hold_profit": -4.56, "total_profit": -4.56 },
  { "fund_name": "广发纳斯达克100ETF联接(QDII)A", "fund_code": "", "asset_type": "fund", "hold_amount": 174.87, "daily_profit": 0.47, "hold_profit": -5.13, "total_profit": -5.13 },
  { "fund_name": "华泰柏瑞纳斯达克100ETF联接(QDII)A", "fund_code": "", "asset_type": "fund", "hold_amount": 169.71, "daily_profit": 0.53, "hold_profit": 4.71, "total_profit": 4.71 },
  { "fund_name": "华安纳斯达克100ETF联接(QDII)A", "fund_code": "", "asset_type": "fund", "hold_amount": 78.03, "daily_profit": 0.29, "hold_profit": -6.97, "total_profit": -6.97 },
  { "fund_name": "景顺长城纳斯达克科技市值加权ETF联接(QDII)A", "fund_code": "", "asset_type": "fund", "hold_amount": 42.15, "daily_profit": 0.27, "hold_profit": -7.85, "total_profit": -7.85 }
]
\`\`\``;

const items1 = cleanAndParseLlmJson(screen1Raw, '支付宝');
const items2 = cleanAndParseLlmJson(screen2Raw, '支付宝');
const merged = dedupeOcrItems([...items1, ...items2]);

const funds = merged.filter((i) => i.assetType !== 'cash');
const cash = merged.filter((i) => i.assetType === 'cash');

assert.equal(funds.length, 11, `Expected 11 funds across 2 screens, got ${funds.length}`);
assert.equal(cash.length, 1, 'Expected 1 cash item (余额宝)');

// Verify 余额宝 cash item (NO column shifting!)
const yeb = cash[0];
assert.equal(yeb.fundName, '余额宝');
assert.equal(yeb.selected, false, 'Cash item MUST default unchecked');
assert.equal(yeb.marketValue, 580.09);
assert.equal(yeb.dailyProfitHint, 0);
assert.equal(yeb.profitMissing, true, '余额宝 hold_profit MUST be null (profitMissing: true)');
assert.equal(yeb.totalProfitHint, 3.47, '余额宝 total_profit MUST be +3.47');

// Verify helper
const byName = new Map(funds.map((f) => [f.fundName, f]));
const checkFund = (
  name: string,
  mv: number,
  dp: number,
  hp: number,
  tp?: number,
  mt?: string
) => {
  const f = byName.get(name);
  assert.ok(f, `Missing fund: ${name}`);
  assert.equal(f.marketValue, mv, `${name} marketValue mismatch`);
  assert.equal(f.dailyProfitHint, dp, `${name} dailyProfit mismatch`);
  assert.equal(f.holdingProfit, hp, `${name} holdingProfit mismatch`);
  if (tp !== undefined) assert.equal(f.totalProfitHint, tp, `${name} totalProfit mismatch`);
  if (mt !== undefined) assert.equal(f.marketType, mt, `${name} marketType mismatch`);
};

// All 11 funds exact verification!
checkFund('摩根标普500指数(QDII)A', 857.34, 5.16, -25.66, undefined, 'qdii_us');
checkFund('南方纳斯达克100指数(QDII)A', 669.42, 1.77, -10.58, undefined, 'qdii_us');
checkFund('大成标普500等权重指数(QDII)A', 614.18, 1.56, -5.82, undefined, 'qdii_us');
checkFund('国泰纳斯达克100指数(QDII)', 521.85, 1.9, -38.15, undefined, 'qdii_us');
checkFund('大成纳斯达克100ETF联接(QDII)A', 484.94, 1.82, -10.06, undefined, 'qdii_us');
checkFund('南方纳斯达克100指数(QDII)C', 316.59, 0.82, 1.59, 12.46, 'qdii_us');
checkFund('华安三菱日联日经225ETF联接(QDII)A', 245.44, -1.8, -4.56, undefined, 'qdii_global');
checkFund('广发纳斯达克100ETF联接(QDII)A', 174.87, 0.47, -5.13, undefined, 'qdii_us');
checkFund('华泰柏瑞纳斯达克100ETF联接(QDII)A', 169.71, 0.53, 4.71, undefined, 'qdii_us');
checkFund('华安纳斯达克100ETF联接(QDII)A', 78.03, 0.29, -6.97, undefined, 'qdii_us');
checkFund('景顺长城纳斯达克科技市值加权ETF联接(QDII)A', 42.15, 0.27, -7.85, undefined, 'qdii_us');

console.log('ALL HYBRID ML KIT + TEXT-LLM TESTS PASSED!');
console.log(
  JSON.stringify(
    {
      coord_sample: coordText,
      fund_count: funds.length,
      cash_count: cash.length,
      cash_item: {
        fundName: yeb.fundName,
        marketValue: yeb.marketValue,
        dailyProfitHint: yeb.dailyProfitHint,
        profitMissing: yeb.profitMissing,
        totalProfitHint: yeb.totalProfitHint,
        selected: yeb.selected,
      },
      funds: funds.map((f) => ({
        fundName: f.fundName,
        marketType: f.marketType,
        marketValue: f.marketValue,
        dailyProfit: f.dailyProfitHint,
        holdingProfit: f.holdingProfit,
        totalProfit: f.totalProfitHint,
      })),
    },
    null,
    2
  )
);
