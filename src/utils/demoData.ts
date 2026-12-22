import type {
  Account,
  AutoInvestPlan,
  DailyFundBreakdown,
  DailyHistoryRecord,
  FundPreset,
  Holding,
  MarketSnapshot,
  Transaction,
} from '../types';
import {
  calculateBuyOrder,
  calculateQdiiEstimatedChange,
  calculateSellOrder,
  formatDateISO,
  roundTo,
} from './finance';

export const FUND_PRESETS: FundPreset[] = [
  {
    code: '270042',
    name: '广发纳指100ETF联接A',
    shortName: '广发纳指100A',
    company: '广发基金',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.8,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 0.96,
    purchaseLimitText: '限购100元',
    purchaseLimitAmount: 100,
    referenceNav: 6.482,
  },
  {
    code: '006479',
    name: '广发纳指100ETF联接C',
    shortName: '广发纳指100C',
    company: '广发基金',
    category: 'C类',
    defaultFeeRate: 0,
    managementFee: 0.8,
    custodyFee: 0.2,
    salesServiceFee: 0.3,
    trackingBeta: 0.96,
    purchaseLimitText: '限购100元',
    purchaseLimitAmount: 100,
    referenceNav: 6.328,
  },
  {
    code: '000055',
    name: '广发纳斯达克100C',
    shortName: '广发纳指C(旧)',
    company: '广发基金',
    category: 'C类',
    defaultFeeRate: 0,
    managementFee: 0.8,
    custodyFee: 0.2,
    salesServiceFee: 0.3,
    trackingBeta: 0.95,
    purchaseLimitText: '限购500元',
    purchaseLimitAmount: 500,
    referenceNav: 5.894,
  },
  {
    code: '040046',
    name: '华安纳斯达克100ETF联接A',
    shortName: '华安纳指100A',
    company: '华安基金',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.6,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 0.95,
    purchaseLimitText: '限购500元',
    purchaseLimitAmount: 500,
    referenceNav: 6.125,
  },
  {
    code: '017436',
    name: '华宝纳斯达克精选股票A',
    shortName: '华宝纳指精选A',
    company: '华宝基金',
    category: '精选',
    defaultFeeRate: 0.0015,
    managementFee: 1.2,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 1.06,
    purchaseLimitText: '限购1000元',
    purchaseLimitAmount: 1000,
    referenceNav: 2.154,
  },
  {
    code: '017437',
    name: '华宝纳斯达克精选股票C',
    shortName: '华宝纳指精选C',
    company: '华宝基金',
    category: '精选',
    defaultFeeRate: 0,
    managementFee: 1.2,
    custodyFee: 0.2,
    salesServiceFee: 0.4,
    trackingBeta: 1.06,
    purchaseLimitText: '限购1000元',
    purchaseLimitAmount: 1000,
    referenceNav: 2.118,
  },
  {
    code: '161130',
    name: '易方达纳斯达克100(QDII-LOF)A',
    shortName: '易方达纳指100A',
    company: '易方达基金',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.8,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 0.95,
    purchaseLimitText: '限购500元',
    purchaseLimitAmount: 500,
    referenceNav: 3.462,
  },
  {
    code: '016532',
    name: '嘉实纳斯达克100ETF联接A',
    shortName: '嘉实纳指100A',
    company: '嘉实基金',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.5,
    custodyFee: 0.1,
    salesServiceFee: 0,
    trackingBeta: 0.97,
    purchaseLimitText: '限购200元',
    purchaseLimitAmount: 200,
    referenceNav: 1.728,
  },
  {
    code: '019172',
    name: '摩根纳斯达克100指数(QDII)A',
    shortName: '摩根纳指100A',
    company: '摩根基金',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.5,
    custodyFee: 0.15,
    salesServiceFee: 0,
    trackingBeta: 0.96,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 1.486,
  },
  {
    code: '050025',
    name: '博时标普/纳斯达克100指数A',
    shortName: '博时纳指100A',
    company: '博时基金',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.6,
    custodyFee: 0.25,
    salesServiceFee: 0,
    trackingBeta: 0.96,
    purchaseLimitText: '限购300元',
    purchaseLimitAmount: 300,
    referenceNav: 4.925,
  },
  {
    code: '000834',
    name: '大成纳斯达克100ETF联接A',
    shortName: '大成纳指100A',
    company: '大成基金',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.8,
    custodyFee: 0.25,
    salesServiceFee: 0,
    trackingBeta: 0.95,
    purchaseLimitText: '限购100元',
    purchaseLimitAmount: 100,
    referenceNav: 3.184,
  },
  {
    code: '513100',
    name: '国泰纳斯达克100ETF(场内)',
    shortName: '纳指ETF 513100',
    company: '国泰基金',
    category: 'ETF',
    defaultFeeRate: 0.0001,
    managementFee: 0.6,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 1.0,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 1.642,
  },
  {
    code: '159941',
    name: '广发纳斯达克100ETF(场内)',
    shortName: '纳指ETF 159941',
    company: '广发基金',
    category: 'ETF',
    defaultFeeRate: 0.0001,
    managementFee: 0.8,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 1.0,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 1.189,
  },
];

export const DEFAULT_ACCOUNTS: Account[] = [
  { id: 'alipay', name: '支付宝', color: '#1677FF' },
  { id: 'tiantian', name: '天天基金', color: '#FF6B00' },
  { id: 'licaitong', name: '理财通', color: '#07C160' },
];

// Deterministic pseudo-random generator for reproducible realistic demo data
function createSeededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function getRecentTradingDays(count: number, endDate: Date = new Date()): string[] {
  const days: string[] = [];
  const cursor = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  // Walk backwards excluding weekends; end at yesterday so today can be live-estimated
  cursor.setDate(cursor.getDate() - 1);
  while (days.length < count) {
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6) {
      days.unshift(formatDateISO(cursor));
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return days;
}

export interface DemoDataset {
  accounts: Account[];
  holdings: Holding[];
  transactions: Transaction[];
  plans: AutoInvestPlan[];
  market: MarketSnapshot;
  dailyHistory: DailyHistoryRecord[];
}

export function createDemoDataset(): DemoDataset {
  const rand = createSeededRandom(20261221);
  const tradingDays = getRecentTradingDays(88); // ~4 months of weekdays
  const accounts = DEFAULT_ACCOUNTS.map((a) => ({ ...a }));

  // Generate Nasdaq-100 & USD/CNH series with realistic smile-curve dip & rebound
  let ndx = 20150;
  let ndxAth = 21980;
  const marketSeries: Array<{ date: string; ndx: number; ndxChg: number; fxChg: number }> = [];

  for (let i = 0; i < tradingDays.length; i++) {
    const progress = i / (tradingDays.length - 1);
    // Gentle dip in month 2 (smile curve!), then healthy recovery
    let drift = 0.0012;
    if (progress > 0.22 && progress < 0.45) drift = -0.0046;
    else if (progress >= 0.45 && progress < 0.72) drift = 0.0038;
    else if (progress >= 0.72 && progress < 0.84) drift = -0.0022;
    else if (progress >= 0.84) drift = 0.0032;

    const shock = (rand() - 0.5) * 0.024;
    const ndxChg = Math.max(-0.031, Math.min(0.032, drift + shock));
    const fxChg = (rand() - 0.49) * 0.0045;
    ndx = roundTo(ndx * (1 + ndxChg), 2);
    if (ndx > ndxAth) ndxAth = ndx;

    marketSeries.push({
      date: tradingDays[i],
      ndx,
      ndxChg,
      fxChg,
    });
  }

  // Three core holdings representing realistic multi-platform tracking
  const fundMeta = [
    {
      id: 'h-gf-270042',
      code: '270042',
      name: '广发纳指100ETF联接A',
      accountId: 'alipay',
      beta: 0.96,
      feeRate: 0.0012,
      limit: '限购100元',
      nav: 5.76,
    },
    {
      id: 'h-ha-040046',
      code: '040046',
      name: '华安纳斯达克100ETF联接A',
      accountId: 'tiantian',
      beta: 0.95,
      feeRate: 0.0012,
      limit: '限购500元',
      nav: 5.42,
    },
    {
      id: 'h-ef-161130',
      code: '161130',
      name: '易方达纳斯达克100(QDII-LOF)A',
      accountId: 'licaitong',
      beta: 0.95,
      feeRate: 0.0012,
      limit: '限购500元',
      nav: 3.12,
    },
  ];

  // Track live simulation state day by day so dailyHistory, holdings, and transactions are 100% mathematically consistent
  const stateMap = new Map<
    string,
    {
      shares: number;
      costBasis: number;
      realizedProfit: number;
      nav: number;
      prevNav: number;
      lastDcaDate: string | null;
    }
  >();

  fundMeta.forEach((f) => {
    stateMap.set(f.id, {
      shares: 0,
      costBasis: 0,
      realizedProfit: 0,
      nav: f.nav,
      prevNav: f.nav,
      lastDcaDate: null,
    });
  });

  const transactions: Transaction[] = [];
  const dailyHistory: DailyHistoryRecord[] = [];
  let netPrincipal = 0;
  let txCounter = 1;

  const recordBuy = (
    fund: (typeof fundMeta)[number],
    date: string,
    amount: number,
    type: Transaction['type'],
    note: string
  ) => {
    const st = stateMap.get(fund.id)!;
    const { fee, confirmedShares } = calculateBuyOrder(amount, st.nav, fund.feeRate);
    st.shares = roundTo(st.shares + confirmedShares, 4);
    st.costBasis = roundTo(st.costBasis + amount, 2);
    if (type === 'dca') st.lastDcaDate = date;
    netPrincipal = roundTo(netPrincipal + amount, 2);

    transactions.push({
      id: `tx-demo-${txCounter++}`,
      holdingId: fund.id,
      fundCode: fund.code,
      fundName: fund.name,
      accountId: fund.accountId,
      type,
      status: 'confirmed',
      date,
      confirmDate: date,
      amount,
      fee,
      feeRate: fund.feeRate,
      nav: roundTo(st.nav, 4),
      shares: confirmedShares,
      note,
    });
  };

  const recordSell = (
    fund: (typeof fundMeta)[number],
    date: string,
    ratio: number,
    note: string
  ) => {
    const st = stateMap.get(fund.id)!;
    if (st.shares <= 0) return;
    const sellShares = roundTo(st.shares * ratio, 4);
    const res = calculateSellOrder(st.shares, st.costBasis, sellShares, st.nav, 0.001);
    st.shares = res.remainingShares;
    st.costBasis = res.remainingCostBasis;
    st.realizedProfit = roundTo(st.realizedProfit + res.realizedProfit, 2);
    netPrincipal = Math.max(0, roundTo(netPrincipal - res.netProceeds, 2));

    transactions.push({
      id: `tx-demo-${txCounter++}`,
      holdingId: fund.id,
      fundCode: fund.code,
      fundName: fund.name,
      accountId: fund.accountId,
      type: 'sell',
      status: 'confirmed',
      date,
      confirmDate: date,
      amount: res.netProceeds,
      fee: res.fee,
      feeRate: 0.001,
      nav: roundTo(st.nav, 4),
      shares: -res.sellShares,
      realizedProfit: res.realizedProfit,
      note,
    });
  };

  for (let i = 0; i < marketSeries.length; i++) {
    const day = marketSeries[i];
    const prevTotalMv = fundMeta.reduce((acc, f) => {
      const st = stateMap.get(f.id)!;
      return acc + st.shares * st.nav;
    }, 0);

    // Update each fund NAV from NDX & FX
    const breakdowns: DailyFundBreakdown[] = [];
    let dailyProfit = 0;

    for (const f of fundMeta) {
      const st = stateMap.get(f.id)!;
      st.prevNav = st.nav;
      const estChg = calculateQdiiEstimatedChange(day.ndxChg, day.fxChg, f.beta);
      st.nav = roundTo(st.nav * (1 + estChg), 4);
      const profit = roundTo(st.shares * (st.nav - st.prevNav), 2);
      dailyProfit = roundTo(dailyProfit + profit, 2);

      if (st.shares > 0) {
        breakdowns.push({
          holdingId: f.id,
          fundCode: f.code,
          fundName: f.name,
          accountId: f.accountId,
          profit,
          changePct: estChg,
        });
      }
    }

    // Initial base positions on Day 0
    if (i === 0) {
      recordBuy(fundMeta[0], day.date, 4500, 'init', '导入底仓');
      recordBuy(fundMeta[1], day.date, 3000, 'init', '导入底仓');
      recordBuy(fundMeta[2], day.date, 2500, 'init', '导入底仓');
    }

    // Weekly DCA for 广发纳指100 (Alipay) every ~5 trading days
    if (i > 0 && i % 5 === 0 && i < marketSeries.length - 1) {
      recordBuy(fundMeta[0], day.date, 500, 'dca', '每周定投打卡');
    }
    // Biweekly DCA for 华安纳指100 (Tiantian)
    if (i > 0 && i % 8 === 3 && i < marketSeries.length - 1) {
      recordBuy(fundMeta[1], day.date, 800, 'dca', '双周定投打卡');
    }
    // Monthly DCA for 易方达纳指100 (Licaitong)
    if (i > 0 && i % 18 === 6 && i < marketSeries.length - 1) {
      recordBuy(fundMeta[2], day.date, 1200, 'dca', '月度定投打卡');
    }

    // Opportunistic dip buys during smile-curve pullback
    if (i === 28) recordBuy(fundMeta[0], day.date, 1500, 'buy', '回撤逢跌加仓');
    if (i === 35) recordBuy(fundMeta[1], day.date, 1200, 'buy', '回撤补仓摊薄成本');
    if (i === 38) recordBuy(fundMeta[2], day.date, 1000, 'buy', '回撤逢跌加仓');
    if (i === 69) recordBuy(fundMeta[0], day.date, 1000, 'buy', '回调加仓');

    // One partial profit-taking sell to showcase realized profit
    if (i === 58) recordSell(fundMeta[2], day.date, 0.25, '止盈减仓25%');

    const totalMarketValue = fundMeta.reduce((acc, f) => {
      const st = stateMap.get(f.id)!;
      return acc + st.shares * st.nav;
    }, 0);

    dailyHistory.push({
      date: day.date,
      ndxPrice: day.ndx,
      ndxChangePct: day.ndxChg,
      usdCnhChangePct: day.fxChg,
      totalPrincipal: netPrincipal,
      totalMarketValue: roundTo(totalMarketValue, 2),
      dailyProfit,
      dailyReturnPct: prevTotalMv > 0 ? dailyProfit / prevTotalMv : 0,
      status: 'updated',
      breakdowns,
    });
  }

  const lastDay = marketSeries[marketSeries.length - 1];

  // Add one in-transit (pending T+1) transaction so users can experience pending confirmation
  const pendingFund = fundMeta[0];
  const pendingSt = stateMap.get(pendingFund.id)!;
  transactions.push({
    id: `tx-demo-pending-1`,
    holdingId: pendingFund.id,
    fundCode: pendingFund.code,
    fundName: pendingFund.name,
    accountId: pendingFund.accountId,
    type: 'dca',
    status: 'pending',
    date: lastDay.date,
    amount: 500,
    fee: roundTo(500 * pendingFund.feeRate, 2),
    feeRate: pendingFund.feeRate,
    nav: roundTo(pendingSt.nav, 4),
    shares: 0,
    note: '昨日定投（待确认净值）',
  });

  const holdings: Holding[] = fundMeta.map((f) => {
    const st = stateMap.get(f.id)!;
    const avgCost = st.shares > 0 ? roundTo(st.costBasis / st.shares, 4) : 0;
    return {
      id: f.id,
      fundCode: f.code,
      fundName: f.name,
      accountId: f.accountId,
      shares: st.shares,
      costBasis: st.costBasis,
      avgCost,
      realizedProfit: st.realizedProfit,
      yesterdayNav: roundTo(st.nav, 4),
      latestNav: roundTo(st.nav, 4),
      navStatus: 'estimated',
      trackingBeta: f.beta,
      defaultFeeRate: f.feeRate,
      purchaseLimitText: f.limit,
      lastDcaDate: st.lastDcaDate,
      navUpdatedAt: `${lastDay.date} 20:30`,
    };
  });

  // Live intraday snapshot (showing real-time estimation mode on open!)
  const market: MarketSnapshot = {
    ndxPrice: roundTo(lastDay.ndx * 1.0124, 2),
    ndxAllTimeHigh: roundTo(Math.max(ndxAth, lastDay.ndx * 1.058), 2),
    ndxChangePct: 0.0124,
    ndxFuturesChangePct: 0.0035,
    usdCnhPrice: 7.2684,
    usdCnhChangePct: 0.0018,
    lastUpdated: '15:02:18',
    dataSource: 'mock',
  };

  // Three auto-invest plans (with 2 ready for today's check-in)
  const plans: AutoInvestPlan[] = [
    {
      id: 'plan-1',
      holdingId: 'h-gf-270042',
      fundCode: '270042',
      fundName: '广发纳指100ETF联接A',
      accountId: 'alipay',
      frequency: 'daily',
      amount: 100,
      feeRate: 0.0012,
      active: true,
      lastCheckInDate: null,
      totalCheckIns: 24,
    },
    {
      id: 'plan-2',
      holdingId: 'h-ha-040046',
      fundCode: '040046',
      fundName: '华安纳斯达克100ETF联接A',
      accountId: 'tiantian',
      frequency: 'weekly',
      dayOfWeek: new Date().getDay() === 0 || new Date().getDay() === 6 ? 1 : new Date().getDay(),
      amount: 500,
      feeRate: 0.0012,
      active: true,
      lastCheckInDate: null,
      totalCheckIns: 11,
    },
    {
      id: 'plan-3',
      holdingId: 'h-ef-161130',
      fundCode: '161130',
      fundName: '易方达纳斯达克100(QDII-LOF)A',
      accountId: 'licaitong',
      frequency: 'monthly',
      dayOfMonth: 15,
      amount: 1200,
      feeRate: 0.0012,
      active: true,
      lastCheckInDate: tradingDays[tradingDays.length - 6],
      totalCheckIns: 5,
    },
  ];

  // Reverse chronological sort for display
  transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id.localeCompare(a.id)));

  return {
    accounts,
    holdings,
    transactions,
    plans,
    market,
    dailyHistory,
  };
}
