import type {
  Account,
  AutoInvestPlan,
  CoreIndexQuote,
  DailyFundBreakdown,
  DailyHistoryRecord,
  FundPreset,
  Holding,
  MarketSnapshot,
  MarketType,
  Transaction,
  WatchlistFund,
} from '../types';
import {
  calculateBuyOrder,
  calculateQdiiEstimatedChange,
  calculateSellOrder,
  formatDateISO,
  roundTo,
} from './finance';
import { getExpectedConfirmDate } from './marketRules';

function getRecentTradingDays(count: number, endDate: Date = new Date()): string[] {
  const days: string[] = [];
  const cursor = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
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

const LATEST_TRADING_DATE = getRecentTradingDays(2)[1];
const PREV_TRADING_DATE = getRecentTradingDays(2)[0];

export const FUND_PRESETS: FundPreset[] = [
  // ---- 美股 / QDII ----
  {
    code: '270042',
    name: '广发纳指100ETF联接A',
    shortName: '广发纳指100A',
    company: '广发基金',
    marketType: 'qdii_us',
    benchmarkId: 'ndx',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.8,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 0.96,
    purchaseLimitText: '限购100元',
    purchaseLimitAmount: 100,
    referenceNav: 6.482,
    navDate: PREV_TRADING_DATE,
    dailyChangePct: 0.0137,
  },
  {
    code: '050025',
    name: '博时标普500ETF联接A',
    shortName: '博时标普500A',
    company: '博时基金',
    marketType: 'qdii_us',
    benchmarkId: 'spx',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.6,
    custodyFee: 0.25,
    salesServiceFee: 0,
    trackingBeta: 0.95,
    purchaseLimitText: '限购300元',
    purchaseLimitAmount: 300,
    referenceNav: 4.925,
    navDate: PREV_TRADING_DATE,
    dailyChangePct: 0.0092,
  },
  {
    code: '040046',
    name: '华安纳斯达克100ETF联接A',
    shortName: '华安纳指100A',
    company: '华安基金',
    marketType: 'qdii_us',
    benchmarkId: 'ndx',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.6,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 0.95,
    purchaseLimitText: '限购500元',
    purchaseLimitAmount: 500,
    referenceNav: 6.125,
    navDate: PREV_TRADING_DATE,
    dailyChangePct: 0.0135,
  },
  {
    code: '161130',
    name: '易方达纳斯达克100(QDII-LOF)A',
    shortName: '易方达纳指100A',
    company: '易方达基金',
    marketType: 'qdii_us',
    benchmarkId: 'ndx',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.8,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 0.95,
    purchaseLimitText: '限购500元',
    purchaseLimitAmount: 500,
    referenceNav: 3.462,
    navDate: PREV_TRADING_DATE,
    dailyChangePct: 0.0134,
  },
  {
    code: '513100',
    name: '国泰纳斯达克100ETF(场内)',
    shortName: '纳指ETF',
    company: '国泰基金',
    marketType: 'qdii_us',
    benchmarkId: 'ndx',
    category: 'ETF',
    defaultFeeRate: 0.0001,
    managementFee: 0.6,
    custodyFee: 0.2,
    salesServiceFee: 0,
    trackingBeta: 1.0,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 1.642,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0142,
  },
  {
    code: '513500',
    name: '博时标普500ETF(场内)',
    shortName: '标普500ETF',
    company: '博时基金',
    marketType: 'qdii_us',
    benchmarkId: 'spx',
    category: 'ETF',
    defaultFeeRate: 0.0001,
    managementFee: 0.6,
    custodyFee: 0.25,
    salesServiceFee: 0,
    trackingBeta: 1.0,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 2.084,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0098,
  },

  // ---- A股 ----
  {
    code: '110020',
    name: '易方达沪深300ETF联接A',
    shortName: '易方达沪深300A',
    company: '易方达基金',
    marketType: 'a_share',
    benchmarkId: 'csi300',
    category: 'A类',
    defaultFeeRate: 0.001,
    managementFee: 0.15,
    custodyFee: 0.05,
    salesServiceFee: 0,
    trackingBeta: 0.95,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 1.946,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0068,
  },
  {
    code: '110026',
    name: '易方达创业板ETF联接A',
    shortName: '易方达创业板A',
    company: '易方达基金',
    marketType: 'a_share',
    benchmarkId: 'chinext',
    category: 'A类',
    defaultFeeRate: 0.001,
    managementFee: 0.15,
    custodyFee: 0.05,
    salesServiceFee: 0,
    trackingBeta: 0.95,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 2.138,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0112,
  },
  {
    code: '000311',
    name: '景顺长城沪深300指数增强A',
    shortName: '景顺沪深300增强',
    company: '景顺长城',
    marketType: 'a_share',
    benchmarkId: 'csi300',
    category: '精选',
    defaultFeeRate: 0.0012,
    managementFee: 1.0,
    custodyFee: 0.15,
    salesServiceFee: 0,
    trackingBeta: 1.03,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 2.382,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0079,
  },
  {
    code: '007467',
    name: '华泰柏瑞中证红利低波ETF联接C',
    shortName: '红利低波C',
    company: '华泰柏瑞',
    marketType: 'a_share',
    benchmarkId: 'sse',
    category: 'C类',
    defaultFeeRate: 0,
    managementFee: 0.5,
    custodyFee: 0.1,
    salesServiceFee: 0.25,
    trackingBeta: 0.9,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 1.482,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0036,
  },

  // ---- 港股 ----
  {
    code: '013402',
    name: '华夏恒生科技ETF联接A',
    shortName: '华夏恒生科技A',
    company: '华夏基金',
    marketType: 'hk',
    benchmarkId: 'hstech',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.5,
    custodyFee: 0.15,
    salesServiceFee: 0,
    trackingBeta: 0.95,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 0.742,
    navDate: PREV_TRADING_DATE,
    dailyChangePct: -0.0086,
  },
  {
    code: '000071',
    name: '华夏恒生ETF联接A',
    shortName: '华夏恒生A',
    company: '华夏基金',
    marketType: 'hk',
    benchmarkId: 'hsi',
    category: 'A类',
    defaultFeeRate: 0.0012,
    managementFee: 0.5,
    custodyFee: 0.15,
    salesServiceFee: 0,
    trackingBeta: 0.94,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 1.326,
    navDate: PREV_TRADING_DATE,
    dailyChangePct: -0.0042,
  },
  {
    code: '513180',
    name: '华夏恒生科技ETF(场内)',
    shortName: '恒生科技ETF',
    company: '华夏基金',
    marketType: 'hk',
    benchmarkId: 'hstech',
    category: 'ETF',
    defaultFeeRate: 0.0001,
    managementFee: 0.5,
    custodyFee: 0.15,
    salesServiceFee: 0,
    trackingBeta: 1.0,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 0.625,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: -0.0091,
  },

  // ---- 黄金 ----
  {
    code: '002610',
    name: '博时黄金ETF联接A',
    shortName: '博时黄金A',
    company: '博时基金',
    marketType: 'gold',
    benchmarkId: 'gold',
    category: '黄金',
    defaultFeeRate: 0,
    managementFee: 0.5,
    custodyFee: 0.1,
    salesServiceFee: 0,
    trackingBeta: 0.96,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 2.184,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0054,
  },
  {
    code: '000216',
    name: '华安黄金易ETF联接A',
    shortName: '华安黄金A',
    company: '华安基金',
    marketType: 'gold',
    benchmarkId: 'gold',
    category: '黄金',
    defaultFeeRate: 0.0006,
    managementFee: 0.5,
    custodyFee: 0.1,
    salesServiceFee: 0,
    trackingBeta: 0.96,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 2.345,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0055,
  },
  {
    code: '518880',
    name: '华安黄金ETF(场内)',
    shortName: '黄金ETF',
    company: '华安基金',
    marketType: 'gold',
    benchmarkId: 'gold',
    category: 'ETF',
    defaultFeeRate: 0.0001,
    managementFee: 0.5,
    custodyFee: 0.1,
    salesServiceFee: 0,
    trackingBeta: 1.0,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 5.912,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0058,
  },

  // ---- 债券 ----
  {
    code: '270048',
    name: '广发纯债债券A',
    shortName: '广发纯债A',
    company: '广发基金',
    marketType: 'bond',
    benchmarkId: 'bond',
    category: '债基',
    defaultFeeRate: 0,
    managementFee: 0.3,
    custodyFee: 0.1,
    salesServiceFee: 0,
    trackingBeta: 1.0,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 1.2468,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0008,
  },
  {
    code: '006075',
    name: '博时富瑞纯债债券A',
    shortName: '博时富瑞纯债A',
    company: '博时基金',
    marketType: 'bond',
    benchmarkId: 'bond',
    category: '债基',
    defaultFeeRate: 0,
    managementFee: 0.3,
    custodyFee: 0.1,
    salesServiceFee: 0,
    trackingBeta: 1.0,
    purchaseLimitText: '不限购',
    purchaseLimitAmount: null,
    referenceNav: 1.1324,
    navDate: LATEST_TRADING_DATE,
    dailyChangePct: 0.0006,
  },
];

export const DEFAULT_ACCOUNTS: Account[] = [
  { id: 'alipay', name: '支付宝', color: '#1677FF' },
  { id: 'tiantian', name: '天天基金', color: '#FF6B00' },
  { id: 'licaitong', name: '理财通', color: '#07C160' },
];

export const DEFAULT_CORE_INDICES: CoreIndexQuote[] = [
  { id: 'ndx', symbol: 'NDX', name: '纳指100', marketType: 'qdii_us', price: 21456.8, allTimeHigh: 22140.0, changePct: 0.0124 },
  { id: 'spx', symbol: 'SPX', name: '标普500', marketType: 'qdii_us', price: 5982.4, allTimeHigh: 6120.0, changePct: 0.0076 },
  { id: 'usdcnh', symbol: 'USD/CNH', name: '离岸人民币', marketType: 'qdii_us', price: 7.2684, allTimeHigh: 7.365, changePct: 0.0018 },
  { id: 'csi300', symbol: '000300', name: '沪深300', marketType: 'a_share', price: 3964.25, allTimeHigh: 4450.0, changePct: 0.0072 },
  { id: 'chinext', symbol: '399006', name: '创业板指', marketType: 'a_share', price: 2248.6, allTimeHigh: 2680.0, changePct: 0.0118 },
  { id: 'sse', symbol: '000001', name: '上证指数', marketType: 'a_share', price: 3368.12, allTimeHigh: 3674.4, changePct: 0.0041 },
  { id: 'hstech', symbol: 'HSTECH', name: '恒生科技', marketType: 'hk', price: 4612.3, allTimeHigh: 5450.0, changePct: -0.0085 },
  { id: 'hsi', symbol: 'HSI', name: '恒生指数', marketType: 'hk', price: 19986.4, allTimeHigh: 23241.0, changePct: -0.0046 },
  { id: 'gold', symbol: 'AU9999', name: '上海金', marketType: 'gold', price: 618.45, allTimeHigh: 636.0, changePct: 0.0056, unit: '元/克' },
  { id: 'bond', symbol: 'CBA', name: '中债国债', marketType: 'bond', price: 121.385, allTimeHigh: 121.6, changePct: 0.0008 },
];

export const DEFAULT_WATCHLIST: WatchlistFund[] = [
  '270042',
  '050025',
  '110020',
  '110026',
  '013402',
  '002610',
  '270048',
  '513100',
]
  .map((code) => FUND_PRESETS.find((f) => f.code === code)!)
  .filter(Boolean)
  .map((f) => ({
    code: f.code,
    name: f.name,
    shortName: f.shortName,
    company: f.company,
    marketType: f.marketType,
    benchmarkId: f.benchmarkId,
    unitNav: f.referenceNav,
    navDate: f.navDate,
    dailyChangePct: f.dailyChangePct,
    purchaseLimitText: f.purchaseLimitText,
    defaultFeeRate: f.defaultFeeRate,
    trackingBeta: f.trackingBeta,
    addedAt: LATEST_TRADING_DATE,
  }));

function createSeededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface DemoDataset {
  accounts: Account[];
  holdings: Holding[];
  watchlist: WatchlistFund[];
  transactions: Transaction[];
  plans: AutoInvestPlan[];
  market: MarketSnapshot;
  dailyHistory: DailyHistoryRecord[];
}

export function createDemoDataset(): DemoDataset {
  const rand = createSeededRandom(20261222);
  const tradingDays = getRecentTradingDays(88);
  const accounts = DEFAULT_ACCOUNTS.map((a) => ({ ...a }));

  // Generate multi-asset benchmark return series
  let ndx = 20150;
  let ndxAth = 22140;
  const series = tradingDays.map((date, i) => {
    const progress = i / (tradingDays.length - 1);
    let ndxDrift = 0.0012;
    if (progress > 0.22 && progress < 0.45) ndxDrift = -0.0042;
    else if (progress >= 0.45 && progress < 0.72) ndxDrift = 0.0036;
    else if (progress >= 0.72 && progress < 0.84) ndxDrift = -0.0018;
    else if (progress >= 0.84) ndxDrift = 0.0029;

    const ndxChg = Math.max(-0.028, Math.min(0.03, ndxDrift + (rand() - 0.5) * 0.022));
    const fxChg = (rand() - 0.49) * 0.004;
    const csiChg = Math.max(-0.022, Math.min(0.024, 0.0005 + (rand() - 0.49) * 0.017));
    const hstechChg = Math.max(-0.032, Math.min(0.034, 0.0002 + (rand() - 0.5) * 0.026));
    const goldChg = Math.max(-0.015, Math.min(0.016, 0.0009 + (rand() - 0.49) * 0.012));
    const bondChg = Math.max(-0.0018, Math.min(0.0022, 0.00028 + (rand() - 0.48) * 0.0012));

    ndx = roundTo(ndx * (1 + ndxChg), 2);
    if (ndx > ndxAth) ndxAth = ndx;

    return { date, ndx, ndxChg, fxChg, csiChg, hstechChg, goldChg, bondChg };
  });

  // 5 multi-asset core holdings across Alipay, Tiantian, and Licaitong
  const fundMeta: Array<{
    id: string;
    code: string;
    name: string;
    accountId: string;
    marketType: MarketType;
    benchmarkId: CoreIndexQuote['id'];
    beta: number;
    feeRate: number;
    limit: string;
    nav: number;
  }> = [
    {
      id: 'h-gf-270042',
      code: '270042',
      name: '广发纳指100ETF联接A',
      accountId: 'alipay',
      marketType: 'qdii_us',
      benchmarkId: 'ndx',
      beta: 0.96,
      feeRate: 0.0012,
      limit: '限购100元',
      nav: 5.76,
    },
    {
      id: 'h-ef-110020',
      code: '110020',
      name: '易方达沪深300ETF联接A',
      accountId: 'tiantian',
      marketType: 'a_share',
      benchmarkId: 'csi300',
      beta: 0.95,
      feeRate: 0.001,
      limit: '不限购',
      nav: 1.84,
    },
    {
      id: 'h-hx-013402',
      code: '013402',
      name: '华夏恒生科技ETF联接A',
      accountId: 'licaitong',
      marketType: 'hk',
      benchmarkId: 'hstech',
      beta: 0.95,
      feeRate: 0.0012,
      limit: '不限购',
      nav: 0.72,
    },
    {
      id: 'h-bs-002610',
      code: '002610',
      name: '博时黄金ETF联接A',
      accountId: 'alipay',
      marketType: 'gold',
      benchmarkId: 'gold',
      beta: 0.96,
      feeRate: 0,
      limit: '不限购',
      nav: 1.98,
    },
    {
      id: 'h-gf-270048',
      code: '270048',
      name: '广发纯债债券A',
      accountId: 'tiantian',
      marketType: 'bond',
      benchmarkId: 'bond',
      beta: 1.0,
      feeRate: 0,
      limit: '不限购',
      nav: 1.218,
    },
  ];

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
      marketType: fund.marketType,
      type,
      status: 'confirmed',
      date,
      confirmDate: getExpectedConfirmDate(date, fund.marketType),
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
      marketType: fund.marketType,
      type: 'sell',
      status: 'confirmed',
      date,
      confirmDate: getExpectedConfirmDate(date, fund.marketType),
      amount: res.netProceeds,
      fee: res.fee,
      feeRate: 0.001,
      nav: roundTo(st.nav, 4),
      shares: -res.sellShares,
      realizedProfit: res.realizedProfit,
      note,
    });
  };

  for (let i = 0; i < series.length; i++) {
    const day = series[i];
    const prevTotalMv = fundMeta.reduce((acc, f) => {
      const st = stateMap.get(f.id)!;
      return acc + st.shares * st.nav;
    }, 0);

    const breakdowns: DailyFundBreakdown[] = [];
    let dailyProfit = 0;

    for (const f of fundMeta) {
      const st = stateMap.get(f.id)!;
      st.prevNav = st.nav;
      let estChg = 0;
      if (f.marketType === 'qdii_us') estChg = calculateQdiiEstimatedChange(day.ndxChg, day.fxChg, f.beta);
      else if (f.marketType === 'hk') estChg = calculateQdiiEstimatedChange(day.hstechChg, day.fxChg * 0.45, f.beta);
      else if (f.marketType === 'a_share') estChg = day.csiChg * f.beta;
      else if (f.marketType === 'gold') estChg = day.goldChg * f.beta;
      else estChg = day.bondChg * f.beta;

      st.nav = roundTo(st.nav * (1 + estChg), 4);
      const profit = roundTo(st.shares * (st.nav - st.prevNav), 2);
      dailyProfit = roundTo(dailyProfit + profit, 2);

      if (st.shares > 0) {
        breakdowns.push({
          holdingId: f.id,
          fundCode: f.code,
          fundName: f.name,
          accountId: f.accountId,
          marketType: f.marketType,
          profit,
          changePct: estChg,
        });
      }
    }

    if (i === 0) {
      recordBuy(fundMeta[0], day.date, 6000, 'init', '导入纳指底仓');
      recordBuy(fundMeta[1], day.date, 5000, 'init', '导入A股宽基底仓');
      recordBuy(fundMeta[2], day.date, 3000, 'init', '导入恒生科技底仓');
      recordBuy(fundMeta[3], day.date, 2500, 'init', '配置黄金对冲底仓');
      recordBuy(fundMeta[4], day.date, 4500, 'init', '配置纯债压舱底仓');
    }

    // Periodic DCAs
    if (i > 0 && i % 5 === 0 && i < series.length - 1) recordBuy(fundMeta[0], day.date, 500, 'dca', '每周纳指定投');
    if (i > 0 && i % 10 === 2 && i < series.length - 1) recordBuy(fundMeta[1], day.date, 600, 'dca', '双周沪深300定投');
    if (i > 0 && i % 12 === 4 && i < series.length - 1) recordBuy(fundMeta[2], day.date, 400, 'dca', '恒生科技定投');
    if (i > 0 && i % 20 === 8 && i < series.length - 1) recordBuy(fundMeta[3], day.date, 500, 'dca', '月度黄金定投');
    if (i > 0 && i % 22 === 10 && i < series.length - 1) recordBuy(fundMeta[4], day.date, 800, 'dca', '月度纯债配置');

    // Dip buys & partial profit take
    if (i === 28) recordBuy(fundMeta[0], day.date, 1500, 'buy', '美股回撤逢跌加仓');
    if (i === 40) recordBuy(fundMeta[2], day.date, 1000, 'buy', '港股低位补仓');
    if (i === 62) recordSell(fundMeta[0], day.date, 0.2, '止盈再平衡20%');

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

  const lastDay = series[series.length - 1];
  const prevDay = series[series.length - 2] || lastDay;

  // One in-transit T+1 QDII pending order
  const pendingFund = fundMeta[0];
  const pendingSt = stateMap.get(pendingFund.id)!;
  transactions.push({
    id: 'tx-demo-pending-1',
    holdingId: pendingFund.id,
    fundCode: pendingFund.code,
    fundName: pendingFund.name,
    accountId: pendingFund.accountId,
    marketType: pendingFund.marketType,
    type: 'dca',
    status: 'pending',
    date: lastDay.date,
    confirmDate: getExpectedConfirmDate(lastDay.date, pendingFund.marketType),
    amount: 500,
    fee: roundTo(500 * pendingFund.feeRate, 2),
    feeRate: pendingFund.feeRate,
    nav: roundTo(pendingSt.nav, 4),
    shares: 0,
    note: '昨日定投（QDII T+1待确认）',
  });

  const holdings: Holding[] = fundMeta.map((f) => {
    const st = stateMap.get(f.id)!;
    const isLag = f.marketType === 'qdii_us' || f.marketType === 'hk';
    const navDate = isLag ? prevDay.date : lastDay.date;
    return {
      id: f.id,
      fundCode: f.code,
      fundName: f.name,
      accountId: f.accountId,
      marketType: f.marketType,
      benchmarkId: f.benchmarkId,
      shares: st.shares,
      costBasis: st.costBasis,
      avgCost: st.shares > 0 ? roundTo(st.costBasis / st.shares, 4) : 0,
      realizedProfit: st.realizedProfit,
      yesterdayNav: roundTo(st.nav, 4),
      latestNav: roundTo(st.nav, 4),
      navDate,
      navStatus: 'estimated',
      trackingBeta: f.beta,
      defaultFeeRate: f.feeRate,
      purchaseLimitText: f.limit,
      lastDcaDate: st.lastDcaDate,
      navUpdatedAt: `${navDate} ${isLag ? 'T+1' : 'T日'}`,
    };
  });

  const indices: CoreIndexQuote[] = DEFAULT_CORE_INDICES.map((idx) =>
    idx.id === 'ndx'
      ? { ...idx, price: roundTo(lastDay.ndx * 1.0124, 2), allTimeHigh: roundTo(Math.max(ndxAth, lastDay.ndx * 1.058), 2) }
      : { ...idx }
  );

  const ndxQuote = indices.find((i) => i.id === 'ndx')!;
  const fxQuote = indices.find((i) => i.id === 'usdcnh')!;

  const market: MarketSnapshot = {
    ndxPrice: ndxQuote.price,
    ndxAllTimeHigh: ndxQuote.allTimeHigh,
    ndxChangePct: ndxQuote.changePct,
    ndxFuturesChangePct: 0.0035,
    usdCnhPrice: fxQuote.price,
    usdCnhChangePct: fxQuote.changePct,
    indices,
    lastUpdated: '15:02:18',
    dataSource: 'mock',
  };

  const plans: AutoInvestPlan[] = [
    {
      id: 'plan-1',
      holdingId: 'h-gf-270042',
      fundCode: '270042',
      fundName: '广发纳指100ETF联接A',
      accountId: 'alipay',
      marketType: 'qdii_us',
      frequency: 'daily',
      amount: 100,
      feeRate: 0.0012,
      active: true,
      lastCheckInDate: null,
      totalCheckIns: 24,
    },
    {
      id: 'plan-2',
      holdingId: 'h-ef-110020',
      fundCode: '110020',
      fundName: '易方达沪深300ETF联接A',
      accountId: 'tiantian',
      marketType: 'a_share',
      frequency: 'weekly',
      dayOfWeek: new Date().getDay() === 0 || new Date().getDay() === 6 ? 1 : new Date().getDay(),
      amount: 500,
      feeRate: 0.001,
      active: true,
      lastCheckInDate: null,
      totalCheckIns: 12,
    },
    {
      id: 'plan-3',
      holdingId: 'h-bs-002610',
      fundCode: '002610',
      fundName: '博时黄金ETF联接A',
      accountId: 'alipay',
      marketType: 'gold',
      frequency: 'monthly',
      dayOfMonth: 15,
      amount: 500,
      feeRate: 0,
      active: true,
      lastCheckInDate: prevDay.date,
      totalCheckIns: 4,
    },
  ];

  transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id.localeCompare(a.id)));

  return {
    accounts,
    holdings,
    watchlist: DEFAULT_WATCHLIST.map((w) => ({ ...w })),
    transactions,
    plans,
    market,
    dailyHistory,
  };
}
