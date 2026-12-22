import assert from 'node:assert/strict';
import { parseOcrLayout } from '../ocrLayoutParser';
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
  // Status bar noise (y < 0.08 * 2400 = 192)
  box('14:32', 40, 40, 160, 90),
  box('88%', 940, 40, 1040, 90),
  // Action button noise
  box('排序', 760, 220, 860, 265),
  box('筛选', 900, 220, 1000, 265),
  // Table header: 名称 | 金额 | 日收益
  box('基金名称', 48, 300, 240, 350),
  box('持有金额', 520, 300, 720, 350),
  box('日收益', 810, 300, 1010, 350),
  // Row 1: wrapped name ending in C + amount + daily profit + % noise
  box('广发纳斯达克100ETF', 48, 420, 440, 470, 0.96),
  box('联接C', 48, 476, 200, 520, 0.95),
  box('12,680.45', 520, 440, 720, 490, 0.97),
  box('+112.40', 810, 430, 1010, 475, 0.95),
  box('+0.89%', 830, 480, 1000, 518, 0.95),
  // Row 2: negative daily profit + % noise
  box('易方达沪深300ETF联接C', 48, 620, 460, 670, 0.93),
  box('8,540.00', 520, 620, 720, 670, 0.96),
  box('-42.60', 810, 610, 1010, 655, 0.92),
  box('-0.50%', 830, 660, 1000, 698, 0.92),
  // Bottom nav noise (y > 0.91 * 2400 = 2184)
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
// Test Case 2: Header = 「金额 + 持有收益」, side-by-side columns,
// A/E share classes, low confidence row flagged.
// =========================================================================
const case2Boxes: OcrTextBox[] = [
  box('名称', 48, 280, 180, 330),
  box('金额', 520, 280, 680, 330),
  box('持有收益', 800, 280, 1020, 330),
  // Row 1: A class, normal confidence
  box('广发纯债债券A', 48, 410, 360, 460, 0.96),
  box('5,120.50', 520, 410, 700, 460, 0.95),
  box('+96.45', 810, 410, 1010, 460, 0.94),
  // Row 2: E class, wrapped + low confidence
  box('易方达黄金主题', 48, 590, 340, 640, 0.72),
  box('LOFE', 48, 646, 170, 688, 0.68),
  box('3,250.15', 520, 610, 700, 660, 0.91),
  box('-215.40', 810, 610, 1010, 660, 0.74),
];

const res2 = parseOcrLayout(case2Boxes, W, H);
assert.equal(res2.header?.hasHoldProfitCol, true, 'Case 2 should detect hold_profit column');
assert.equal(res2.header?.hasDailyProfitCol, false, 'Case 2 must NOT detect daily_profit column');
assert.equal(res2.rows.length, 2, 'Case 2 should extract exactly 2 fund rows');

assert.equal(res2.rows[0].fund_name, '广发纯债债券A');
assert.equal(res2.rows[0].share_class, 'A');
assert.equal(res2.rows[0].hold_amount, 5120.5);
assert.equal(res2.rows[0].hold_profit, 96.45);
assert.equal(res2.rows[0].daily_profit, null);
assert.equal(res2.rows[0].profitMissing, false);
assert.equal(res2.rows[0].lowConfidence, false);

assert.equal(res2.rows[1].fund_name, '易方达黄金主题LOFE');
assert.equal(res2.rows[1].share_class, 'E');
assert.equal(res2.rows[1].hold_amount, 3250.15);
assert.equal(res2.rows[1].hold_profit, -215.4);
assert.equal(res2.rows[1].lowConfidence, true, 'Low OCR confidence must be flagged');

// =========================================================================
// Test Case 3: Stacked right-side values under single X band
// Header = 「金额 + 日收益 + 持有收益」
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

console.log('ALL OCR LAYOUT PARSER UNIT TESTS PASSED!');
console.log(JSON.stringify({ case1: res1.rows, case2: res2.rows, case3: res3.rows }, null, 2));
