import assert from 'node:assert/strict';
import { cleanOcrFundName, parseOcrLayout } from '../ocrLayoutParser';
import { inferMarketType } from '../marketRules';
import type { OcrTextBox } from '../../services/offlineOcr';

const W = 1080;
const H = 2400;

function b(text: string, left: number, top: number, right: number, bottom: number, confidence = 0.95): OcrTextBox {
  return { text, left, top, right, bottom, confidence };
}

// =========================================================================
// Screen 1 (matches photo-20261222-222431-jan9fv.jpg):
// Includes clipped top text, status bar, nav bar, header, 5 funds + 余额宝 (empty hold_profit!)
// =========================================================================
const screen1Boxes: OcrTextBox[] = [
  // Status bar + blue nav + clipped icons (ALL strictly above headerY)
  b('10:09', 60, 48, 170, 96),
  b('全部持有', 140, 165, 360, 225),
  b('收益明细', 430, 165, 630, 225),
  b('交易记录', 710, 165, 910, 225),
  b('持仓分析', 80, 285, 220, 315),
  b('收益地图', 340, 285, 480, 315),
  b('基金定投', 600, 285, 740, 315),
  // Sort bar
  b('全部', 70, 385, 165, 435),
  b('金额/占比排序', 670, 385, 920, 435),
  // 4-column header (headerY ≈ 510 -> 0.212)
  b('名称/金额', 70, 468, 240, 510),
  b('日收益', 410, 468, 535, 510),
  b('持有收益', 630, 468, 780, 510),
  b('累计收益', 875, 468, 1020, 510),

  // Fund 1: 摩根标普500指数(QDII)A
  b('摩根标普500指数(QDII)A', 70, 560, 560, 610),
  b('基金 进阶理财 定投 金选指数基金', 70, 622, 650, 662),
  b('857.34', 70, 682, 220, 728),
  b('+5.16', 440, 682, 545, 728),
  b('-25.66', 655, 682, 780, 728),
  b('-25.66', 895, 682, 1018, 728),
  b('占比 18.03%', 70, 740, 245, 778),
  b('今日收益更新', 350, 740, 545, 778),
  b('-2.91%', 670, 740, 780, 778),

  // Fund 2: 南方纳斯达克100指数(QDII)A
  b('南方纳斯达克100指数(QDII)A', 70, 845, 635, 895),
  b('基金 进阶理财 定投', 70, 908, 415, 948),
  b('669.42', 70, 968, 220, 1014),
  b('+1.77', 440, 968, 545, 1014),
  b('-10.58', 655, 968, 780, 1014),
  b('-10.58', 895, 968, 1018, 1014),
  b('占比 14.08%', 70, 1026, 245, 1064),
  b('今日收益更新', 350, 1026, 545, 1064),
  b('-1.60%', 670, 1026, 780, 1064),

  // Fund 3: 大成标普500等权重指数(QDII)A
  b('大成标普500等权重指数(QDII)A', 70, 1130, 660, 1180),
  b('基金 进阶理财 定投', 70, 1192, 415, 1232),
  b('614.18', 70, 1252, 220, 1298),
  b('+1.56', 440, 1252, 545, 1298),
  b('-5.82', 675, 1252, 780, 1298),
  b('-5.82', 910, 1252, 1018, 1298),
  b('占比 12.92%', 70, 1310, 245, 1348),
  b('今日收益更新', 350, 1310, 545, 1348),
  b('-0.99%', 670, 1310, 780, 1348),

  // Cash item: 余额宝 (Bucket 3 EMPTY, +3.47 strictly in Bucket 4!)
  b('余额宝', 70, 1418, 200, 1468),
  b('灵活取用', 70, 1480, 215, 1520),
  b('580.09', 70, 1540, 220, 1586),
  b('0.00', 455, 1540, 545, 1586),
  b('+3.47', 905, 1540, 1018, 1586),
  b('占比 12.20%', 70, 1598, 245, 1636),

  // Fund 4: 国泰纳斯达克100指数(QDII) (NO trailing A/C suffix — must keep untouched!)
  b('国泰纳斯达克100指数(QDII)', 70, 1705, 600, 1755),
  b('基金 进阶理财 定投', 70, 1768, 415, 1808),
  b('521.85', 70, 1828, 220, 1874),
  b('+1.90', 440, 1828, 545, 1874),
  b('-38.15', 655, 1828, 780, 1874),
  b('-38.15', 895, 1828, 1018, 1874),
  b('占比 10.97%', 70, 1886, 245, 1924),
  b('今日收益更新', 350, 1886, 545, 1924),
  b('-7.06%', 670, 1886, 780, 1924),

  // Fund 5: 大成纳斯达克100ETF联接(QDII)A
  b('大成纳斯达克100ETF联接(QDII)A', 70, 1990, 680, 2040),
  b('基金 进阶理财 定投', 70, 2052, 415, 2092),
  b('484.94', 70, 2112, 220, 2158),
  b('+1.82', 440, 2112, 545, 2158),
  b('-10.06', 655, 2112, 780, 2158),
  b('-10.06', 895, 2112, 1018, 2158),
  b('占比 10.20%', 70, 2170, 245, 2208),
  b('今日收益更新', 350, 2170, 545, 2208),
  b('-2.07%', 670, 2170, 780, 2208),
];

// =========================================================================
// Screen 2 (matches photo-20261222-222431-wzqn8f.jpg):
// Includes QDIDC typo on 南方纳斯达克100指数(QDIDC -> (QDII)C, 日经225 -> qdii_global
// =========================================================================
const screen2Boxes: OcrTextBox[] = [
  b('10:09', 60, 48, 170, 96),
  b('全部持有', 140, 165, 360, 225),
  b('名称/金额', 70, 405, 240, 447),
  b('日收益', 410, 405, 535, 447),
  b('持有收益', 630, 405, 780, 447),
  b('累计收益', 875, 405, 1020, 447),

  // Fund 6: 南方纳斯达克100指数(QDIDC -> (QDII)C (multi-line \n test embedded!)
  b('南方纳斯达克100指数(QDIDC\n基金 进阶理财 定投', 70, 495, 635, 600),
  b('316.59', 70, 620, 220, 666),
  b('+0.82', 440, 620, 545, 666),
  b('+1.59', 670, 620, 780, 666),
  b('+12.46', 890, 620, 1018, 666),
  b('占比 6.66%', 70, 678, 225, 716),
  b('今日收益更新', 350, 678, 545, 716),
  b('+0.52%', 665, 678, 780, 716),

  // Fund 7: 华安三菱日联日经225ETF联接(QDII)A
  b('华安三菱日联日经225ETF联接(QDII)A', 70, 785, 750, 835),
  b('基金 进阶理财 定投 金选指数基金', 70, 848, 650, 888),
  b('245.44', 70, 908, 220, 954),
  b('-1.80', 440, 908, 545, 954),
  b('-4.56', 675, 908, 780, 954),
  b('-4.56', 910, 908, 1018, 954),
  b('占比 5.16%', 70, 966, 225, 1004),
  b('今日收益更新', 350, 966, 545, 1004),
  b('-1.86%', 670, 966, 780, 1004),

  // Fund 8: 广发纳斯达克100ETF联接(QDII)A
  b('广发纳斯达克100ETF联接(QDII)A', 70, 1072, 680, 1122),
  b('基金 进阶理财 定投', 70, 1134, 415, 1174),
  b('174.87', 70, 1194, 220, 1240),
  b('+0.47', 440, 1194, 545, 1240),
  b('-5.13', 675, 1194, 780, 1240),
  b('-5.13', 910, 1194, 1018, 1240),
  b('占比 3.68%', 70, 1252, 225, 1290),
  b('今日收益更新', 350, 1252, 545, 1290),
  b('-3.02%', 670, 1252, 780, 1290),

  // Fund 9: 华泰柏瑞纳斯达克100ETF联接(QDII)A
  b('华泰柏瑞纳斯达克100ETF联接(QDII)A', 70, 1358, 740, 1408),
  b('基金 进阶理财 定投', 70, 1420, 415, 1460),
  b('169.71', 70, 1480, 220, 1526),
  b('+0.53', 440, 1480, 545, 1526),
  b('+4.71', 670, 1480, 780, 1526),
  b('+4.71', 905, 1480, 1018, 1526),
  b('占比 3.57%', 70, 1538, 225, 1576),
  b('今日收益更新', 350, 1538, 545, 1576),
  b('+3.04%', 665, 1538, 780, 1576),

  // Fund 10: 华安纳斯达克100ETF联接(QDII)A
  b('华安纳斯达克100ETF联接(QDII)A', 70, 1644, 680, 1694),
  b('基金 进阶理财', 70, 1706, 300, 1746),
  b('78.03', 70, 1766, 200, 1812),
  b('+0.29', 440, 1766, 545, 1812),
  b('-6.97', 675, 1766, 780, 1812),
  b('-6.97', 910, 1766, 1018, 1812),
  b('占比 1.64%', 70, 1824, 225, 1862),
  b('今日收益更新', 350, 1824, 545, 1862),
  b('-8.20%', 670, 1824, 780, 1862),

  // Fund 11: 景顺长城纳斯达克科技市值加权ETF联接(QDII)A
  b('景顺长城纳斯达克科技市值加权ETF联接(QDII)A', 70, 1930, 860, 1980),
  b('基金 进阶理财', 70, 1992, 300, 2032),
  b('42.15', 70, 2052, 200, 2098),
  b('+0.27', 440, 2052, 545, 2098),
  b('-7.85', 675, 2052, 780, 2098),
  b('-7.85', 910, 2052, 1018, 2098),
  b('占比 0.89%', 70, 2110, 225, 2148),
  b('今日收益更新', 350, 2110, 545, 2148),
  b('-15.70%', 655, 2110, 780, 2148),
];

const res1 = parseOcrLayout(screen1Boxes, W, H);
const res2 = parseOcrLayout(screen2Boxes, W, H);
const all = [...res1.rows, ...res2.rows];

const funds = all.filter((r) => r.asset_type === 'fund');
const cash = all.filter((r) => r.asset_type === 'cash');

assert.equal(funds.length, 11, `Expected EXACTLY 11 funds across 2 screens, got ${funds.length}`);
assert.equal(cash.length, 1, 'Expected EXACTLY 1 cash item (余额宝)');

// Verify 余额宝 zero column shifting
const yeb = cash[0];
assert.equal(yeb.fund_name, '余额宝');
assert.equal(yeb.hold_amount, 580.09);
assert.equal(yeb.daily_profit, 0);
assert.equal(yeb.hold_profit, null, 'CRITICAL: 余额宝 hold_profit MUST be null!');
assert.equal(yeb.total_profit, 3.47, 'CRITICAL: 余额宝 total_profit MUST be 3.47!');

// Verify helper
const byName = new Map(funds.map((f) => [f.fund_name, f]));
const check = (name: string, amt: number, daily: number, hold: number, total: number, mt?: string) => {
  const f = byName.get(name);
  assert.ok(f, `Missing fund: ${name}`);
  assert.equal(f.hold_amount, amt, `${name} hold_amount`);
  assert.equal(f.daily_profit, daily, `${name} daily_profit`);
  assert.equal(f.hold_profit, hold, `${name} hold_profit`);
  assert.equal(f.total_profit, total, `${name} total_profit`);
  if (mt) assert.equal(inferMarketType(f.fund_name), mt, `${name} marketType`);
};

check('摩根标普500指数(QDII)A', 857.34, 5.16, -25.66, -25.66, 'qdii_us');
check('南方纳斯达克100指数(QDII)A', 669.42, 1.77, -10.58, -10.58, 'qdii_us');
check('大成标普500等权重指数(QDII)A', 614.18, 1.56, -5.82, -5.82, 'qdii_us');
check('国泰纳斯达克100指数(QDII)', 521.85, 1.9, -38.15, -38.15, 'qdii_us');
check('大成纳斯达克100ETF联接(QDII)A', 484.94, 1.82, -10.06, -10.06, 'qdii_us');
check('南方纳斯达克100指数(QDII)C', 316.59, 0.82, 1.59, 12.46, 'qdii_us');
check('华安三菱日联日经225ETF联接(QDII)A', 245.44, -1.8, -4.56, -4.56, 'qdii_global');
check('广发纳斯达克100ETF联接(QDII)A', 174.87, 0.47, -5.13, -5.13, 'qdii_us');
check('华泰柏瑞纳斯达克100ETF联接(QDII)A', 169.71, 0.53, 4.71, 4.71, 'qdii_us');
check('华安纳斯达克100ETF联接(QDII)A', 78.03, 0.29, -6.97, -6.97, 'qdii_us');
check('景顺长城纳斯达克科技市值加权ETF联接(QDII)A', 42.15, 0.27, -7.85, -7.85, 'qdii_us');

// Also test cropped-header fallback buckets!
const croppedBoxes = screen2Boxes.filter((bx) => bx.top >= 490);
const croppedRes = parseOcrLayout(croppedBoxes, W, H);
assert.equal(croppedRes.usedFallbackBuckets, true, 'Missing header should trigger fallback buckets');
assert.equal(croppedRes.rows.length, 6, 'Cropped header fallback should still parse all 6 funds');
assert.equal(croppedRes.rows[0].hold_profit, 1.59);
assert.equal(croppedRes.rows[0].total_profit, 12.46);

// Confirm typo cleaner preserves suffix-less funds
assert.equal(cleanOcrFundName('国泰纳斯达克100指数(QDII)'), '国泰纳斯达克100指数(QDII)');
assert.equal(cleanOcrFundName('南方纳斯达克100指数(QDIDC'), '南方纳斯达克100指数(QDII)C');

console.log('ALL PURE-LOCAL 2-SCREEN ALIPAY OCR TESTS PASSED!');
console.log(
  JSON.stringify(
    {
      fund_count: funds.length,
      cash_count: cash.length,
      cash: {
        name: yeb.fund_name,
        amount: yeb.hold_amount,
        daily: yeb.daily_profit,
        hold: yeb.hold_profit,
        total: yeb.total_profit,
      },
      funds: funds.map((f) => ({
        name: f.fund_name,
        mt: inferMarketType(f.fund_name),
        amount: f.hold_amount,
        daily: f.daily_profit,
        hold: f.hold_profit,
        total: f.total_profit,
        rate: f.hold_profit_rate,
      })),
    },
    null,
    2
  )
);
