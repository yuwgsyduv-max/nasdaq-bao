import assert from 'node:assert/strict';
import {
  EM_TARGET_DEFS,
  isEastmoneyDomainTripped,
  parseTencentBatchSnapshot,
  recordEastmoneyDomainFailure,
  resetEastmoneyDomainCircuit,
} from '../../services/marketApi';
import {
  buildDailyProfitCalendar,
  calculateBreakEvenGain,
  calculateModifiedDietz,
  calculateTopUpProjection,
  computeHoldingMetrics,
} from '../finance';
import { formatCompactProfit } from '../format';
import type { Holding, MarketSnapshot, Transaction } from '../../types';

// ============================================================
// Module 1: Tencent Primary Batch Parser & Eastmoney Circuit Breaker
// ============================================================
const sampleTencentRaw = [
  'v_usNDX="200~纳斯达克100~.NDX~28003.51~27865.04~27945.75~720887888~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~~2026-12-24 14:15:59~138.47~0.50~28118.45~27938.34~USD";',
  'v_sh000300="1~沪深300~000300~3910.42~3929.50~3918.15~75540887~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~~20261225115300~-19.08~-0.49~3945.18~3910.42~";',
  'v_hkHSI="100~恒生指数~HSI~0~22593.490~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0.0~2026/12/24 09:05:00~0~0~0~0~";',
].join('\n');

const tencentParsed = parseTencentBatchSnapshot(sampleTencentRaw, EM_TARGET_DEFS);
assert.equal(tencentParsed.quotes.size, 3, 'Should parse 3 Tencent quotes');

const ndxQ = tencentParsed.quotes.get('ndx')!;
assert.equal(ndxQ.source, 'tencent');
assert.equal(ndxQ.price, 28003.51);
assert.equal(ndxQ.prevClose, 27865.04);
assert.ok(Math.abs(ndxQ.changePct - (28003.51 - 27865.04) / 27865.04) < 1e-6);
// 2026-12-24 14:15:59 EST (UTC-5) -> 2026-12-25 03:15:59 BJT
assert.equal(ndxQ.quoteDate, '2026-12-25');
assert.ok(ndxQ.quoteTime.includes('03:15'));

const csiQ = tencentParsed.quotes.get('csi300')!;
assert.equal(csiQ.quoteDate, '2026-12-25');
assert.ok(csiQ.quoteTime.includes('11:53'));

const hsiPreQ = tencentParsed.quotes.get('hsi')!;
assert.equal(hsiPreQ.price, 22593.49, 'Pre-market zero should fall back to prevClose');
assert.equal(hsiPreQ.changePct, 0);
assert.equal(hsiPreQ.statusLabel, '未开盘');

// Circuit breaker tests
resetEastmoneyDomainCircuit();
assert.equal(isEastmoneyDomainTripped('push2.eastmoney.com', 1000), false);
const trippedOnStream = recordEastmoneyDomainFailure(
  'push2.eastmoney.com',
  'unexpected end of stream on com.android.okhttp.Address',
  1000
);
assert.equal(trippedOnStream, true, 'unexpected end of stream must trip immediately');
assert.equal(isEastmoneyDomainTripped('push2.eastmoney.com', 2000), true);
assert.equal(isEastmoneyDomainTripped('push2.eastmoney.com', 65000), false, 'Should recover after 60s cooldown');

resetEastmoneyDomainCircuit();
assert.equal(recordEastmoneyDomainFailure('push2delay.eastmoney.com', 'timeout', 1000), false);
assert.equal(recordEastmoneyDomainFailure('push2delay.eastmoney.com', 'timeout', 2000), true, '2 consecutive failures must trip');
assert.equal(isEastmoneyDomainTripped('push2delay.eastmoney.com', 3000), true);
resetEastmoneyDomainCircuit();
console.log('MODULE 1 PASS: Tencent batch parser & Eastmoney same-domain circuit breaker');

// ============================================================
// Module 3: Backward Share Reconstruction & Zero Guard
// ============================================================
const baseHoldings: Holding[] = [
  {
    id: 'h1',
    accountId: 'acc1',
    fundCode: '017641',
    fundName: '南方纳指100C',
    marketType: 'qdii_us',
    shares: 110,
    costBasis: 110,
    avgCost: 1.0,
    trackingBeta: 1.0,
    defaultFeeRate: 0,
    purchaseLimitText: '不限购',
    latestNav: 1.2,
    yesterdayNav: 1.1,
    navDate: '2026-12-24',
    navStatus: 'updated',
    navUpdatedAt: '2026-12-24 官方DWJZ',
    realizedProfit: 0,
    lastDcaDate: null,
  },
];
const baseTxs: Transaction[] = [
  {
    id: 't_init',
    accountId: 'acc1',
    holdingId: 'h1',
    fundCode: '017641',
    fundName: '南方纳指100C',
    marketType: 'qdii_us',
    type: 'init',
    amount: 100,
    shares: 100,
    nav: 1.0,
    fee: 0,
    feeRate: 0,
    date: '2026-12-24',
    targetNavDate: '2026-12-24',
    confirmDate: '2026-12-24',
    status: 'confirmed',
  },
  {
    id: 't_buy',
    accountId: 'acc1',
    holdingId: 'h1',
    fundCode: '017641',
    fundName: '南方纳指100C',
    marketType: 'qdii_us',
    type: 'buy',
    amount: 12,
    shares: 10,
    nav: 1.2,
    fee: 0,
    feeRate: 0,
    date: '2026-12-24',
    targetNavDate: '2026-12-24',
    confirmDate: '2026-12-25',
    status: 'confirmed',
  },
];
const cal = buildDailyProfitCalendar({
  holdings: baseHoldings,
  transactions: baseTxs,
  navHistoryByCode: {
    '017641': [
      { date: '2026-12-22', nav: 1.0 },
      { date: '2026-12-23', nav: 1.1 },
      { date: '2026-12-24', nav: 1.2 },
    ],
  },
});
// On 2026-12-23: 100 shares * (1.1 - 1.0) = 10.00
// On 2026-12-24: 100 shares (excluding 10 bought on 12-24!) * (1.2 - 1.1) = 10.00
assert.equal(cal.length, 2);
const d23 = cal.find((c) => c.date === '2026-12-23')!;
const d24 = cal.find((c) => c.date === '2026-12-24')!;
assert.ok(Math.abs(d23.dailyProfit - 10.0) < 1e-6, `Expected 10.0 on 12-23, got ${d23.dailyProfit}`);
assert.ok(Math.abs(d24.dailyProfit - 10.0) < 1e-6, `Expected 10.0 on 12-24, got ${d24.dailyProfit}`);
assert.equal(formatCompactProfit(-0.003), '0');
assert.equal(formatCompactProfit(0.004), '0');
assert.equal(formatCompactProfit(0.55), '+0.55');
assert.equal(formatCompactProfit(1240), '+1.2k');
console.log('MODULE 3 PASS: Backward share reconstruction & compact profit zero-guard');

// ============================================================
// Module 4: Outer-fee TopUp, ModifiedDietz, BreakEven, Official dailyProfit
// ============================================================
// 4.1 Outer-fee TopUp reachability & formula
assert.equal(
  calculateTopUpProjection({
    currentShares: 1000,
    currentAvgCost: 2.0,
    currentNav: 1.0,
    targetAvgCost: 1.001, // <= 1.0 * (1 + 0.0015) = 1.0015 -> unreachable!
    feeRate: 0.0015,
  }),
  null,
  'target <= nav * (1 + feeRate) must return null'
);
assert.equal(
  calculateTopUpProjection({
    currentShares: 1000,
    currentAvgCost: 2.0,
    currentNav: 1.0,
    targetAvgCost: 2.1, // >= oldAvgCost -> unreachable!
    feeRate: 0.0015,
  }),
  null,
  'target >= oldAvgCost must return null'
);
const topUpOk = calculateTopUpProjection({
  currentShares: 1000,
  currentAvgCost: 2.0,
  currentNav: 1.0,
  targetAvgCost: 1.5,
  feeRate: 0.0015,
});
assert.ok(topUpOk !== null);
assert.ok(Math.abs(topUpOk.newAvgCost - 1.5) < 0.001);

// 4.2 Modified Dietz & BreakEven guards
assert.equal(
  calculateModifiedDietz({
    startValue: 0,
    periodProfit: 10,
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    cashFlows: [],
  }),
  null,
  'denominator <= 0.01 must return null'
);
assert.equal(calculateBreakEvenGain(-5), 0);
assert.equal(calculateBreakEvenGain(0), 0);
assert.equal(calculateBreakEvenGain(100), null);

// 4.3 Official DWJZ dailyProfit excludes newly confirmed shares on holding.navDate
const emptyMarket: MarketSnapshot = {
  ndxPrice: 0,
  ndxAllTimeHigh: 0,
  ndxChangePct: 0,
  ndxFuturesChangePct: 0,
  usdCnhPrice: 0,
  usdCnhChangePct: 0,
  indices: [],
  lastUpdated: '--:--',
  dataSource: 'empty',
};
const metrics = computeHoldingMetrics(baseHoldings[0], emptyMarket, baseTxs, 'official');
// baseHoldings[0].shares = 110, but 10 shares were confirmed with targetNavDate = '2026-12-24' === holding.navDate!
// So profitEligibleShares = 100, todayProfit = 100 * (1.2 - 1.1) = 10.0
assert.ok(Math.abs(metrics.todayProfit - 10.0) < 1e-6, `Expected 10.0, got ${metrics.todayProfit}`);
console.log('MODULE 4 PASS: Outer-fee topUp, ModifiedDietz/BreakEven guards & official dailyProfit exclusion');
