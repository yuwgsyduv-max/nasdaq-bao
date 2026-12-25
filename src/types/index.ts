export type TabId = 'holdings' | 'market' | 'profit' | 'tools';

export type MarketType = 'a_share' | 'hk' | 'qdii_us' | 'qdii_global' | 'gold' | 'bond';
export type MarketTabFilter = 'all' | 'qdii_us' | 'a_share' | 'hk' | 'gold_bond';

export type ColorScheme = 'cn' | 'us';
export type ThemeMode = 'light' | 'dark';
export type NavStatus = 'estimated' | 'updated';
export type TxType = 'dca' | 'buy' | 'sell' | 'init' | 'adjust' | 'dividend_cash' | 'dividend_reinvest';
export type TxStatus = 'confirmed' | 'pending';
export type PlanFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly';

export type CoreIndexId =
  | 'ndx'
  | 'spx'
  | 'usdcnh'
  | 'sse'
  | 'csi300'
  | 'chinext'
  | 'star50'
  | 'hsi'
  | 'hstech'
  | 'au9999'
  | 'xau'
  | 'gold'
  | 'bond';

export interface Account {
  id: string;
  name: string;
  color: string;
}

export interface CoreIndexQuote {
  id: CoreIndexId;
  symbol: string;
  name: string;
  marketType: MarketType;
  price: number; // current
  prevClose: number; // 昨收价
  open?: number; // 今开 (f17 / f46)
  high?: number; // 最高 (f15 / f44)
  low?: number; // 最低 (f16 / f45)
  allTimeHigh: number;
  highDate?: string; // date of historical K-line high (YYYY-MM-DD)
  highSource?: string; // e.g. '腾讯K线(500日)' / '新浪K线(500日)'
  changePct: number; // decimal: strictly (price - prevClose) / prevClose
  quoteTime: string; // raw quote timestamp
  quoteDate: string; // YYYY-MM-DD
  statusLabel: string; // HH:mm when trading, 已收盘 · MM-DD when closed
  isTrading: boolean;
  source: 'eastmoney' | 'tencent' | 'sina' | 'unavailable';
  secid?: string;
  officialName?: string; // Eastmoney f58
  mappingMismatch?: boolean;
  unit?: string;
  tag?: string; // e.g. '指数' / '汇率' / '国内金' / '国际金'
  error?: string;
}

export interface MarketDebugLog {
  id: string;
  timestamp: string;
  source: string;
  url: string;
  status: number | string;
  rawPreview: string;
  parsedSummary: string;
  ok: boolean;
}

export interface FundPreset {
  code: string;
  name: string;
  shortName: string;
  company: string;
  marketType: MarketType;
  benchmarkId: CoreIndexId;
  category: 'A类' | 'C类' | 'ETF' | '精选' | '债基' | '黄金';
  defaultFeeRate: number;
  managementFee: number;
  custodyFee: number;
  salesServiceFee: number;
  trackingBeta: number;
  purchaseLimitText: string;
  purchaseLimitAmount: number | null;
  referenceNav: number;
  navDate: string;
  dailyChangePct: number;
}

export interface WatchlistFund {
  code: string;
  name: string;
  shortName: string;
  company?: string;
  marketType: MarketType;
  benchmarkId: CoreIndexId;
  unitNav: number; // official DWJZ only
  prevNav?: number;
  navDate: string; // official FSRQ only
  dailyChangePct: number; // (unitNav - prevNav) / prevNav
  purchaseLimitText?: string;
  defaultFeeRate?: number;
  trackingBeta?: number;
  addedAt: string;
  source?: 'lsjz' | 'search' | 'preset';
  navError?: string;
}

export interface Holding {
  id: string;
  fundCode: string;
  fundName: string;
  accountId: string;
  marketType: MarketType;
  benchmarkId?: CoreIndexId;
  shares: number;
  costBasis: number;
  avgCost: number;
  realizedProfit: number;
  yesterdayNav: number; // T-1 official DWJZ
  latestNav: number; // latest official DWJZ
  navDate: string; // official FSRQ
  navStatus: NavStatus;
  trackingBeta: number;
  positionRatio?: number;
  defaultFeeRate: number;
  purchaseLimitText: string;
  lastDcaDate: string | null;
  navUpdatedAt: string;
  navSource?: 'lsjz' | 'pingzhongdata' | 'manual' | 'init';
  navError?: string;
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
  date: string;
  orderTime?: string;
  targetNavDate?: string;
  expectedConfirmDate?: string;
  confirmDate?: string;
  amount: number;
  fee: number;
  feeRate: number;
  nav: number;
  shares: number;
  realizedProfit?: number;
  note?: string;
  source?: 'manual' | 'auto_dca' | 'ocr' | 'init';
  idempotencyKey?: string;
  autoConfirm?: boolean;
  settledBy?: 'auto' | 'manual';
  needsReview?: boolean;
  reviewReason?: string;
}

export interface AutoInvestPlan {
  id: string;
  holdingId: string;
  fundCode: string;
  fundName: string;
  accountId: string;
  marketType: MarketType;
  frequency: PlanFrequency;
  dayOfWeek?: number;
  dayOfMonth?: number;
  amount: number;
  feeRate: number;
  active: boolean;
  startDate?: string;
  lastExecutedDate?: string | null;
  totalExecutedCount?: number;
  lastCheckInDate: string | null;
  totalCheckIns: number;
}

export interface MarketSnapshot {
  ndxPrice: number;
  ndxAllTimeHigh: number;
  ndxChangePct: number;
  ndxFuturesChangePct: number;
  usdCnhPrice: number;
  usdCnhChangePct: number;
  indices: CoreIndexQuote[];
  lastUpdated: string;
  dataSource: 'eastmoney' | 'tencent+sina' | 'partial' | 'error' | 'manual' | 'empty' | 'api';
  errorMessage?: string;
  debugLogs?: MarketDebugLog[];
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
  date: string;
  ndxPrice: number;
  ndxChangePct: number;
  usdCnhChangePct: number;
  totalPrincipal: number;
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
  valuationMode?: 'official' | 'estimate';
  calendarDateMode?: 'fsrq' | 'update';
  defaultAccountId?: string;
  lastBackupAt?: string;
  ocrApiEndpoint?: string;
  ocrProvider?: 'openai' | 'gemini';
  ocrApiBaseUrl?: string;
  ocrApiKey?: string;
  ocrModel?: string;
  textLlmPreset?: 'zhipu' | 'siliconflow' | 'custom';
  textLlmBaseUrl?: string;
  textLlmApiKey?: string;
  textLlmModel?: string;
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
  hold_profit: number | null;
  daily_profit?: number | null;
  total_profit?: number | null;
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
  profitMissing?: boolean;
  dailyProfitHint?: number | null;
  totalProfitHint?: number | null;
  holdProfitRate?: number | string | null;
  assetType?: 'fund' | 'cash';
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
