import assert from 'node:assert/strict';
import { computeOrderSchedule } from '../marketRules';
import { getNextValidNavPoint, settlePendingBuyOrdersPure } from '../pendingSettlement';
import { calculateBuyOrder } from '../finance';
import type { Holding, Transaction } from '../../types';

// 1. 15:00 cutoff rule (A-share vs QDII)
const aBefore = computeOrderSchedule('2026-12-21 14:30', 'a_share'); // Mon 14:30
assert.equal(aBefore.afterCutoff, false);
assert.equal(aBefore.targetNavDate, '2026-12-21');
assert.equal(aBefore.expectedConfirmDate, '2026-12-22'); // T+1

const aAfter = computeOrderSchedule('2026-12-21 15:10', 'a_share'); // Mon 15:10
assert.equal(aAfter.afterCutoff, true);
assert.equal(aAfter.targetNavDate, '2026-12-22');
assert.equal(aAfter.expectedConfirmDate, '2026-12-23'); // T+1 after next trading day

const qdiiBefore = computeOrderSchedule('2026-12-21 14:45', 'qdii_us'); // Mon 14:45
assert.equal(qdiiBefore.targetNavDate, '2026-12-21');
assert.equal(qdiiBefore.expectedConfirmDate, '2026-12-23'); // T+2

const qdiiFridayAfter = computeOrderSchedule('2026-12-18 15:05', 'qdii_us'); // Fri 15:05 -> Mon 12-21 -> Wed 12-23
assert.equal(qdiiFridayAfter.targetNavDate, '2026-12-21');
assert.equal(qdiiFridayAfter.expectedConfirmDate, '2026-12-23');
console.log('TEST 1 PASS: 15:00 cutoff & T+1/T+2 schedule verified');

// 2. Multiple pending manual buys on different dates match their OWN exact FSRQ DWJZ (never mixing latest DWJZ)
const baseHolding: Holding = {
  id: 'h-270042',
  fundCode: '270042',
  fundName: '广发纳斯达克100ETF联接(QDII)A',
  accountId: 'alipay',
  marketType: 'qdii_us',
  benchmarkId: 'ndx',
  shares: 100,
  costBasis: 600,
  avgCost: 6.0,
  realizedProfit: 0,
  yesterdayNav: 6.10,
  latestNav: 6.20,
  navDate: '2026-12-22',
  navStatus: 'updated',
  trackingBeta: 0.96,
  defaultFeeRate: 0.0012,
  purchaseLimitText: '限购100',
  lastDcaDate: null,
  navUpdatedAt: '2026-12-22',
};

const tx1: Transaction = {
  id: 'tx-1',
  holdingId: 'h-270042',
  fundCode: '270042',
  fundName: '广发纳斯达克100ETF联接(QDII)A',
  accountId: 'alipay',
  marketType: 'qdii_us',
  type: 'buy',
  status: 'pending',
  autoConfirm: true,
  date: '2026-12-21',
  targetNavDate: '2026-12-21',
  amount: 500,
  fee: 0,
  feeRate: 0.0012,
  nav: 0,
  shares: 0,
  source: 'manual',
};

const tx2: Transaction = {
  id: 'tx-2',
  holdingId: 'h-270042',
  fundCode: '270042',
  fundName: '广发纳斯达克100ETF联接(QDII)A',
  accountId: 'alipay',
  marketType: 'qdii_us',
  type: 'buy',
  status: 'pending',
  autoConfirm: true,
  date: '2026-12-22',
  targetNavDate: '2026-12-22',
  amount: 300,
  fee: 0,
  feeRate: 0.0012,
  nav: 0,
  shares: 0,
  source: 'manual',
};

const txFuture: Transaction = {
  id: 'tx-3',
  holdingId: 'h-270042',
  fundCode: '270042',
  fundName: '广发纳斯达克100ETF联接(QDII)A',
  accountId: 'alipay',
  marketType: 'qdii_us',
  type: 'buy',
  status: 'pending',
  autoConfirm: true,
  date: '2026-12-23',
  targetNavDate: '2026-12-23',
  amount: 200,
  fee: 0,
  feeRate: 0.0012,
  nav: 0,
  shares: 0,
  source: 'manual',
};

const navHistoryByCode = {
  '270042': [
    { date: '2026-12-18', nav: 6.00 },
    { date: '2026-12-21', nav: 6.10 },
    { date: '2026-12-22', nav: 6.20 },
  ],
};

const res1 = settlePendingBuyOrdersPure({
  holdings: [baseHolding],
  transactions: [tx1, tx2, txFuture],
  navHistoryByCode,
});

assert.equal(res1.settledCount, 2, 'tx1 (12-21) and tx2 (12-22) should settle; tx3 (12-23) stays pending');
const sTx1 = res1.transactions.find((t) => t.id === 'tx-1')!;
const sTx2 = res1.transactions.find((t) => t.id === 'tx-2')!;
const sTx3 = res1.transactions.find((t) => t.id === 'tx-3')!;

assert.equal(sTx1.status, 'confirmed');
assert.equal(sTx1.nav, 6.10, 'tx1 MUST use 12-21 DWJZ (6.10), NOT latest 6.20!');
assert.equal(sTx1.settledBy, 'auto');
assert.equal(sTx2.status, 'confirmed');
assert.equal(sTx2.nav, 6.20);
assert.equal(sTx3.status, 'pending', 'tx3 (12-23) > latestLsjzDate (12-22) MUST remain pending');

const exp1 = calculateBuyOrder(500, 6.10, 0.0012).confirmedShares;
const exp2 = calculateBuyOrder(300, 6.20, 0.0012).confirmedShares;
const hAfter = res1.holdings[0];
assert.ok(Math.abs(hAfter.shares - (100 + exp1 + exp2)) < 1e-8);
assert.equal(hAfter.costBasis, 600 + 500 + 300);
console.log('TEST 2 PASS: Multi-date exact FSRQ DWJZ matching verified');

// 3. Idempotency check
const res2 = settlePendingBuyOrdersPure({
  holdings: res1.holdings,
  transactions: res1.transactions,
  navHistoryByCode,
});
assert.equal(res2.settledCount, 0);
assert.equal(res2.holdings[0].shares, hAfter.shares);
assert.equal(res2.holdings[0].costBasis, hAfter.costBasis);
console.log('TEST 3 PASS: Repeated settlePendingBuyOrdersPure() is 100% idempotent');

// 4. Overseas holiday missing FSRQ -> marks needsReview, NEVER settles with wrong date!
const txHoliday: Transaction = {
  id: 'tx-holiday',
  holdingId: 'h-270042',
  fundCode: '270042',
  fundName: '广发纳斯达克100ETF联接(QDII)A',
  accountId: 'alipay',
  marketType: 'qdii_us',
  type: 'buy',
  status: 'pending',
  autoConfirm: true,
  date: '2026-11-26', // US Thanksgiving holiday!
  targetNavDate: '2026-11-26',
  amount: 400,
  fee: 0,
  feeRate: 0.0012,
  nav: 0,
  shares: 0,
  source: 'manual',
};

const holidayHistory = {
  '270042': [
    { date: '2026-11-25', nav: 5.90 },
    // 2026-11-26 missing!
    { date: '2026-11-27', nav: 5.95 },
    { date: '2026-11-30', nav: 6.02 },
  ],
};

const resHoliday = settlePendingBuyOrdersPure({
  holdings: [baseHolding],
  transactions: [txHoliday],
  navHistoryByCode: holidayHistory,
});
assert.equal(resHoliday.settledCount, 0);
assert.equal(resHoliday.needsReviewCount, 1);
assert.equal(resHoliday.transactions[0].status, 'pending');
assert.equal(resHoliday.transactions[0].needsReview, true);
assert.equal(resHoliday.transactions[0].reviewReason, '该日无净值/可能休市');
assert.equal(resHoliday.holdings[0].shares, 100, 'Shares must NOT change on needsReview');
const nextValid = getNextValidNavPoint(holidayHistory['270042'], '2026-11-26');
assert.deepEqual(nextValid, { date: '2026-11-27', nav: 5.95 });
console.log('TEST 4 PASS: Overseas holiday missing FSRQ flagged needsReview & next valid NAV resolved');
