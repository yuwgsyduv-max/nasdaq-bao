import assert from 'node:assert/strict';
import { cleanOcrFundName, parseOcrLayout } from '../ocrLayoutParser';
import { inferMarketType } from '../marketRules';
import type { OcrTextBox } from '../../services/offlineOcr';

const W = 1080;
const H = 2400;

function box(text: string, left: number, top: number, right: number, bottom: number, confidence = 0.94): OcrTextBox {
  return { text, left, top, right, bottom, confidence };
}

// =========================================================================
// Test Case 1: Header = 「金额 + 日收益」, wrapped name with C suffix,
// percentage noise, status bar & bottom nav noise.
// EXPECT: daily_profit extracted, hold_profit STRICTLY null!
// =========================================================================
const case1Boxes: OcrTextBox[] = [
  box('14:32', 40, 40, 160, 90),
  box('88%', 940, 40, 1040, 90),
  box('排序', 760, 220, 860, 265),
  box('筛选', 900, 220, 1000, 265),
  box('基金名称', 48, 300, 240, 350),
  box('持有金额', 520, 300, 720, 350),
  box('日收益', 810, 300, 1010, 350),
  box('广发纳斯达克100ETF', 48, 420, 440, 470, 0.96),
  box('联接C', 48, 476, 200, 520, 0.95),
  box('12,680.45', 520, 440, 720, 490, 0.97),
  box('+112.40', 810, 430, 1010, 475, 0.95),
  box('+0.89%', 830, 480, 1000, 518, 0.95),
  box('易方达沪深300ETF联接C', 48, 620, 460, 670, 0.93),
  box('8,540.00', 520, 620, 720, 670, 0.96),
  box('-42.60', 810, 610, 1010, 655, 0.92),
  box('-0.50%', 830, 660, 1000, 698, 0.92),
  box('持有', 120, 2240, 220, 2310),
  box('全部', 450, 2240, 550, 2310),
];

const res1 = parseOcrLayout(case1Boxes, W, H);
assert.equal(res1.header?.hasAmountCol, true, 'Case 1 should detect amount column');
assert.equal(res1.header?.hasDailyProfitCol, true, 'Case 1 should detect daily_profit column');
assert.equal(res1.header?.hasHoldProfitCol, false, 'Case 1 must NOT detect hold_profit column');
assert.equal(res1.rows.length, 2, 'Case 1 should extract exactly 2 fund rows');
assert.equal(res1.rows[0].fund_name, '广发纳斯达克100ETF联接C');
assert.equal(res1.rows[0].share_class, 'C');
assert.equal(res1.rows[0].hold_amount, 12680.45);
assert.equal(res1.rows[0].daily_profit, 112.4);
assert.equal(res1.rows[0].hold_profit, null, 'CRITICAL: daily_profit must NEVER fill hold_profit');
assert.equal(res1.rows[0].profitMissing, true);
assert.equal(res1.rows[1].fund_name, '易方达沪深300ETF联接C');
assert.equal(res1.rows[1].share_class, 'C');
assert.equal(res1.rows[1].hold_amount, 8540.0);
assert.equal(res1.rows[1].daily_profit, -42.6);
assert.equal(res1.rows[1].hold_profit, null, 'CRITICAL: daily_profit must NEVER fill hold_profit');

// =========================================================================
// Test Case 2: Header = 「金额 + 持有收益」, side-by-side columns
// =========================================================================
const case2Boxes: OcrTextBox[] = [
  box('名称', 48, 280, 180, 330),
  box('金额', 520, 280, 680, 330),
  box('持有收益', 800, 280, 1020, 330),
  box('广发纯债债券A', 48, 410, 360, 460, 0.96),
  box('5,120.50', 520, 410, 700, 460, 0.95),
  box('+96.45', 810, 410, 1010, 460, 0.94),
  box('易方达黄金主题', 48, 590, 340, 640, 0.72),
  box('LOFE', 48, 646, 170, 688, 0.68),
  box('3,250.15', 520, 610, 700, 660, 0.91),
  box('-215.40', 810, 610, 1010, 660, 0.74),
];

const res2 = parseOcrLayout(case2Boxes, W, H);
assert.equal(res2.header?.hasHoldProfitCol, true);
assert.equal(res2.header?.hasDailyProfitCol, false);
assert.equal(res2.rows.length, 2);
assert.equal(res2.rows[0].fund_name, '广发纯债债券A');
assert.equal(res2.rows[0].share_class, 'A');
assert.equal(res2.rows[0].hold_amount, 5120.5);
assert.equal(res2.rows[0].hold_profit, 96.45);
assert.equal(res2.rows[0].daily_profit, null);
assert.equal(res2.rows[1].fund_name, '易方达黄金主题LOFE');
assert.equal(res2.rows[1].share_class, 'E');
assert.equal(res2.rows[1].hold_amount, 3250.15);
assert.equal(res2.rows[1].hold_profit, -215.4);
assert.equal(res2.rows[1].lowConfidence, true);

// =========================================================================
// Test Case 3: Stacked right-side values under single X band
// =========================================================================
const case3Boxes: OcrTextBox[] = [
  box('基金名称', 48, 280, 220, 330),
  box('金额', 460, 280, 580, 330),
  box('日收益', 650, 280, 790, 330),
  box('持有收益', 850, 280, 1020, 330),
  box('华夏恒生科技ETF联接A', 48, 420, 440, 470, 0.94),
  box('4,620.80', 800, 405, 1000, 445, 0.95),
  box('+58.20', 800, 452, 1000, 492, 0.93),
  box('-215.40', 800, 499, 1000, 539, 0.92),
];

const res3 = parseOcrLayout(case3Boxes, W, H);
assert.equal(res3.rows.length, 1);
assert.equal(res3.rows[0].share_class, 'A');
assert.equal(res3.rows[0].hold_amount, 4620.8);
assert.equal(res3.rows[0].daily_profit, 58.2);
assert.equal(res3.rows[0].hold_profit, -215.4);

// =========================================================================
// Test Case 4: Real-device Alipay 4-column holdings screenshot simulation
// Header: 名称 | 日收益 | 持有收益 | 累计收益
// Contains: QDIDC/QDIDA/(DII)A typos, concatenated tag lines, promo banner,
// 占比 X.XX% rows, 今日收益更新 / 昨日收益更新 aux lines.
// MUST return EXACTLY 5 funds (zero orphan cards!).
// =========================================================================
const case4Boxes: OcrTextBox[] = [
  // Status bar
  box('13:38', 48, 40, 160, 88),
  box('92%', 940, 40, 1035, 88),

  // 4-column Alipay header
  box('名称', 48, 250, 160, 296),
  box('日收益', 430, 250, 570, 296),
  box('持有收益', 630, 250, 800, 296),
  box('累计收益', 850, 250, 1030, 296),
  box('金额/占比排序', 48, 304, 260, 340),

  // --- Fund 1: 南方纳斯达克100指数(QDIDC -> (QDII)C ---
  box('南方纳斯达克100指数(QDIDC', 48, 390, 620, 442, 0.93),
  box('基金进阶理财定投金选指数基金园', 48, 452, 560, 488, 0.89),
  box('316.59', 48, 502, 210, 550, 0.97),
  box('+0.82', 440, 502, 565, 550, 0.96),
  box('+1.59', 650, 502, 775, 550, 0.96),
  box('+12.46', 865, 502, 1020, 550, 0.96),
  box('占比 6.66%', 48, 558, 220, 594, 0.94),
  box('今日收益更新', 420, 558, 590, 594, 0.92),
  box('+0.50%', 660, 558, 775, 594, 0.95),

  // --- Middle Promo Banner (NO numeric anchor) ---
  box('震荡市起伏？看看什么好', 60, 650, 540, 695, 0.91),
  box('近一年正收益，平滑波动 去看看', 60, 702, 620, 742, 0.90),

  // --- Fund 2: 华安三菱日联日经225ETF联接(QDIDA -> (QDII)A (qdii_global!) ---
  box('华安三菱日联日经225ETF联接(QDIDA', 48, 810, 720, 862, 0.92),
  box('基金定投金选指数基金', 48, 872, 420, 908, 0.90),
  box('245.44', 48, 922, 210, 970, 0.97),
  box('-1.80', 440, 922, 565, 970, 0.95),
  box('-4.56', 650, 922, 775, 970, 0.95),
  box('-4.56', 870, 922, 1015, 970, 0.95),
  box('占比 5.16%', 48, 978, 220, 1014, 0.94),
  box('昨日收益更新', 420, 978, 590, 1014, 0.93),

  // --- Fund 3: (DII)A typo ---
  box('易方达标普500指数(DII)A', 48, 1090, 590, 1142, 0.93),
  box('进阶理财 定投', 48, 1152, 280, 1188, 0.90),
  box('174.42', 48, 1202, 210, 1250, 0.97),
  box('+2.37', 440, 1202, 565, 1250, 0.96),
  box('-5.58', 650, 1202, 775, 1250, 0.95),
  box('+8.10', 870, 1202, 1015, 1250, 0.95),
  box('占比 3.67%', 48, 1258, 220, 1294, 0.94),

  // --- Fund 4 ---
  box('广发纳斯达克100ETF联接(QDIDC', 48, 1370, 660, 1422, 0.94),
  box('基金 金选指数基金', 48, 1432, 340, 1468, 0.91),
  box('169.71', 48, 1482, 210, 1530, 0.97),
  box('+0.53', 440, 1482, 565, 1530, 0.96),
  box('+4.71', 650, 1482, 775, 1530, 0.96),
  box('+4.71', 870, 1482, 1015, 1530, 0.96),
  box('占比 3.57%', 48, 1538, 220, 1574, 0.94),

  // --- Fund 5 ---
  box('大成纳斯达克100ETF联接A', 48, 1650, 560, 1702, 0.94),
  box('指数基金', 48, 1712, 220, 1748, 0.92),
  box('78.03', 48, 1762, 195, 1810, 0.97),
  box('+0.29', 440, 1762, 565, 1810, 0.96),
  box('-6.97', 650, 1762, 775, 1810, 0.95),
  box('-6.97', 870, 1762, 1015, 1810, 0.95),
  box('占比 1.64%', 48, 1818, 220, 1854, 0.94),

  // Orphan text block with NO numeric anchor (must be discarded!)
  box('更多精选指数基金推荐', 48, 1960, 440, 2005, 0.90),

  // Bottom nav
  box('持有', 120, 2260, 220, 2320),
  box('理财', 480, 2260, 580, 2320),
];

const res4 = parseOcrLayout(case4Boxes, W, H);
assert.equal(res4.header?.hasDailyProfitCol, true, 'Case 4 must detect daily_profit column');
assert.equal(res4.header?.hasHoldProfitCol, true, 'Case 4 must detect hold_profit column');
assert.equal(res4.header?.hasTotalProfitCol, true, 'Case 4 must detect total_profit column');
assert.equal(res4.rows.length, 5, `Case 4 MUST extract EXACTLY 5 funds, got ${res4.rows.length}`);

// Fund 1 verification
assert.equal(res4.rows[0].fund_name, '南方纳斯达克100指数(QDII)C');
assert.equal(res4.rows[0].share_class, 'C');
assert.equal(res4.rows[0].hold_amount, 316.59);
assert.equal(res4.rows[0].daily_profit, 0.82);
assert.equal(res4.rows[0].hold_profit, 1.59, 'CRITICAL: hold_profit MUST be 1.59, NOT total_profit 12.46!');
assert.equal(res4.rows[0].total_profit, 12.46);
assert.equal(inferMarketType(res4.rows[0].fund_name), 'qdii_us');

// Fund 2 verification (Nikkei 225 -> qdii_global!)
assert.equal(res4.rows[1].fund_name, '华安三菱日联日经225ETF联接(QDII)A');
assert.equal(res4.rows[1].share_class, 'A');
assert.equal(res4.rows[1].hold_amount, 245.44);
assert.equal(res4.rows[1].daily_profit, -1.80);
assert.equal(res4.rows[1].hold_profit, -4.56);
assert.equal(inferMarketType(res4.rows[1].fund_name), 'qdii_global', 'Nikkei 225 MUST map to qdii_global!');

// Fund 3 verification ((DII)A -> (QDII)A)
assert.equal(res4.rows[2].fund_name, '易方达标普500指数(QDII)A');
assert.equal(res4.rows[2].share_class, 'A');
assert.equal(res4.rows[2].hold_amount, 174.42);
assert.equal(res4.rows[2].daily_profit, 2.37);
assert.equal(res4.rows[2].hold_profit, -5.58);
assert.equal(res4.rows[2].total_profit, 8.10);

// Fund 4 verification
assert.equal(res4.rows[3].hold_amount, 169.71);
assert.equal(res4.rows[3].daily_profit, 0.53);
assert.equal(res4.rows[3].hold_profit, 4.71);

// Fund 5 verification
assert.equal(res4.rows[4].hold_amount, 78.03);
assert.equal(res4.rows[4].daily_profit, 0.29);
assert.equal(res4.rows[4].hold_profit, -6.97);

// Confirm typo cleaner standalone checks
assert.equal(cleanOcrFundName('南方纳斯达克100指数(QDIDC'), '南方纳斯达克100指数(QDII)C');
assert.equal(cleanOcrFundName('华安三菱日联日经225ETF联接(QDIDA'), '华安三菱日联日经225ETF联接(QDII)A');
assert.equal(cleanOcrFundName('易方达标普500指数(DII)A'), '易方达标普500指数(QDII)A');
assert.equal(cleanOcrFundName('博时纳指100(DII)C'), '博时纳指100(QDII)C');

console.log('ALL 4 OCR LAYOUT PARSER UNIT TESTS PASSED!');
console.log(
  JSON.stringify(
    {
      case4_count: res4.rows.length,
      case4_header: res4.header?.columns.map((c) => `${c.role}:${c.label}`),
      case4: res4.rows.map((r) => ({
        fund_name: r.fund_name,
        share_class: r.share_class,
        marketType: inferMarketType(r.fund_name),
        hold_amount: r.hold_amount,
        daily_profit: r.daily_profit,
        hold_profit: r.hold_profit,
        total_profit: r.total_profit,
      })),
    },
    null,
    2
  )
);
