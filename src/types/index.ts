export type TabId = 'holdings' | 'market' | 'profit' | 'tools';

export type ColorScheme = 'cn' | 'us'; // cn: 红涨绿跌, us: 绿涨红跌
export type ThemeMode = 'light' | 'dark';
export type NavStatus = 'estimated' | 'updated';
export type TxType = 'dca' | 'buy' | 'sell' | 'init' | 'adjust';
export type TxStatus = 'confirmed' | 'pending'; // pending = 在途资金 T+1/T+2
export type PlanFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly';

export interface Account {
  id: string;
  name: string;
  color: string;
}

export interface FundPreset {
  code: string;
  name: string;
  shortName: string;
  company: string;
  category: 'A类' | 'C类' | 'ETF' | '精选';
  defaultFeeRate: number; // e.g., 0.0012 = 0.12% (一折后)
  managementFee: number; // annual %
  custodyFee: number; // annual %
  salesServiceFee: number; // annual %
  trackingBeta: number; // tracking coefficient vs NDX+FX
  purchaseLimitText: string; // e.g., '限购100元' | '限购500元' | '不限购'
  purchaseLimitAmount: number | null;
  referenceNav: number;
}

export interface Holding {
  id: string;
  fundCode: string;
  fundName: string;
  accountId: string;
  shares: number; // confirmed shares
  costBasis: number; // remaining total cost for confirmed shares (weighted average method)
  avgCost: number; // costBasis / shares
  realizedProfit: number; // cumulative realized profit from sells
  yesterdayNav: number; // T-1 official NAV
  latestNav: number; // latest official NAV (equals today's NAV when status === 'updated')
  navStatus: NavStatus;
  trackingBeta: number; // fund tracking ratio vs NDX+FX (usually 0.94 - 1.00)
  defaultFeeRate: number; // e.g. 0.0012
  purchaseLimitText: string;
  lastDcaDate: string | null; // YYYY-MM-DD
  navUpdatedAt: string; // YYYY-MM-DD HH:mm
}

export interface Transaction {
  id: string;
  holdingId: string;
  fundCode: string;
  fundName: string;
  accountId: string;
  type: TxType;
  status: TxStatus;
  date: string; // YYYY-MM-DD (trade date)
  confirmDate?: string; // YYYY-MM-DD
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
  frequency: PlanFrequency;
  dayOfWeek?: number; // 1-5 (Mon-Fri) for weekly/biweekly
  dayOfMonth?: number; // 1-28 for monthly
  amount: number;
  feeRate: number;
  active: boolean;
  lastCheckInDate: string | null; // YYYY-MM-DD
  totalCheckIns: number;
}

export interface MarketSnapshot {
  ndxPrice: number;
  ndxAllTimeHigh: number;
  ndxChangePct: number; // decimal, e.g. 0.0124 = +1.24%
  ndxFuturesChangePct: number; // decimal
  usdCnhPrice: number;
  usdCnhChangePct: number; // decimal
  lastUpdated: string; // ISO string or display time
  dataSource: 'mock' | 'manual' | 'api';
}

export interface DailyFundBreakdown {
  holdingId: string;
  fundCode: string;
  fundName: string;
  accountId: string;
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
  latestMarketValue: number; // before today's estimate if navStatus === 'estimated'
  estimatedNav: number;
  estimatedChangePct: number;
  todayProfit: number;
  todayProfitPct: number;
  currentMarketValue: number; // includes today's estimated profit if estimated
  pendingAmount: number;
  pendingSharesEst: number;
  holdingProfit: number; // unrealized: currentMarketValue - costBasis
  holdingProfitPct: number;
  totalProfit: number; // unrealized + realized
  daysSinceLastDca: number | null;
}

export interface PortfolioSummary {
  totalAsset: number; // confirmed current market value + pending amount
  confirmedMarketValue: number;
  pendingAmount: number;
  totalCostBasis: number;
  totalPrincipal: number; // cumulative net cash invested
  todayProfit: number;
  todayProfitPct: number;
  holdingProfit: number;
  holdingProfitPct: number;
  realizedProfit: number;
  totalProfit: number;
  xirr: number | null;
  status: NavStatus;
}

export interface CashFlow {
  date: Date;
  amount: number; // negative for outflow (buy/dca), positive for inflow (sell/current value)
}

export interface OcrParsedItem {
  id: string;
  selected: boolean;
  fundName: string;
  fundCode: string;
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
  transactions: Transaction[];
  plans: AutoInvestPlan[];
  market: MarketSnapshot;
  dailyHistory: DailyHistoryRecord[];
  settings: AppSettings;
}
