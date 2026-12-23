import assert from 'node:assert/strict';
import { cleanOcrFundName, parseOcrLayout } from '../ocrLayoutParser';
import type { OcrTextBox } from '../../services/offlineOcr';

const W = 1080;
const H = 2400;

function box(text: string, nx1: number, ny1: number, nx2: number, ny2: number, confidence = 0.96): OcrTextBox {
  return {
    text,
    left: Math.round(nx1 * W),
    top: Math.round(ny1 * H),
    right: Math.round(nx2 * W),
    bottom: Math.round(ny2 * H),
    confidence,
  };
}

function makeHeader(): OcrTextBox[] {
  return [
    box('11:55', 0.05, 0.015, 0.16, 0.032),
    box('全部持有', 0.14, 0.068, 0.34, 0.095),
    box('全部', 0.06, 0.142, 0.16, 0.165),
    box('金额/占比排序', 0.62, 0.145, 0.85, 0.162),
    box('名称/金额', 0.06, 0.184, 0.22, 0.199),
    box('日收益', 0.39, 0.184, 0.49, 0.199),
    box('持有收益', 0.59, 0.184, 0.72, 0.199),
    box('累计收益', 0.80, 0.184, 0.93, 0.199),
  ];
}

function makeCard(opts: {
  topY: number;
  name: string;
  tag: string;
  amount: string;
  daily: string;
  hold?: string;
  total: string;
  rate?: string;
  ratio: string;
}): OcrTextBox[] {
  const { topY, name, tag, amount, daily, hold, total, rate, ratio } = opts;
  const out: OcrTextBox[] = [
    box(name, 0.06, topY, 0.82, topY + 0.022),
    box(tag, 0.06, topY + 0.028, 0.56, topY + 0.045),
    box(amount, 0.06, topY + 0.054, 0.20, topY + 0.072),
    box(daily, 0.37, topY + 0.054, 0.49, topY + 0.072),
  ];
  if (hold !== undefined) {
    out.push(box(hold, 0.59, topY + 0.054, 0.72, topY + 0.072));
  }
  out.push(box(total, 0.80, topY + 0.054, 0.93, topY + 0.072));
  out.push(box(ratio, 0.06, topY + 0.080, 0.24, topY + 0.095));
  if (rate) {
    out.push(box(rate, 0.61, topY + 0.080, 0.72, topY + 0.095));
  }
  return out;
}

// Screenshot 1 (ascending): 5 funds + 余额宝 in the middle + legal footer at bottom
const screen1Boxes: OcrTextBox[] = [
  ...makeHeader(),
  ...makeCard({
    topY: 0.215,
    name: '大成纳斯达克100ETF联接(QDII)A',
    tag: '基金 进阶理财 定投',
    amount: '489.94',
    daily: '+1.82',
    hold: '-10.06',
    total: '-10.06',
    rate: '-2.07%',
    ratio: '占比 10.30%',
  }),
  ...makeCard({
    topY: 0.340,
    name: '余额宝',
    tag: '灵活取用',
    amount: '519.10',
    daily: '+0.01',
    hold: undefined, // Empty column!
    total: '+3.48',
    ratio: '占比 10.92%',
  }),
  ...makeCard({
    topY: 0.460,
    name: '国泰纳斯达克100指数(QDII)',
    tag: '基金 进阶理财 定投',
    amount: '531.85',
    daily: '+1.90',
    hold: '-38.15',
    total: '-38.15',
    rate: '-7.06%',
    ratio: '占比 11.19%',
  }),
  ...makeCard({
    topY: 0.585,
    name: '大成标普500等权重指数(QDII)A',
    tag: '基金 进阶理财 定投',
    amount: '629.18',
    daily: '+1.56',
    hold: '-5.82',
    total: '-5.82',
    rate: '-0.99%',
    ratio: '占比 13.23%',
  }),
  ...makeCard({
    topY: 0.710,
    name: '南方纳斯达克100指数(QDII)A',
    tag: '基金 进阶理财 定投',
    amount: '679.41',
    daily: '+1.77',
    hold: '-10.59',
    total: '-10.59',
    rate: '-1.58%',
    ratio: '占此 14.29%', // Intentional OCR typo test!
  }),
  ...makeCard({
    topY: 0.835,
    name: '摩根标普500指数(QDII)A',
    tag: '基金 进阶理财 定投 金选 指数基金🎯',
    amount: '858.34',
    daily: '+5.16',
    hold: '-25.66',
    total: '-25.66',
    rate: '-2.91%',
    ratio: '占比 18.05%',
  }),
  box('本页面非任何法律文件，投资前请阅读基金合同、招募说明书等法', 0.04, 0.968, 0.96, 0.985),
];

// Screenshot 2 (ascending): 6 funds + half-clipped bottom title
const screen2Boxes: OcrTextBox[] = [
  ...makeHeader(),
  ...makeCard({
    topY: 0.242,
    name: '景顺长城纳斯达克科技市值加权ETF联接(QDII)A',
    tag: '基金 进阶理财',
    amount: '42.15',
    daily: '+0.27',
    hold: '-7.85',
    total: '-7.85',
    rate: '-15.70%',
    ratio: '占比 0.89%',
  }),
  ...makeCard({
    topY: 0.368,
    name: '华安纳斯达克100ETF联接(QDII)A',
    tag: '基金 进阶理财',
    amount: '78.03',
    daily: '+0.29',
    hold: '-6.97',
    total: '-6.97',
    rate: '-8.20%',
    ratio: '占比 1.64%',
  }),
  ...makeCard({
    topY: 0.492,
    name: '华泰柏瑞纳斯达克100ETF联接(QDII)A',
    tag: '基金 进阶理财 定投',
    amount: '174.71',
    daily: '+0.53',
    hold: '+4.71',
    total: '+4.71',
    rate: '+3.04%',
    ratio: '占比 3.68%',
  }),
  ...makeCard({
    topY: 0.618,
    name: '广发纳斯达克100ETF联接(QDII)A',
    tag: '基金 进阶理财 定投',
    amount: '179.87',
    daily: '+0.47',
    hold: '-5.13',
    total: '-5.13',
    rate: '-3.02%',
    ratio: '占比 3.78%',
  }),
  ...makeCard({
    topY: 0.742,
    name: '华安三菱日联日经225ETF联接(QDII)A',
    tag: '基金 进阶理财 定投 金进 指数基金@', // Intentional ML Kit typo!
    amount: '250.44',
    daily: '-1.80',
    hold: '-4.56',
    total: '-4.56',
    rate: '-1.86%',
    ratio: '占比 5.27%',
  }),
  ...makeCard({
    topY: 0.868,
    name: '南方纳斯达克100指数(QDIDC', // Intentional QDIDC typo!
    tag: '基金 进阶理财 定投',
    amount: '321.60',
    daily: '+0.82',
    hold: '+1.60',
    total: '+12.47',
    rate: '+0.51%',
    ratio: '占比 6.76%',
  }),
  // Half-clipped bottom title below last 占比 anchor -> MUST be discarded!
  box('大成纳斯达克100ETF联接(QDII)A', 0.06, 0.985, 0.80, 0.998),
];

const res1 = parseOcrLayout(screen1Boxes, W, H);
const res2 = parseOcrLayout(screen2Boxes, W, H);

console.log('--- 图1 切片调试 ---\n' + res1.sliceDebugText);
console.log('--- 图2 切片调试 ---\n' + res2.sliceDebugText);

assert.equal(res1.sliceCount, 6, 'Screen 1 should have 6 slices (5 funds + 1 余额宝)');
assert.equal(res1.skippedCashCount, 1, 'Screen 1 should skip 余额宝 slice');
assert.equal(res1.rows.length, 5, 'Screen 1 should output exactly 5 funds');
assert.equal(res1.discardedTailBoxCount, 1, 'Screen 1 should discard footer disclaimer');

assert.equal(res2.sliceCount, 6, 'Screen 2 should have 6 slices');
assert.equal(res2.skippedCashCount, 0);
assert.equal(res2.rows.length, 6, 'Screen 2 should output exactly 6 funds');
assert.equal(res2.discardedTailBoxCount, 1, 'Screen 2 should discard clipped bottom title');

// Merge & dedupe by cleaned fund name
const combined = [...res1.rows, ...res2.rows];
const dedupeMap = new Map<string, (typeof combined)[number]>();
for (const r of combined) {
  const key = cleanOcrFundName(r.fund_name).toUpperCase();
  if (!dedupeMap.has(key)) dedupeMap.set(key, r);
}
const finalFunds = Array.from(dedupeMap.values());

assert.equal(finalFunds.length, 11, 'Total unique funds across 2 screenshots MUST be 11');
assert.equal(finalFunds.some((f) => /余额宝|灵活取用/.test(f.fund_name)), false, 'No 余额宝 allowed');

const expectMap: Array<[string, number, number, number, number]> = [
  ['大成纳斯达克100ETF联接(QDII)A', 489.94, 1.82, -10.06, -10.06],
  ['国泰纳斯达克100指数(QDII)', 531.85, 1.90, -38.15, -38.15],
  ['大成标普500等权重指数(QDII)A', 629.18, 1.56, -5.82, -5.82],
  ['南方纳斯达克100指数(QDII)A', 679.41, 1.77, -10.59, -10.59],
  ['摩根标普500指数(QDII)A', 858.34, 5.16, -25.66, -25.66],
  ['景顺长城纳斯达克科技市值加权ETF联接(QDII)A', 42.15, 0.27, -7.85, -7.85],
  ['华安纳斯达克100ETF联接(QDII)A', 78.03, 0.29, -6.97, -6.97],
  ['华泰柏瑞纳斯达克100ETF联接(QDII)A', 174.71, 0.53, 4.71, 4.71],
  ['广发纳斯达克100ETF联接(QDII)A', 179.87, 0.47, -5.13, -5.13],
  ['华安三菱日联日经225ETF联接(QDII)A', 250.44, -1.80, -4.56, -4.56],
  ['南方纳斯达克100指数(QDII)C', 321.60, 0.82, 1.60, 12.47],
];

for (const [name, amt, daily, hold, total] of expectMap) {
  const row = finalFunds.find((r) => r.fund_name === name);
  assert.ok(row, `Missing fund: ${name}`);
  assert.equal(row.hold_amount, amt, `${name} amount mismatch`);
  assert.equal(row.daily_profit, daily, `${name} daily mismatch`);
  assert.equal(row.hold_profit, hold, `${name} hold mismatch`);
  assert.equal(row.total_profit, total, `${name} total mismatch`);
}

console.log('\nALL ASSERTIONS PASSED: 11/11 funds, zero missed, zero shifted, 余额宝 & clipped tail cleanly dropped!');
