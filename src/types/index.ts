export type TabId = 'holdings' | 'market' | 'profit' | 'tools';

export type MarketType = 'a_share' | 'hk' | 'qdii_us' | 'gold' | 'bond';
export type MarketTabFilter = 'all' | 'qdii_us' | 'a_share' | 'hk' | 'gold_bond';

export type ColorScheme = 'cn' | 'us'; // cn: 红涨绿跌, us: 绿涨红跌
export type ThemeMode = 'light' | 'dark';
export type NavStatus = 'estimated' | 'updated';
export type TxType = 'dca' | 'buy' | 'sell' | 'init' | 'adjust';
export type TxStatus = 'confirmed' | 'pending'; // pending = 在途资金
export type PlanFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly';

export interface Account {
  id: string;
  name: string;
  color: string;
}

export interface CoreIndexQuote {
  id: 'ndx' | 'spx' | 'usdcnh' | 'csi300' | 'chinext' | 'sse' | 'hstech' | 'hsi' | 'gold' | 'bond';
  symbol: string;
  name: string;
  marketType: MarketType;
  price: number;
  allTimeHigh: number;
  changePct: number; // decimal, e.g. 0.0124 = +1.24%
  unit?: string;
}

export interface FundPreset {
  code: string;
  name: string;
  shortName: string;
  company: string;
  marketType: MarketType;
  benchmarkId: CoreIndexQuote['id'];
  category: 'A类' | 'C类' | 'ETF' | '精选' | '债基' | '黄金';
  defaultFeeRate: number; // e.g., 0.0012 = 0.12% (一折后)
  managementFee: number; // annual %
  custodyFee: number; // annual %
  salesServiceFee: number; // annual %
  trackingBeta: number; // tracking coefficient vs benchmark
  purchaseLimitText: string; // e.g., '限购100元' | '不限购'
  purchaseLimitAmount: number | null;
  referenceNav: number;
  navDate: string; // YYYY-MM-DD
  dailyChangePct: number; // decimal
}

export interface WatchlistFund {
  code: string;
  name: string;
  shortName: string;
  company?: string;
  marketType: MarketType;
  benchmarkId: CoreIndexQuote['id'];
  unitNav: number;
  navDate: string; // YYYY-MM-DD
  dailyChangePct: number; // decimal
  purchaseLimitText?: string;
  defaultFeeRate?: number;
  trackingBeta?: number;
  addedAt: string;
}

export interface Holding {
  id: string;
  fundCode: string;
  fundName: string;
  accountId: string;
  marketType: MarketType;
  benchmarkId?: CoreIndexQuote['id'];
  shares: number; // confirmed shares
  costBasis: number; // remaining total cost for confirmed shares (weighted average method)
  avgCost: number; // costBasis / shares
  realizedProfit: number; // cumulative realized profit from sells
  yesterdayNav: number; // T-1 official NAV
  latestNav: number; // latest official NAV
  navDate: string; // YYYY-MM-DD official NAV date
  navStatus: NavStatus;
  trackingBeta: number; // fund tracking ratio vs benchmark
  defaultFeeRate: number; // e.g. 0.0012
  purchaseLimitText: string;
  lastDcaDate: string | null; // YYYY-MM-DD
  navUpdatedAt: string; // display timestamp
}

export interface Transaction {
  id: string;
  holdingId: string;
  fundCode: string;
  fundName: string;
  accountId: string;
  marketType: MarketType;
  type: TxType;
  status: TxStatus;
  date: string; // YYYY-MM-DD (trade date)
  confirmDate?: string; // YYYY-MM-DD (expected or actual confirmation date)
  amount: number; // trade cash amount (gross for buy/dca, net proceeds for sell)
  fee: number;
  feeRate: number;
  nav: number; // confirmation NAV (or estimated trade-day NAV when pending)
  shares: number; // positive for buy/dca, negative for sell
  realizedProfit?: number; // only for sell
  note?: string;
}

export interface AutoInvestPlan {
  id: string;
  holdingId: string;
  fundCode: string;
  fundName: string;
  accountId: string;
  marketType: MarketType;
  frequency: PlanFrequency;
  dayOfWeek?: number; // 1-5 (Mon-Fri)
  dayOfMonth?: number; // 1-28
  amount: number;
  feeRate: number;
  active: boolean;
  lastCheckInDate: string | null; // YYYY-MM-DD
  totalCheckIns: number;
}

export interface MarketSnapshot {
  ndxPrice: number;
  ndxAllTimeHigh: number;
  ndxChangePct: number; // decimal
  ndxFuturesChangePct: number; // decimal
  usdCnhPrice: number;
  usdCnhChangePct: number; // decimal
  indices: CoreIndexQuote[];
  lastUpdated: string;
  dataSource: 'mock' | 'manual' | 'api';
}

export interface DailyFundBreakdown {
  holdingId: string;
  fundCode: string;
  fundName: string;
  accountId: string;
  marketType: MarketType;
  profit: number;
  changePct: number;
}

export interface DailyHistoryRecord {
  date: string; // YYYY-MM-DD
  ndxPrice: number;
  ndxChangePct: number;
  usdCnhChangePct: number;
  totalPrincipal: number; // cumulative net invested capital
  totalMarketValue: number;
  dailyProfit: number;
  dailyReturnPct: number;
  status: NavStatus;
  breakdowns: DailyFundBreakdown[];
}

export interface AppSettings {
  theme: ThemeMode;
  colorScheme: ColorScheme;
  hideAmount: boolean;
  ocrApiEndpoint?: string;
}

export interface HoldingMetrics {
  yesterdayMarketValue: number;
  latestMarketValue: number;
  estimatedNav: number;
  estimatedChangePct: number;
  todayProfit: number;
  todayProfitPct: number;
  currentMarketValue: number;
  pendingAmount: number;
  pendingSharesEst: number;
  holdingProfit: number;
  holdingProfitPct: number;
  totalProfit: number;
  daysSinceLastDca: number | null;
}

export interface AssetAllocationItem {
  marketType: MarketType;
  label: string;
  color: string;
  value: number;
  pct: number;
  count: number;
}

export interface PortfolioSummary {
  totalAsset: number;
  confirmedMarketValue: number;
  pendingAmount: number;
  totalCostBasis: number;
  totalPrincipal: number;
  todayProfit: number;
  todayProfitPct: number;
  holdingProfit: number;
  holdingProfitPct: number;
  realizedProfit: number;
  totalProfit: number;
  xirr: number | null;
  status: NavStatus;
  allocation: AssetAllocationItem[];
}

export interface CashFlow {
  date: Date;
  amount: number;
}

export interface OcrRawFundItem {
  fund_code: string;
  fund_name: string;
  hold_amount: number;
  hold_profit: number;
}

export interface OcrParsedItem {
  id: string;
  selected: boolean;
  fundName: string;
  fundCode: string;
  marketType: MarketType;
  accountName: string;
  marketValue: number;
  holdingProfit: number;
  confidence: number;
}

export interface ExportPayload {
  version: number;
  exportedAt: string;
  accounts: Account[];
  holdings: Holding[];
  watchlist?: WatchlistFund[];
  transactions: Transaction[];
  plans: AutoInvestPlan[];
  market: MarketSnapshot;
  dailyHistory: DailyHistoryRecord[];
  settings: AppSettings;
}
