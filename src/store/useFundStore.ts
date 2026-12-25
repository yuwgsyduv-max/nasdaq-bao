import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type {
  Account,
  AppSettings,
  AutoInvestPlan,
  CoreIndexQuote,
  DailyHistoryRecord,
  ExportPayload,
  Holding,
  MarketDebugLog,
  MarketSnapshot,
  MarketType,
  OcrParsedItem,
  PlanFrequency,
  TabId,
  Transaction,
  TxStatus,
  TxType,
  WatchlistFund,
} from '../types';
import {
  buildDailyProfitCalendar,
  calculateBuyOrder,
  calculateHoldingEstimatedChange,
  calculateSellOrder,
  formatDateISO,
  roundTo,
} from '../utils/finance';
import {
  DEFAULT_ACCOUNTS,
  FUND_PRESETS,
} from '../utils/fundCatalog';
import {
  fetchFundNavHistory,
  fetchLatestMarketSnapshot,
  fetchOfficialFundNav,
  fetchOfficialNavsQueued,
  getLatestWeekdayISO,
  searchFundsEastmoney,
  type FundSearchResult,
} from '../services/marketApi';
import { formatShortTime } from '../utils/format';
import { computeOrderSchedule, getExpectedConfirmDate, inferBenchmarkId, inferMarketType, MARKET_META } from '../utils/marketRules';
import { buildAutoDcaIdempotencyKey, getDueAutoDcaDates } from '../utils/autoDca';
import { settlePendingBuyOrdersPure, type NavPointLite } from '../utils/pendingSettlement';

interface ToastState {
  message: string;
  type: 'success' | 'info' | 'error';
  id: number;
}

interface FundStoreState {
  accounts: Account[];
  holdings: Holding[];
  watchlist: WatchlistFund[];
  transactions: Transaction[];
  plans: AutoInvestPlan[];
  market: MarketSnapshot;
  dailyHistory: DailyHistoryRecord[];
  settings: AppSettings;

  // Ephemeral UI state
  activeTab: TabId;
  activeAccountId: string;
  isRefreshing: boolean;
  isNavRefreshing: boolean;
  marketError: string | null;
  navError: string | null;
  failedNavCodes: string[];
  navSyncTimestamps: Record<string, number>;
  navHistoryByCode: Record<string, NavPointLite[]>;
  debugLogs: MarketDebugLog[];
  toast: ToastState | null;

  // Navigation & UI
  setActiveTab: (tab: TabId) => void;
  setActiveAccountId: (accountId: string) => void;
  showToast: (message: string, type?: ToastState['type']) => void;
  clearToast: () => void;

  // Settings
  toggleHideAmount: () => void;
  toggleTheme: () => void;
  toggleColorScheme: () => void;
  updateSettings: (patch: Partial<AppSettings>) => void;

  // Accounts
  addAccount: (name: string) => Account;
  deleteAccount: (id: string) => void;

  // Watchlist
  addToWatchlist: (item: FundSearchResult) => void;
  removeFromWatchlist: (code: string) => void;
  refreshWatchlistItem: (code: string) => Promise<void>;

  // Market & Refresh
  refreshValuation: (options?: { silent?: boolean }) => Promise<void>;
  refreshOfficialNavs: (options?: { onlyCodes?: string[]; force?: boolean }) => Promise<void>;
  settlePendingBuyOrders: (options?: { silent?: boolean }) => number;
  updateMarketManual: (
    patch: Partial<Pick<MarketSnapshot, 'ndxChangePct' | 'ndxFuturesChangePct' | 'usdCnhChangePct' | 'ndxPrice' | 'usdCnhPrice'>>
  ) => void;
  updateIndexManual: (id: CoreIndexQuote['id'], changePct: number) => void;
  settleOfficialNav: (params: { holdingId: string; todayNav: number; date?: string }) => void;
  settleAllOfficialByMarket: (date?: string) => void;

  // Holdings & Transactions
  addHoldingOrBuy: (params: {
    fundCode: string;
    fundName: string;
    accountId: string;
    marketType?: MarketType;
    benchmarkId?: CoreIndexQuote['id'];
    amount: number;
    nav: number;
    navDate?: string;
    feeRate: number;
    date: string;
    orderTime?: string;
    targetNavDate?: string;
    expectedConfirmDate?: string;
    type: TxType;
    status: TxStatus;
    autoConfirm?: boolean;
    trackingBeta?: number;
    positionRatio?: number;
    purchaseLimitText?: string;
    note?: string;
    source?: Transaction['source'];
    idempotencyKey?: string;
  }) => string;
  sellHolding: (params: {
    holdingId: string;
    shares: number;
    nav: number;
    feeRate: number;
    date: string;
    note?: string;
  }) => void;
  modifyHolding: (params: {
    holdingId: string;
    fundCode?: string;
    fundName?: string;
    shares: number;
    avgCost: number;
    latestNav: number;
    yesterdayNav?: number;
    marketType?: MarketType;
    navDate?: string;
    positionRatio?: number;
    purchaseLimitText?: string;
    defaultFeeRate?: number;
  }) => void;
  calibrateAllHoldingsNamesAndNavs: () => Promise<{ updatedCount: number; failedCount: number }>;
  recordDividend: (params: {
    holdingId: string;
    mode: 'cash' | 'reinvest';
    amount: number;
    nav?: number;
    date: string;
    note?: string;
  }) => void;
  backfillProfitCalendar: (
    calendarDateMode?: 'fsrq' | 'update',
    onProgress?: (done: number, total: number) => void
  ) => Promise<number>;
  deleteHolding: (holdingId: string) => void;
  confirmPendingTransaction: (txId: string, confirmNav: number, overrideShares?: number) => void;
  resolveNeedsReviewOrder: (txId: string, confirmNav: number, confirmDate?: string, overrideShares?: number) => void;
  calibrateTransactionShares: (txId: string, actualShares: number) => void;
  deleteTransaction: (txId: string) => void;

  // OCR Batch Import (fetches real official DWJZ before converting amount -> shares)
  importOcrItems: (
    items: OcrParsedItem[],
    options?: { overwriteExisting?: boolean; onProgress?: (msg: string) => void }
  ) => Promise<{ importedCount: number; skippedCount: number }>;

  // Plans (Auto-DCA Engine)
  addPlan: (params: {
    fundCode: string;
    fundName: string;
    accountId: string;
    marketType?: MarketType;
    frequency: PlanFrequency;
    dayOfWeek?: number;
    dayOfMonth?: number;
    amount: number;
    feeRate: number;
    startDate?: string;
    active?: boolean;
  }) => string;
  updatePlan: (
    planId: string,
    patch: Partial<
      Pick<
        AutoInvestPlan,
        'amount' | 'feeRate' | 'frequency' | 'dayOfWeek' | 'dayOfMonth' | 'accountId' | 'startDate' | 'active'
      >
    >
  ) => void;
  runAutoDcaPlans: (todayOverride?: string, options?: { skipNavSync?: boolean }) => number;
  togglePlanActive: (planId: string) => void;
  deletePlan: (planId: string) => void;
  checkInPlan: (planId: string, asPending?: boolean) => void;

  // Backup & Reset
  buildExportPayload: () => ExportPayload;
  importBackupPayload: (payload: ExportPayload) => boolean;
  clearAllData: (options?: { resetSettings?: boolean }) => void;
}

const ACCOUNT_COLORS = ['#1677FF', '#FF6B00', '#07C160', '#7C3AED', '#E11D48', '#0891B2'];

const EMPTY_MARKET: MarketSnapshot = {
  ndxPrice: 0,
  ndxAllTimeHigh: 0,
  ndxChangePct: 0,
  ndxFuturesChangePct: 0,
  usdCnhPrice: 0,
  usdCnhChangePct: 0,
  indices: [],
  lastUpdated: '--:--',
  dataSource: 'empty',
  errorMessage: undefined,
  debugLogs: [],
};

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  colorScheme: 'cn',
  hideAmount: false,
  valuationMode: 'official',
  ocrProvider: 'openai',
  textLlmPreset: 'zhipu',
  textLlmBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  textLlmModel: 'glm-4.5-flash',
  textLlmApiKey: '',
};

function ensureHoldingFields(h: Partial<Holding> & Pick<Holding, 'id' | 'fundCode' | 'fundName' | 'accountId'>): Holding {
  const preset = FUND_PRESETS.find((f) => f.code === h.fundCode);
  const marketType = h.marketType || preset?.marketType || inferMarketType(h.fundName, h.fundCode);
  const benchmarkId = h.benchmarkId || preset?.benchmarkId || inferBenchmarkId(h.fundName, marketType);
  const fallbackNavDate = h.navDate || getLatestWeekdayISO();
  return {
    id: h.id,
    fundCode: h.fundCode,
    fundName: h.fundName,
    accountId: h.accountId,
    marketType,
    benchmarkId,
    shares: h.shares ?? 0,
    costBasis: h.costBasis ?? 0,
    avgCost: h.avgCost ?? 0,
    realizedProfit: h.realizedProfit ?? 0,
    yesterdayNav: h.yesterdayNav ?? 0,
    latestNav: h.latestNav ?? 0,
    navDate: fallbackNavDate,
    navStatus: h.navStatus || 'updated',
    trackingBeta: h.trackingBeta ?? preset?.trackingBeta ?? 0.96,
    defaultFeeRate: h.defaultFeeRate ?? preset?.defaultFeeRate ?? MARKET_META[marketType].defaultFeeRate,
    purchaseLimitText: h.purchaseLimitText ?? preset?.purchaseLimitText ?? '不限购',
    lastDcaDate: h.lastDcaDate ?? null,
    navUpdatedAt: h.navUpdatedAt ?? fallbackNavDate,
    navSource: h.navSource,
    navError: h.navError,
  };
}

export const useFundStore = create<FundStoreState>()(
  persist(
    (set, get) => ({
      accounts: DEFAULT_ACCOUNTS.map((a) => ({ ...a })),
      holdings: [],
      watchlist: [],
      transactions: [],
      plans: [],
      market: { ...EMPTY_MARKET },
      dailyHistory: [],
      settings: { ...DEFAULT_SETTINGS },

      activeTab: 'holdings',
      activeAccountId: 'all',
      isRefreshing: false,
      isNavRefreshing: false,
      marketError: null,
      navError: null,
      failedNavCodes: [],
      navSyncTimestamps: {},
      navHistoryByCode: {},
      debugLogs: [],
      toast: null,

      setActiveTab: (tab) => set({ activeTab: tab }),
      setActiveAccountId: (accountId) => set({ activeAccountId: accountId }),

      showToast: (message, type = 'success') => {
        const id = Date.now() + Math.random();
        set({ toast: { message, type, id } });
        setTimeout(() => {
          if (get().toast?.id === id) set({ toast: null });
        }, 2600);
      },
      clearToast: () => set({ toast: null }),

      toggleHideAmount: () =>
        set((s) => ({ settings: { ...s.settings, hideAmount: !s.settings.hideAmount } })),
      toggleTheme: () =>
        set((s) => ({
          settings: { ...s.settings, theme: s.settings.theme === 'light' ? 'dark' : 'light' },
        })),
      toggleColorScheme: () =>
        set((s) => ({
          settings: { ...s.settings, colorScheme: s.settings.colorScheme === 'cn' ? 'us' : 'cn' },
        })),
      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

      addAccount: (rawName) => {
        const name = rawName.trim();
        const existing = get().accounts.find((a) => a.name === name);
        if (existing) return existing;
        const account: Account = {
          id: `acc-${Date.now()}`,
          name,
          color: ACCOUNT_COLORS[get().accounts.length % ACCOUNT_COLORS.length],
        };
        set((s) => ({ accounts: [...s.accounts, account] }));
        get().showToast(`已创建账户「${name}」`);
        return account;
      },

      deleteAccount: (id) => {
        if (get().holdings.some((h) => h.accountId === id)) {
          get().showToast('该账户下仍有持仓，请先清理后再删除', 'error');
          return;
        }
        set((s) => ({
          accounts: s.accounts.filter((a) => a.id !== id),
          activeAccountId: s.activeAccountId === id ? 'all' : s.activeAccountId,
        }));
        get().showToast('账户已删除', 'info');
      },

      addToWatchlist: (item) => {
        const exists = get().watchlist.some((w) => w.code === item.code);
        if (exists) {
          get().showToast(`「${item.shortName}」已在自选列表中`, 'info');
          return;
        }
        const entry: WatchlistFund = {
          code: item.code,
          name: item.name,
          shortName: item.shortName,
          company: item.company,
          marketType: item.marketType,
          benchmarkId: item.benchmarkId,
          unitNav: item.unitNav,
          navDate: item.navDate,
          dailyChangePct: item.dailyChangePct,
          purchaseLimitText: item.purchaseLimitText,
          defaultFeeRate: item.defaultFeeRate,
          trackingBeta: item.trackingBeta,
          addedAt: formatDateISO(new Date()),
          source: item.source === 'preset' ? 'preset' : 'search',
        };
        set((s) => ({ watchlist: [entry, ...s.watchlist] }));
        get().showToast(`已添加自选「${item.shortName}」`);
        void get().refreshWatchlistItem(item.code);
      },

      removeFromWatchlist: (code) => {
        set((s) => ({ watchlist: s.watchlist.filter((w) => w.code !== code) }));
        get().showToast('已移出自选', 'info');
      },

      refreshWatchlistItem: async (code) => {
        try {
          const quote = await fetchOfficialFundNav(code);
          set((s) => ({
            watchlist: s.watchlist.map((w) =>
              w.code === code
                ? {
                    ...w,
                    unitNav: quote.unitNav,
                    prevNav: quote.prevUnitNav,
                    navDate: quote.navDate,
                    dailyChangePct: quote.dailyChangePct,
                    source: 'lsjz',
                    navError: undefined,
                  }
                : w
            ),
            holdings: s.holdings.map((h) =>
              h.fundCode === code
                ? {
                    ...h,
                    latestNav: quote.unitNav,
                    yesterdayNav: quote.prevUnitNav,
                    navDate: quote.navDate,
                    navStatus: 'updated',
                    navSource: 'lsjz',
                    navError: undefined,
                    navUpdatedAt: `${quote.navDate} 官方DWJZ`,
                  }
                : h
            ),
            debugLogs: [quote.log, ...s.debugLogs].slice(0, 40),
          }));
        } catch (err) {
          const msg = err instanceof Error ? err.message : '官方净值拉取失败';
          set((s) => ({
            watchlist: s.watchlist.map((w) => (w.code === code ? { ...w, navError: msg } : w)),
            holdings: s.holdings.map((h) => (h.fundCode === code ? { ...h, navError: msg } : h)),
          }));
        }
      },

      refreshOfficialNavs: async (options) => {
        if (get().isNavRefreshing) return;
        const allHoldings = get().holdings;
        const allWatchlist = get().watchlist;
        const allCodes = Array.from(
          new Set(
            [...allHoldings.map((h) => h.fundCode), ...allWatchlist.map((w) => w.code)].filter(
              (c) => /^\d{6}$/.test(c)
            )
          )
        );
        const targetPool =
          options?.onlyCodes && options.onlyCodes.length > 0
            ? options.onlyCodes.filter((c) => /^\d{6}$/.test(c))
            : allCodes;

        if (targetPool.length === 0) {
          set({ failedNavCodes: [], navError: null });
          return;
        }

        const now = Date.now();
        const COOLDOWN_MS = 10 * 60 * 1000;
        const prevSyncMap = get().navSyncTimestamps || {};
        const isForce = Boolean(options?.force);

        // Smart 10-minute cooldown cache (skipped on manual force refresh or targeted incremental retry)
        const codes = targetPool.filter((code) => {
          if (isForce || (options?.onlyCodes && options.onlyCodes.length > 0)) return true;
          const lastSync = prevSyncMap[code] || 0;
          const hasValidCachedNav =
            allHoldings.some((h) => h.fundCode === code && h.latestNav > 0) ||
            allWatchlist.some((w) => w.code === code && w.unitNav > 0);
          if (hasValidCachedNav && now - lastSync < COOLDOWN_MS) {
            return false;
          }
          return true;
        });

        if (codes.length === 0) {
          return;
        }

        set({ isNavRefreshing: true });
        // Strictly capped concurrency=2 queue with 150ms interval between batches
        const settled = await fetchOfficialNavsQueued(codes, {
          concurrency: 2,
          batchDelayMs: 150,
        });

        const successMap = new Map<string, Awaited<ReturnType<typeof fetchOfficialFundNav>>>();
        const failMap = new Map<string, string>();
        const newLogs: MarketDebugLog[] = [];
        const nextSyncTimestamps = { ...prevSyncMap };
        const syncedAt = Date.now();

        for (const res of settled) {
          if (res.status === 'fulfilled') {
            successMap.set(res.code, res.value);
            nextSyncTimestamps[res.code] = syncedAt;
            newLogs.push(res.value.log);
          } else {
            failMap.set(res.code, res.reason instanceof Error ? res.reason.message : '净值同步超时');
          }
        }

        // If this was a targeted incremental retry, merge with previous failed codes
        const nextFailedCodes =
          options?.onlyCodes && options.onlyCodes.length > 0
            ? Array.from(
                new Set([
                  ...get().failedNavCodes.filter((c) => !successMap.has(c)),
                  ...Array.from(failMap.keys()),
                ])
              )
            : Array.from(failMap.keys());

        const resolveShortName = (code: string) => {
          const h = allHoldings.find((it) => it.fundCode === code);
          const w = allWatchlist.find((it) => it.code === code);
          const raw = h?.fundName || w?.name || code;
          return raw.length > 10 ? `${raw.slice(0, 10)}…` : raw;
        };

        const friendlyNavError =
          nextFailedCodes.length > 0
            ? `${nextFailedCodes.length}只基金净值同步超时（${nextFailedCodes
                .slice(0, 2)
                .map(resolveShortName)
                .join('、')}${nextFailedCodes.length > 2 ? '等' : ''}），已暂用缓存`
            : null;

        const mergedHistoryByCode: Record<string, NavPointLite[]> = {
          ...(get().navHistoryByCode || {}),
        };
        for (const [code, ok] of successMap.entries()) {
          const prevPts = mergedHistoryByCode[code] || [];
          const incomingPts: NavPointLite[] =
            ok.navHistory && ok.navHistory.length > 0
              ? ok.navHistory
              : [{ date: ok.navDate, nav: ok.unitNav }];
          const byDate = new Map<string, number>();
          for (const p of prevPts) if (p.date && p.nav > 0) byDate.set(p.date, p.nav);
          for (const p of incomingPts) if (p.date && p.nav > 0) byDate.set(p.date, p.nav);
          mergedHistoryByCode[code] = Array.from(byDate.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .slice(-90)
            .map(([date, nav]) => ({ date, nav }));
        }

        let settledCount = 0;
        let settledNames: string[] = [];

        set((s) => {
          const updatedHoldingsPreSettle = s.holdings.map((h) => {
            const ok = successMap.get(h.fundCode);
            if (ok) {
              return {
                ...h,
                latestNav: ok.unitNav,
                yesterdayNav: ok.prevUnitNav,
                navDate: ok.navDate,
                navStatus: 'updated' as const,
                navSource: ok.navSource || ('lsjz' as const),
                navError: undefined,
                navUpdatedAt:
                  ok.navSource === 'pingzhongdata'
                    ? `${ok.navDate} 备用CDN`
                    : `${ok.navDate} 官方DWJZ`,
              };
            }
            const failMsg = failMap.get(h.fundCode);
            return failMsg ? { ...h, navError: failMsg } : h;
          });

          const settled = settlePendingBuyOrdersPure({
            holdings: updatedHoldingsPreSettle,
            transactions: s.transactions,
            navHistoryByCode: mergedHistoryByCode,
          });
          settledCount = settled.settledCount;
          settledNames = settled.settledFundNames;

          return {
            isNavRefreshing: false,
            transactions: settled.transactions,
            holdings: settled.holdings,
            failedNavCodes: nextFailedCodes,
            navSyncTimestamps: nextSyncTimestamps,
            navHistoryByCode: mergedHistoryByCode,
            watchlist: s.watchlist.map((w) => {
              const ok = successMap.get(w.code);
              if (ok) {
                return {
                  ...w,
                  unitNav: ok.unitNav,
                  prevNav: ok.prevUnitNav,
                  navDate: ok.navDate,
                  dailyChangePct: ok.dailyChangePct,
                  source: 'lsjz',
                  navError: undefined,
                };
              }
              const failMsg = failMap.get(w.code);
              return failMsg ? { ...w, navError: failMsg } : w;
            }),
            navError: friendlyNavError,
            debugLogs: [...newLogs, ...s.debugLogs].slice(0, 60),
          };
        });

        if (settledCount > 0) {
          const preview = settledNames.slice(0, 2).map((n) => (n.length > 10 ? `${n.slice(0, 10)}…` : n)).join('、');
          get().showToast(
            `已按官方 FSRQ 净值自动确认 ${settledCount} 笔在途订单（${preview}${settledNames.length > 2 ? '等' : ''}）`
          );
        }
      },

      settlePendingBuyOrders: (options) => {
        const s = get();
        const settled = settlePendingBuyOrdersPure({
          holdings: s.holdings,
          transactions: s.transactions,
          navHistoryByCode: s.navHistoryByCode || {},
        });
        if (settled.settledCount === 0 && settled.needsReviewCount === 0) return 0;

        set({
          holdings: settled.holdings,
          transactions: settled.transactions,
        });

        if (settled.settledCount > 0 && !options?.silent) {
          const preview = settled.settledFundNames
            .slice(0, 2)
            .map((n) => (n.length > 10 ? `${n.slice(0, 10)}…` : n))
            .join('、');
          get().showToast(
            `已自动确认 ${settled.settledCount} 笔在途订单（${preview}${settled.settledFundNames.length > 2 ? '等' : ''}）`
          );
        }
        return settled.settledCount;
      },

      refreshValuation: async (options) => {
        if (get().isRefreshing) return;
        const silent = Boolean(options?.silent);
        set({ isRefreshing: true, marketError: null });

        // Silently backfill due auto-DCA trading-day orders before NAV sync so published DWJZ auto-confirms them immediately
        get().runAutoDcaPlans(undefined, { skipNavSync: true });
        const navPromise = get().refreshOfficialNavs({ force: !silent });

        try {
          const next = await fetchLatestMarketSnapshot(get().market, {
            bypassCircuitBreaker: !silent,
          });
          await navPromise;
          set((s) => ({
            market: next,
            marketError: next.errorMessage || null,
            debugLogs: [...(next.debugLogs || []), ...s.debugLogs].slice(0, 60),
            isRefreshing: false,
          }));
          if (!silent) {
            const srcLabel =
              next.dataSource === 'eastmoney'
                ? '东方财富'
                : next.dataSource === 'tencent+sina'
                  ? '腾讯+新浪'
                  : '部分源';
            // Keep UI calm: no harsh red floating Toast for individual delayed fund NAVs
            if (!next.errorMessage) {
              get().showToast(`行情与净值已刷新 · ${srcLabel} (${next.lastUpdated})`, 'info');
            }
          }
        } catch (err) {
          await navPromise;
          const msg = err instanceof Error ? err.message : '行情拉取失败，请检查网络后重试';
          const errLogs =
            err && typeof err === 'object' && 'debugLogs' in err && Array.isArray((err as { debugLogs?: MarketDebugLog[] }).debugLogs)
              ? ((err as { debugLogs: MarketDebugLog[] }).debugLogs)
              : [];
          set((s) => ({
            isRefreshing: false,
            marketError: msg,
            debugLogs: [...errLogs, ...s.debugLogs].slice(0, 60),
            market: {
              ...s.market,
              indices: s.market.indices,
              dataSource: 'error',
              errorMessage: msg,
            },
          }));
        }
      },

      updateMarketManual: (patch) => {
        set((s) => {
          const nextNdxChange = patch.ndxChangePct ?? s.market.ndxChangePct;
          const nextNdxPrice =
            patch.ndxPrice ??
            (patch.ndxChangePct !== undefined && s.market.ndxPrice > 0
              ? roundTo((s.market.ndxPrice / (1 + s.market.ndxChangePct)) * (1 + nextNdxChange), 2)
              : s.market.ndxPrice);
          const nextFxChange = patch.usdCnhChangePct ?? s.market.usdCnhChangePct;
          const nextFxPrice =
            patch.usdCnhPrice ??
            (patch.usdCnhChangePct !== undefined && s.market.usdCnhPrice > 0
              ? roundTo((s.market.usdCnhPrice / (1 + s.market.usdCnhChangePct)) * (1 + nextFxChange), 4)
              : s.market.usdCnhPrice);

          const nextIndices = (s.market.indices || []).map((idx) => {
            if (idx.id === 'ndx') {
              return { ...idx, price: nextNdxPrice, allTimeHigh: Math.max(idx.allTimeHigh, nextNdxPrice), changePct: nextNdxChange };
            }
            if (idx.id === 'usdcnh') {
              return { ...idx, price: nextFxPrice, changePct: nextFxChange };
            }
            return idx;
          });

          return {
            settings: {
              ...s.settings,
              valuationMode: 'estimate',
            },
            market: {
              ...s.market,
              ndxPrice: nextNdxPrice,
              ndxAllTimeHigh: Math.max(s.market.ndxAllTimeHigh, nextNdxPrice),
              ndxChangePct: nextNdxChange,
              ndxFuturesChangePct: patch.ndxFuturesChangePct ?? s.market.ndxFuturesChangePct,
              usdCnhPrice: nextFxPrice,
              usdCnhChangePct: nextFxChange,
              indices: nextIndices,
              lastUpdated: formatShortTime(),
              dataSource: 'manual',
            },
          };
        });
        get().showToast('已校准指数，已切换至「盘中参考估算」重算');
      },

      updateIndexManual: (id, changePct) => {
        set((s) => {
          const nextIndices = (s.market.indices || []).map((idx) => {
            if (idx.id !== id) return idx;
            const prevPrice = idx.prevClose > 0 ? idx.prevClose : idx.price / (1 + idx.changePct || 1);
            const dec = id === 'usdcnh' ? 4 : id === 'bond' ? 3 : 2;
            const price = roundTo(prevPrice * (1 + changePct), dec);
            return { ...idx, changePct, price, allTimeHigh: Math.max(idx.allTimeHigh, price) };
          });
          const ndx = nextIndices.find((i) => i.id === 'ndx');
          const fx = nextIndices.find((i) => i.id === 'usdcnh');
          return {
            settings: {
              ...s.settings,
              valuationMode: 'estimate',
            },
            market: {
              ...s.market,
              ndxPrice: ndx?.price ?? s.market.ndxPrice,
              ndxChangePct: ndx?.changePct ?? s.market.ndxChangePct,
              usdCnhPrice: fx?.price ?? s.market.usdCnhPrice,
              usdCnhChangePct: fx?.changePct ?? s.market.usdCnhChangePct,
              indices: nextIndices,
              lastUpdated: formatShortTime(),
              dataSource: 'manual',
            },
          };
        });
        get().showToast('已手校指数，已切换至「盘中参考估算」重算');
      },

      settleOfficialNav: ({ holdingId, todayNav, date }) => {
        if (todayNav <= 0 || !Number.isFinite(todayNav)) {
          get().showToast('请输入有效的官方净值', 'error');
          return;
        }
        const recordDate = date || formatDateISO(new Date());
        set((s) => {
          const updatedHoldings = s.holdings.map((h) =>
            h.id === holdingId
              ? {
                  ...h,
                  latestNav: roundTo(todayNav, 4),
                  navDate: recordDate,
                  navStatus: 'updated' as const,
                  navUpdatedAt: `${recordDate} 官方更新`,
                }
              : h
          );

          const breakdowns = updatedHoldings
            .filter((h) => h.shares > 0)
            .map((h) => {
              const estChg = calculateHoldingEstimatedChange(h, s.market);
              const navToUse = h.navStatus === 'updated' ? h.latestNav : h.yesterdayNav * (1 + estChg);
              const profit = roundTo(h.shares * (navToUse - h.yesterdayNav), 2);
              const changePct = h.yesterdayNav > 0 ? (navToUse - h.yesterdayNav) / h.yesterdayNav : 0;
              return {
                holdingId: h.id,
                fundCode: h.fundCode,
                fundName: h.fundName,
                accountId: h.accountId,
                marketType: h.marketType,
                profit,
                changePct,
              };
            });

          const totalMv = roundTo(
            updatedHoldings.reduce((acc, h) => {
              const estChg = calculateHoldingEstimatedChange(h, s.market);
              const navToUse = h.navStatus === 'updated' ? h.latestNav : h.yesterdayNav * (1 + estChg);
              return acc + h.shares * navToUse;
            }, 0),
            2
          );
          const dailyProfit = roundTo(breakdowns.reduce((a, b) => a + b.profit, 0), 2);
          const prevMv = updatedHoldings.reduce((acc, h) => acc + h.shares * h.yesterdayNav, 0);
          const lastPrincipal = s.dailyHistory[s.dailyHistory.length - 1]?.totalPrincipal ?? totalMv;

          const newRecord: DailyHistoryRecord = {
            date: recordDate,
            ndxPrice: s.market.ndxPrice,
            ndxChangePct: s.market.ndxChangePct,
            usdCnhChangePct: s.market.usdCnhChangePct,
            totalPrincipal: lastPrincipal,
            totalMarketValue: totalMv,
            dailyProfit,
            dailyReturnPct: prevMv > 0 ? dailyProfit / prevMv : 0,
            status: updatedHoldings.every((h) => h.navStatus === 'updated') ? 'updated' : 'estimated',
            breakdowns,
          };

          const existingIdx = s.dailyHistory.findIndex((r) => r.date === recordDate);
          const nextHistory = [...s.dailyHistory];
          if (existingIdx >= 0) nextHistory[existingIdx] = newRecord;
          else nextHistory.push(newRecord);
          nextHistory.sort((a, b) => a.date.localeCompare(b.date));

          return { holdings: updatedHoldings, dailyHistory: nextHistory };
        });
        get().showToast('官方净值已更新并记入每日收益');
      },

      settleAllOfficialByMarket: (date) => {
        const recordDate = date || formatDateISO(new Date());
        set((s) => {
          const updatedHoldings = s.holdings.map((h) => {
            const estChg = calculateHoldingEstimatedChange(h, s.market);
            const settledNav = roundTo(h.yesterdayNav * (1 + estChg), 4);
            return {
              ...h,
              latestNav: settledNav,
              navDate: recordDate,
              navStatus: 'updated' as const,
              navUpdatedAt: `${recordDate} 已结算`,
            };
          });

          const breakdowns = updatedHoldings
            .filter((h) => h.shares > 0)
            .map((h) => ({
              holdingId: h.id,
              fundCode: h.fundCode,
              fundName: h.fundName,
              accountId: h.accountId,
              marketType: h.marketType,
              profit: roundTo(h.shares * (h.latestNav - h.yesterdayNav), 2),
              changePct: h.yesterdayNav > 0 ? (h.latestNav - h.yesterdayNav) / h.yesterdayNav : 0,
            }));

          const totalMv = roundTo(updatedHoldings.reduce((acc, h) => acc + h.shares * h.latestNav, 0), 2);
          const prevMv = updatedHoldings.reduce((acc, h) => acc + h.shares * h.yesterdayNav, 0);
          const dailyProfit = roundTo(breakdowns.reduce((a, b) => a + b.profit, 0), 2);
          const lastPrincipal = s.dailyHistory[s.dailyHistory.length - 1]?.totalPrincipal ?? totalMv;

          const record: DailyHistoryRecord = {
            date: recordDate,
            ndxPrice: s.market.ndxPrice,
            ndxChangePct: s.market.ndxChangePct,
            usdCnhChangePct: s.market.usdCnhChangePct,
            totalPrincipal: lastPrincipal,
            totalMarketValue: totalMv,
            dailyProfit,
            dailyReturnPct: prevMv > 0 ? dailyProfit / prevMv : 0,
            status: 'updated',
            breakdowns,
          };

          const existingIdx = s.dailyHistory.findIndex((r) => r.date === recordDate);
          const nextHistory = [...s.dailyHistory];
          if (existingIdx >= 0) nextHistory[existingIdx] = record;
          else nextHistory.push(record);
          nextHistory.sort((a, b) => a.date.localeCompare(b.date));

          return { holdings: updatedHoldings, dailyHistory: nextHistory };
        });
        get().showToast(`已将 ${recordDate} 全市场收益结算写入日历`);
      },

      addHoldingOrBuy: (params) => {
        const preset = FUND_PRESETS.find((f) => f.code === params.fundCode);
        const existing = get().holdings.find(
          (h) => h.fundCode === params.fundCode && h.accountId === params.accountId
        );
        const marketType: MarketType =
          params.marketType || existing?.marketType || preset?.marketType || inferMarketType(params.fundName, params.fundCode);
        const benchmarkId =
          params.benchmarkId || existing?.benchmarkId || preset?.benchmarkId || inferBenchmarkId(params.fundName, marketType);

        const holdingId = existing ? existing.id : `h-${params.fundCode}-${params.accountId}-${Date.now()}`;
        const safeNav = params.nav > 0 ? params.nav : preset?.referenceNav ?? 0;
        const { fee, confirmedShares } = calculateBuyOrder(params.amount, safeNav > 0 ? safeNav : 1, params.feeRate);
        const expectedConfirmDate = params.expectedConfirmDate || getExpectedConfirmDate(params.date, marketType);
        const targetNavDate = params.targetNavDate || params.date;
        const navDate = params.navDate || preset?.navDate || params.date;

        const newTx: Transaction = {
          id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          holdingId,
          fundCode: params.fundCode,
          fundName: params.fundName,
          accountId: params.accountId,
          marketType,
          type: params.type,
          status: params.status,
          date: params.date,
          orderTime: params.orderTime,
          targetNavDate,
          expectedConfirmDate,
          confirmDate: expectedConfirmDate,
          amount: params.amount,
          fee,
          feeRate: params.feeRate,
          nav: safeNav,
          shares: params.status === 'confirmed' && safeNav > 0 ? confirmedShares : 0,
          source: params.source || 'manual',
          idempotencyKey: params.idempotencyKey,
          autoConfirm: params.status === 'pending' ? (params.autoConfirm ?? true) : undefined,
          settledBy: params.status === 'confirmed' ? 'manual' : undefined,
          note:
            params.note ||
            (params.status === 'pending'
              ? `在途待确认（预计 ${expectedConfirmDate.slice(5)} 确认）`
              : params.type === 'dca'
                ? '自动定投'
                : '手动加仓'),
        };

        set((s) => {
          let nextHoldings = [...s.holdings];
          if (existing) {
            nextHoldings = nextHoldings.map((h) => {
              if (h.id !== existing.id) return h;
              if (params.status === 'pending') {
                return { ...h, lastDcaDate: params.type === 'dca' ? params.date : h.lastDcaDate };
              }
              const nextShares = h.shares + confirmedShares;
              const nextCostBasis = h.costBasis + params.amount;
              return {
                ...h,
                shares: nextShares,
                costBasis: nextCostBasis,
                avgCost: nextShares > 0 ? nextCostBasis / nextShares : 0,
                lastDcaDate: params.type === 'dca' ? params.date : h.lastDcaDate,
              };
            });
          } else {
            const initShares = params.status === 'confirmed' && safeNav > 0 ? confirmedShares : 0;
            const initCost = params.status === 'confirmed' ? params.amount : 0;
            nextHoldings.push({
              id: holdingId,
              fundCode: params.fundCode,
              fundName: params.fundName,
              accountId: params.accountId,
              marketType,
              benchmarkId,
              shares: initShares,
              costBasis: initCost,
              avgCost: initShares > 0 ? initCost / initShares : safeNav,
              realizedProfit: 0,
              yesterdayNav: safeNav,
              latestNav: safeNav,
              navDate,
              navStatus: params.status === 'pending' ? 'estimated' : 'updated',
              navSource: 'init',
              trackingBeta: params.trackingBeta ?? preset?.trackingBeta ?? 0.96,
              positionRatio: params.positionRatio,
              defaultFeeRate: params.feeRate ?? preset?.defaultFeeRate ?? (MARKET_META[marketType]?.defaultFeeRate ?? 0),
              purchaseLimitText: params.purchaseLimitText ?? preset?.purchaseLimitText ?? '不限购',
              lastDcaDate: params.type === 'dca' ? params.date : null,
              navUpdatedAt: `${navDate} ${(MARKET_META[marketType] || MARKET_META.a_share).confirmRuleText}`,
            });
          }
          return { holdings: nextHoldings, transactions: [newTx, ...s.transactions] };
        });

        if (/^\d{6}$/.test(params.fundCode)) {
          void get().refreshWatchlistItem(params.fundCode);
        }

        get().showToast(
          params.status === 'pending'
            ? `已记在途待确认 ¥${params.amount.toFixed(2)}（预计 ${expectedConfirmDate.slice(5)} 确认）`
            : `已确认 +${confirmedShares.toFixed(2)} 份（外扣法含费）`
        );
        return holdingId;
      },

      sellHolding: ({ holdingId, shares, nav, feeRate, date, note }) => {
        const holding = get().holdings.find((h) => h.id === holdingId);
        if (!holding) return;
        const sellResult = calculateSellOrder(holding.shares, holding.costBasis, shares, nav, feeRate);
        if (sellResult.sellShares <= 0) {
          get().showToast('卖出份额无效', 'error');
          return;
        }

        const tx: Transaction = {
          id: `tx-sell-${Date.now()}`,
          holdingId,
          fundCode: holding.fundCode,
          fundName: holding.fundName,
          accountId: holding.accountId,
          marketType: holding.marketType,
          type: 'sell',
          status: 'confirmed',
          date,
          confirmDate: getExpectedConfirmDate(date, holding.marketType),
          amount: sellResult.netProceeds,
          fee: sellResult.fee,
          feeRate,
          nav: roundTo(nav, 4),
          shares: -sellResult.sellShares,
          realizedProfit: sellResult.realizedProfit,
          note: note || `减仓 ${sellResult.sellShares.toFixed(2)} 份`,
        };

        set((s) => ({
          holdings: s.holdings.map((h) =>
            h.id === holdingId
              ? {
                  ...h,
                  shares: sellResult.remainingShares,
                  costBasis: sellResult.remainingCostBasis,
                  avgCost: sellResult.newAvgCost,
                  realizedProfit: roundTo(h.realizedProfit + sellResult.realizedProfit, 2),
                }
              : h
          ),
          transactions: [tx, ...s.transactions],
        }));
        get().showToast(`减仓成功，落袋盈亏 ${sellResult.realizedProfit >= 0 ? '+' : ''}${sellResult.realizedProfit.toFixed(2)}`);
      },

      modifyHolding: ({ holdingId, fundCode, fundName, shares, avgCost, latestNav, yesterdayNav, marketType, navDate, positionRatio, purchaseLimitText, defaultFeeRate }) => {
        const safeShares = Math.max(0, Number.isFinite(shares) ? shares : 0);
        const safeAvg = Math.max(0, Number.isFinite(avgCost) ? avgCost : 0);
        const safeNav = Math.max(0.0001, Number.isFinite(latestNav) ? latestNav : 0.0001);
        const safeCostBasis = safeShares * safeAvg;
        const cleanCode = fundCode?.trim();
        const cleanName = fundName?.trim();

        set((s) => ({
          holdings: s.holdings.map((h) =>
            h.id === holdingId
              ? {
                  ...h,
                  fundCode: cleanCode && /^\d{6}$/.test(cleanCode) ? cleanCode : h.fundCode,
                  fundName: cleanName ? cleanName : h.fundName,
                  shares: safeShares,
                  avgCost: safeAvg,
                  costBasis: safeCostBasis,
                  latestNav: safeNav,
                  yesterdayNav: yesterdayNav && yesterdayNav > 0 ? yesterdayNav : h.yesterdayNav,
                  marketType: marketType ?? h.marketType,
                  navDate: navDate ?? h.navDate,
                  positionRatio:
                    typeof positionRatio === 'number' && Number.isFinite(positionRatio) && positionRatio > 0
                      ? positionRatio
                      : h.positionRatio,
                  purchaseLimitText: purchaseLimitText ?? h.purchaseLimitText,
                  defaultFeeRate: defaultFeeRate ?? h.defaultFeeRate,
                }
              : h
          ),
        }));
        get().showToast('持仓信息已更新');
      },

      calibrateAllHoldingsNamesAndNavs: async () => {
        const targets = get().holdings.filter((h) => /^\d{6}$/.test(h.fundCode));
        if (targets.length === 0) {
          get().showToast('当前无有效 6 位代码的持仓可校准', 'info');
          return { updatedCount: 0, failedCount: 0 };
        }
        const uniqueCodes = Array.from(new Set(targets.map((h) => h.fundCode)));
        const resolvedMap = new Map<
          string,
          { name?: string; marketType?: MarketType; unitNav?: number; prevUnitNav?: number; navDate?: string }
        >();
        let failedCount = 0;

        await Promise.allSettled(
          uniqueCodes.map(async (code) => {
            const entry: { name?: string; marketType?: MarketType; unitNav?: number; prevUnitNav?: number; navDate?: string } = {};
            const [searchRes, navRes] = await Promise.allSettled([
              searchFundsEastmoney(code, 5500),
              fetchOfficialFundNav(code),
            ]);
            if (searchRes.status === 'fulfilled') {
              const exact = searchRes.value.results.find((r) => r.code === code);
              if (exact?.name) {
                entry.name = exact.name;
                entry.marketType = exact.marketType || inferMarketType(exact.name, code);
              }
            }
            if (navRes.status === 'fulfilled' && navRes.value.unitNav > 0) {
              entry.unitNav = navRes.value.unitNav;
              entry.prevUnitNav = navRes.value.prevUnitNav;
              entry.navDate = navRes.value.navDate;
            }
            if (entry.name || entry.unitNav) {
              resolvedMap.set(code, entry);
            } else {
              failedCount += 1;
            }
          })
        );

        let updatedCount = 0;
        set((s) => ({
          holdings: s.holdings.map((h) => {
            const info = resolvedMap.get(h.fundCode);
            if (!info) return h;
            updatedCount += 1;
            return {
              ...h,
              fundName: info.name || h.fundName,
              marketType: info.marketType || h.marketType,
              latestNav: info.unitNav && info.unitNav > 0 ? info.unitNav : h.latestNav,
              yesterdayNav: info.prevUnitNav && info.prevUnitNav > 0 ? info.prevUnitNav : h.yesterdayNav,
              navDate: info.navDate || h.navDate,
              navStatus: info.unitNav ? 'updated' : h.navStatus,
              navSource: info.unitNav ? 'lsjz' : h.navSource,
              navError: undefined,
              navUpdatedAt: info.navDate ? `${info.navDate} 官方校准` : h.navUpdatedAt,
            };
          }),
        }));

        if (failedCount > 0) {
          get().showToast(`已校准 ${updatedCount} 只持仓，${failedCount} 只失败请重试`, 'info');
        } else {
          get().showToast(`已一键校准全部 ${updatedCount} 只持仓的官方名称与净值`);
        }
        return { updatedCount, failedCount };
      },

      recordDividend: ({ holdingId, mode, amount, nav, date, note }) => {
        const holding = get().holdings.find((h) => h.id === holdingId);
        if (!holding || !Number.isFinite(amount) || amount <= 0) return;
        const safeNav = nav && nav > 0 ? nav : holding.latestNav > 0 ? holding.latestNav : 1;
        const addedShares = mode === 'reinvest' ? amount / safeNav : 0;
        const tx: Transaction = {
          id: `tx-div-${Date.now()}`,
          holdingId,
          fundCode: holding.fundCode,
          fundName: holding.fundName,
          accountId: holding.accountId,
          marketType: holding.marketType,
          type: mode === 'cash' ? 'dividend_cash' : 'dividend_reinvest',
          status: 'confirmed',
          date,
          confirmDate: date,
          amount,
          fee: 0,
          feeRate: 0,
          nav: safeNav,
          shares: addedShares,
          realizedProfit: mode === 'cash' ? amount : 0,
          note:
            note ||
            (mode === 'cash'
              ? `现金分红 +¥${amount.toFixed(2)}`
              : `红利再投 +${addedShares.toFixed(4)} 份（成本不变）`),
        };
        set((s) => ({
          holdings: s.holdings.map((h) => {
            if (h.id !== holdingId) return h;
            if (mode === 'cash') {
              return { ...h, realizedProfit: (h.realizedProfit || 0) + amount };
            }
            const nextShares = h.shares + addedShares;
            return {
              ...h,
              shares: nextShares,
              avgCost: nextShares > 0 ? h.costBasis / nextShares : 0,
            };
          }),
          transactions: [tx, ...s.transactions],
        }));
        get().showToast(
          mode === 'cash'
            ? `已记录现金分红 +¥${amount.toFixed(2)}（计入已实现收益）`
            : `已记录红利再投 +${addedShares.toFixed(2)} 份（总成本不变）`
        );
      },

      backfillProfitCalendar: async (calendarDateMode, onProgress) => {
        const mode = calendarDateMode || get().settings.calendarDateMode || 'fsrq';
        const holdings = get().holdings.filter((h) => /^\d{6}$/.test(h.fundCode));
        if (holdings.length === 0) return 0;

        const uniqueCodes = Array.from(new Set(holdings.map((h) => h.fundCode)));
        const navHistoryByCode: Record<string, Array<{ date: string; nav: number }>> = {
          ...(get().navHistoryByCode || {}),
        };

        let done = 0;
        const total = uniqueCodes.length;
        onProgress?.(0, total);

        for (let i = 0; i < uniqueCodes.length; i += 2) {
          const batch = uniqueCodes.slice(i, i + 2);
          await Promise.allSettled(
            batch.map(async (code) => {
              try {
                const pts = await fetchFundNavHistory(code, 90);
                if (pts.length >= 2) {
                  navHistoryByCode[code] = pts;
                }
              } finally {
                done += 1;
                onProgress?.(done, total);
              }
            })
          );
          if (i + 2 < uniqueCodes.length) {
            await new Promise((r) => setTimeout(r, 150));
          }
        }

        const records = buildDailyProfitCalendar({
          holdings: get().holdings,
          transactions: get().transactions,
          navHistoryByCode,
          calendarDateMode: mode,
        });

        set({
          navHistoryByCode,
          ...(records.length > 0 ? { dailyHistory: records } : {}),
        });
        if (records.length > 0) {
          get().showToast(`已基于官方历史 DWJZ 回填 ${records.length} 个交易日收益日历`);
        }
        return records.length;
      },

      deleteHolding: (holdingId) => {
        set((s) => ({
          holdings: s.holdings.filter((h) => h.id !== holdingId),
          transactions: s.transactions.filter((t) => t.holdingId !== holdingId),
          plans: s.plans.filter((p) => p.holdingId !== holdingId),
        }));
        get().showToast('已删除该持仓及关联流水', 'info');
      },

      confirmPendingTransaction: (txId, confirmNav, overrideShares) => {
        const tx = get().transactions.find((t) => t.id === txId);
        if (!tx || tx.status !== 'pending') return;
        const safeNav = confirmNav > 0 ? confirmNav : tx.nav;
        const calc = calculateBuyOrder(tx.amount, safeNav > 0 ? safeNav : 1, tx.feeRate);
        const confirmedShares =
          typeof overrideShares === 'number' && Number.isFinite(overrideShares) && overrideShares > 0
            ? overrideShares
            : calc.confirmedShares;
        const fee = calc.fee;
        const today = formatDateISO(new Date());

        set((s) => ({
          transactions: s.transactions.map((t) =>
            t.id === txId
              ? {
                  ...t,
                  status: 'confirmed',
                  confirmDate: today,
                  nav: safeNav,
                  fee,
                  shares: confirmedShares,
                  settledBy: 'manual',
                  needsReview: false,
                  reviewReason: undefined,
                  note: `${t.note ? t.note + ' · ' : ''}已确认${overrideShares ? '（核对实得份额）' : ''}`,
                }
              : t
          ),
          holdings: s.holdings.map((h) => {
            if (h.id !== tx.holdingId) return h;
            const nextShares = h.shares + confirmedShares;
            const nextCostBasis = h.costBasis + tx.amount;
            return {
              ...h,
              shares: nextShares,
              costBasis: nextCostBasis,
              avgCost: nextShares > 0 ? nextCostBasis / nextShares : 0,
              latestNav: safeNav > 0 ? safeNav : h.latestNav,
            };
          }),
        }));
        get().showToast(`在途份额已确认：+${confirmedShares.toFixed(2)} 份`);
      },

      resolveNeedsReviewOrder: (txId, confirmNav, confirmDate, overrideShares) => {
        const tx = get().transactions.find((t) => t.id === txId);
        if (!tx || tx.status !== 'pending') return;
        const safeNav = confirmNav > 0 ? confirmNav : tx.nav;
        const calc = calculateBuyOrder(tx.amount, safeNav > 0 ? safeNav : 1, tx.feeRate);
        const confirmedShares =
          typeof overrideShares === 'number' && Number.isFinite(overrideShares) && overrideShares > 0
            ? overrideShares
            : calc.confirmedShares;
        const resolvedDate = confirmDate || formatDateISO(new Date());

        set((s) => ({
          transactions: s.transactions.map((t) =>
            t.id === txId
              ? {
                  ...t,
                  status: 'confirmed',
                  confirmDate: resolvedDate,
                  nav: safeNav,
                  fee: calc.fee,
                  shares: confirmedShares,
                  settledBy: 'manual',
                  needsReview: false,
                  reviewReason: undefined,
                  note: `${t.note ? t.note + ' · ' : ''}按次一有效净值(${resolvedDate})确认`,
                }
              : t
          ),
          holdings: s.holdings.map((h) => {
            if (h.id !== tx.holdingId) return h;
            const nextShares = h.shares + confirmedShares;
            const nextCostBasis = h.costBasis + tx.amount;
            return {
              ...h,
              shares: nextShares,
              costBasis: nextCostBasis,
              avgCost: nextShares > 0 ? nextCostBasis / nextShares : 0,
            };
          }),
        }));
        get().showToast(`已按 ${resolvedDate} 净值确认：+${confirmedShares.toFixed(4)} 份`);
      },

      calibrateTransactionShares: (txId, actualShares) => {
        if (!Number.isFinite(actualShares) || actualShares <= 0) return;
        const tx = get().transactions.find((t) => t.id === txId);
        if (!tx || tx.status !== 'confirmed' || (tx.type !== 'buy' && tx.type !== 'dca')) return;
        const deltaShares = actualShares - tx.shares;

        set((s) => ({
          transactions: s.transactions.map((t) =>
            t.id === txId
              ? {
                  ...t,
                  shares: actualShares,
                  note: `${t.note ? t.note.replace(/ · 份额已校准.*$/, '') + ' · ' : ''}份额已校准(${actualShares.toFixed(4)}份)`,
                }
              : t
          ),
          holdings: s.holdings.map((h) => {
            if (h.id !== tx.holdingId) return h;
            const nextShares = Math.max(0, h.shares + deltaShares);
            return {
              ...h,
              shares: nextShares,
              avgCost: nextShares > 0 ? h.costBasis / nextShares : h.avgCost,
            };
          }),
        }));
        get().showToast(`已校准实得份额为 ${actualShares.toFixed(4)} 份`);
      },

      deleteTransaction: (txId) => {
        set((s) => ({ transactions: s.transactions.filter((t) => t.id !== txId) }));
        get().showToast('已移除流水记录', 'info');
      },

      importOcrItems: async (items, options) => {
        const overwriteExisting = options?.overwriteExisting ?? true;
        const onProgress = options?.onProgress;
        const selected = items.filter((it) => it.selected && it.marketValue > 0);
        if (selected.length === 0) return { importedCount: 0, skippedCount: 0 };
        const today = formatDateISO(new Date());

        // Step 1: Resolve official DWJZ for every unique 6-digit fund code (never default to nav = 1!)
        const navMap = new Map<
          string,
          { unitNav: number; prevUnitNav: number; navDate: string }
        >();
        const codesToFetch = Array.from(
          new Set(
            selected
              .map((it) => it.fundCode.trim())
              .filter((c) => /^\d{6}$/.test(c))
          )
        );

        // Reuse existing valid holding NAVs first? Prefer fresh official lsjz, fallback to existing holding > 0.
        if (codesToFetch.length > 0) {
          onProgress?.(`正在拉取 ${codesToFetch.length} 只基金官方单位净值 (DWJZ) 以反推份额...`);
          const settled = await Promise.allSettled(
            codesToFetch.map((code) => fetchOfficialFundNav(code))
          );
          settled.forEach((res, idx) => {
            const code = codesToFetch[idx];
            if (res.status === 'fulfilled' && res.value.unitNav > 0) {
              navMap.set(code, {
                unitNav: res.value.unitNav,
                prevUnitNav:
                  res.value.prevUnitNav > 0 ? res.value.prevUnitNav : res.value.unitNav,
                navDate: res.value.navDate,
              });
            }
          });
        }

        let importedCount = 0;
        const skippedNames: string[] = [];

        for (const item of selected) {
          const cleanCode = item.fundCode.trim();
          const hasValidCode = /^\d{6}$/.test(cleanCode);
          const account = get().addAccount(item.accountName || '支付宝');
          const preset = FUND_PRESETS.find((f) => f.code === cleanCode);
          const existingSameCode = hasValidCode
            ? get().holdings.find((h) => h.fundCode === cleanCode && h.latestNav > 0)
            : undefined;

          const official = navMap.get(cleanCode);
          const refNav =
            official?.unitNav ||
            (existingSameCode && existingSameCode.latestNav > 0 ? existingSameCode.latestNav : 0);

          // STRICT: Never default to nav = 1 (which would store yuan amount as shares!)
          if (!(refNav > 0)) {
            skippedNames.push(item.fundName);
            continue;
          }

          const prevNav =
            official?.prevUnitNav ||
            (existingSameCode && existingSameCode.yesterdayNav > 0
              ? existingSameCode.yesterdayNav
              : refNav);
          const navDate = official?.navDate || existingSameCode?.navDate || getLatestWeekdayISO();

          const marketType =
            item.marketType ||
            preset?.marketType ||
            inferMarketType(item.fundName, cleanCode);
          const benchmarkId =
            preset?.benchmarkId || inferBenchmarkId(item.fundName, marketType);

          // Strictly anchor full-precision accounting ledger from screenshot + official DWJZ
          const shares = item.marketValue / refNav;
          const costBasis = !item.profitMissing
            ? Math.max(0.0001, item.marketValue - item.holdingProfit)
            : item.marketValue;
          const avgCost =
            !item.profitMissing && shares > 0
              ? costBasis / shares
              : refNav;
          const realizedProfit =
            !item.profitMissing &&
            item.totalProfitHint !== null &&
            item.totalProfitHint !== undefined &&
            Number.isFinite(item.totalProfitHint)
              ? item.totalProfitHint - item.holdingProfit
              : 0;

          const code = hasValidCode ? cleanCode : `CUSTOM-${Math.floor(Math.random() * 9000 + 1000)}`;
          const normName = item.fundName.replace(/\s+/g, '').toUpperCase();

          const existing = overwriteExisting
            ? get().holdings.find(
                (h) =>
                  h.accountId === account.id &&
                  ((hasValidCode && h.fundCode === cleanCode) ||
                    h.fundName.replace(/\s+/g, '').toUpperCase() === normName)
              )
            : undefined;

          if (existing) {
            get().modifyHolding({
              holdingId: existing.id,
              fundCode: code,
              fundName: item.fundName,
              shares,
              avgCost,
              latestNav: refNav,
              yesterdayNav: prevNav,
              marketType,
              navDate,
            });
            set((s) => ({
              holdings: s.holdings.map((h) =>
                h.id === existing.id
                  ? {
                      ...h,
                      fundName: item.fundName,
                      fundCode: code,
                      costBasis,
                      realizedProfit,
                      navStatus: 'updated',
                      navSource: 'lsjz',
                      navUpdatedAt: `${navDate} 官方DWJZ`,
                    }
                  : h
              ),
            }));
          } else {
            const newId = `h-ocr-${code}-${account.id}-${Date.now()}-${Math.floor(Math.random() * 100)}`;
            set((s) => ({
              holdings: [
                ...s.holdings,
                {
                  id: newId,
                  fundCode: code,
                  fundName: item.fundName,
                  accountId: account.id,
                  marketType,
                  benchmarkId,
                  shares,
                  costBasis,
                  avgCost,
                  realizedProfit,
                  yesterdayNav: prevNav,
                  latestNav: refNav,
                  navDate,
                  navStatus: 'updated',
                  navSource: 'lsjz',
                  trackingBeta: preset?.trackingBeta ?? 0.95,
                  defaultFeeRate: preset?.defaultFeeRate ?? MARKET_META[marketType].defaultFeeRate,
                  purchaseLimitText: preset?.purchaseLimitText ?? '不限购',
                  lastDcaDate: today,
                  navUpdatedAt: `${navDate} 官方DWJZ`,
                },
              ],
              transactions: [
                {
                  id: `tx-ocr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                  holdingId: newId,
                  fundCode: code,
                  fundName: item.fundName,
                  accountId: account.id,
                  marketType,
                  type: 'init',
                  status: 'confirmed',
                  date: today,
                  confirmDate: getExpectedConfirmDate(today, marketType),
                  amount: costBasis,
                  fee: 0,
                  feeRate: 0,
                  nav: refNav,
                  shares,
                  note: `OCR批量导入（DWJZ ${refNav.toFixed(4)} 反推份额）`,
                },
                ...s.transactions,
              ],
            }));
          }
          importedCount += 1;
        }

        if (skippedNames.length > 0) {
          get().showToast(
            `已入库 ${importedCount} 只；${skippedNames.length} 只未获取到官方净值(DWJZ)已跳过：${skippedNames[0].slice(0, 12)}`,
            importedCount > 0 ? 'info' : 'error'
          );
        } else {
          get().showToast(`已按官方净值(DWJZ)反推份额，成功入库 ${importedCount} 只基金`);
        }
        return { importedCount, skippedCount: skippedNames.length };
      },

      addPlan: (params) => {
        const preset = FUND_PRESETS.find((f) => f.code === params.fundCode);
        const existing = get().holdings.find(
          (h) => h.fundCode === params.fundCode && h.accountId === params.accountId
        );
        const marketType =
          params.marketType || existing?.marketType || preset?.marketType || inferMarketType(params.fundName, params.fundCode);
        let holdingId = existing?.id;
        if (!holdingId) {
          holdingId = `h-${params.fundCode}-${params.accountId}-${Date.now()}`;
          const refNav = preset?.referenceNav ?? 0;
          const navDate = preset?.navDate || getLatestWeekdayISO();
          set((s) => ({
            holdings: [
              ...s.holdings,
              {
                id: holdingId!,
                fundCode: params.fundCode,
                fundName: params.fundName,
                accountId: params.accountId,
                marketType,
                benchmarkId: preset?.benchmarkId || inferBenchmarkId(params.fundName, marketType),
                shares: 0,
                costBasis: 0,
                avgCost: refNav,
                realizedProfit: 0,
                yesterdayNav: refNav,
                latestNav: refNav,
                navDate,
                navStatus: 'estimated',
                trackingBeta: preset?.trackingBeta ?? 0.96,
                defaultFeeRate: params.feeRate,
                purchaseLimitText: preset?.purchaseLimitText ?? '不限购',
                lastDcaDate: null,
                navUpdatedAt: `${navDate} 自动定投建仓`,
              },
            ],
          }));
        }

        const today = formatDateISO(new Date());
        const startDate = params.startDate || today;
        const active = params.active !== undefined ? params.active : true;
        const planId = `plan-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const plan: AutoInvestPlan = {
          id: planId,
          holdingId,
          fundCode: params.fundCode,
          fundName: params.fundName,
          accountId: params.accountId,
          marketType,
          frequency: params.frequency,
          dayOfWeek: params.dayOfWeek,
          dayOfMonth: params.dayOfMonth,
          amount: params.amount,
          feeRate: params.feeRate,
          active,
          startDate,
          lastExecutedDate: null,
          totalExecutedCount: 0,
          lastCheckInDate: null,
          totalCheckIns: 0,
        };
        set((s) => ({ plans: [plan, ...s.plans] }));
        if (active && startDate <= today) {
          get().runAutoDcaPlans(today);
        }
        get().showToast(`已创建「${params.fundName}」自动定投计划`);
        return planId;
      },

      updatePlan: (planId, patch) => {
        set((s) => ({
          plans: s.plans.map((p) => (p.id === planId ? { ...p, ...patch } : p)),
        }));
        get().showToast('自动定投计划已更新（仅影响后续交易日）');
      },

      runAutoDcaPlans: (todayOverride, options) => {
        const todayStr = todayOverride || formatDateISO(new Date());
        const activePlans = get().plans.filter((p) => p.active);
        if (activePlans.length === 0) return 0;

        const existingKeys = new Set(
          get()
            .transactions.map((t) => t.idempotencyKey)
            .filter((k): k is string => Boolean(k))
        );

        const newTxs: Transaction[] = [];
        const planUpdates = new Map<string, { lastExecutedDate: string; addedCount: number }>();

        for (const plan of activePlans) {
          const dueDates = getDueAutoDcaDates(plan, todayStr);
          if (dueDates.length === 0) continue;

          const mt = plan.marketType || inferMarketType(plan.fundName, plan.fundCode);
          let latestExec = plan.lastExecutedDate || plan.lastCheckInDate || '';
          let addedCount = 0;

          for (const tradeDate of dueDates) {
            const idempotencyKey = buildAutoDcaIdempotencyKey(plan.id, tradeDate);
            if (existingKeys.has(idempotencyKey)) {
              if (tradeDate > latestExec) latestExec = tradeDate;
              continue;
            }
            existingKeys.add(idempotencyKey);

            const orderTime = `${tradeDate} 14:30`;
            const schedule = computeOrderSchedule(orderTime, mt);
            const fee = roundTo(plan.amount - plan.amount / (1 + Math.max(0, plan.feeRate)), 4);

            newTxs.push({
              id: `tx-dca-${plan.id}-${tradeDate}`,
              holdingId: plan.holdingId,
              fundCode: plan.fundCode,
              fundName: plan.fundName,
              accountId: plan.accountId,
              marketType: mt,
              type: 'dca',
              status: 'pending',
              date: tradeDate,
              orderTime,
              targetNavDate: tradeDate,
              expectedConfirmDate: schedule.expectedConfirmDate,
              confirmDate: schedule.expectedConfirmDate,
              amount: plan.amount,
              fee,
              feeRate: plan.feeRate,
              nav: 0,
              shares: 0,
              source: 'auto_dca',
              idempotencyKey,
              autoConfirm: true,
              note: `自动定投（预计 ${schedule.expectedConfirmDate.slice(5)} 确认）`,
            });

            if (tradeDate > latestExec) latestExec = tradeDate;
            addedCount += 1;
          }

          if (addedCount > 0 || (latestExec && latestExec !== plan.lastExecutedDate)) {
            planUpdates.set(plan.id, {
              lastExecutedDate: latestExec || plan.lastExecutedDate || todayStr,
              addedCount,
            });
          }
        }

        if (newTxs.length === 0 && planUpdates.size === 0) return 0;

        set((s) => ({
          transactions: newTxs.length > 0 ? [...newTxs.reverse(), ...s.transactions] : s.transactions,
          plans: s.plans.map((p) => {
            const upd = planUpdates.get(p.id);
            if (!upd) return p;
            return {
              ...p,
              lastExecutedDate: upd.lastExecutedDate,
              totalExecutedCount: (p.totalExecutedCount ?? p.totalCheckIns ?? 0) + upd.addedCount,
              lastCheckInDate: upd.lastExecutedDate,
              totalCheckIns: (p.totalCheckIns ?? 0) + upd.addedCount,
            };
          }),
          holdings: s.holdings.map((h) => {
            const relatedPlan = activePlans.find((p) => p.holdingId === h.id && planUpdates.has(p.id));
            if (!relatedPlan) return h;
            const upd = planUpdates.get(relatedPlan.id)!;
            return { ...h, lastDcaDate: upd.lastExecutedDate };
          }),
        }));

        if (newTxs.length > 0 && !options?.skipNavSync) {
          void get().refreshOfficialNavs();
        }
        return newTxs.length;
      },

      togglePlanActive: (planId) =>
        set((s) => ({
          plans: s.plans.map((p) => (p.id === planId ? { ...p, active: !p.active } : p)),
        })),

      deletePlan: (planId) => {
        set((s) => ({ plans: s.plans.filter((p) => p.id !== planId) }));
        get().showToast('定投计划已删除', 'info');
      },

      checkInPlan: (planId, asPending = true) => {
        const plan = get().plans.find((p) => p.id === planId);
        if (!plan) return;
        const holding = get().holdings.find((h) => h.id === plan.holdingId);
        const today = formatDateISO(new Date());
        const estChg = holding ? calculateHoldingEstimatedChange(holding, get().market) : 0;
        const estNav = holding ? holding.yesterdayNav * (1 + estChg) : 1;
        const mt = plan.marketType || holding?.marketType || inferMarketType(plan.fundName, plan.fundCode);

        get().addHoldingOrBuy({
          fundCode: plan.fundCode,
          fundName: plan.fundName,
          accountId: plan.accountId,
          marketType: mt,
          amount: plan.amount,
          nav: estNav,
          feeRate: plan.feeRate,
          date: today,
          type: 'dca',
          status: asPending ? 'pending' : 'confirmed',
          note: asPending
            ? `定投打卡（${MARKET_META[mt].confirmRuleText}）`
            : '定投打卡（已确认）',
        });

        set((s) => ({
          plans: s.plans.map((p) =>
            p.id === planId ? { ...p, lastCheckInDate: today, totalCheckIns: p.totalCheckIns + 1 } : p
          ),
        }));
      },

      buildExportPayload: () => {
        const s = get();
        return {
          version: 2,
          exportedAt: new Date().toISOString(),
          accounts: s.accounts,
          holdings: s.holdings,
          watchlist: s.watchlist,
          transactions: s.transactions,
          plans: s.plans,
          market: s.market,
          dailyHistory: s.dailyHistory,
          settings: s.settings,
        };
      },

      importBackupPayload: (payload) => {
        if (!payload || !Array.isArray(payload.holdings) || !Array.isArray(payload.accounts)) {
          get().showToast('备份文件格式不正确', 'error');
          return false;
        }
        set({
          accounts: payload.accounts,
          holdings: payload.holdings.map((h) => ensureHoldingFields(h)),
          watchlist: Array.isArray(payload.watchlist) ? payload.watchlist : [],
          transactions: Array.isArray(payload.transactions)
            ? payload.transactions.map((t) => ({
                ...t,
                marketType: t.marketType || inferMarketType(t.fundName, t.fundCode),
              }))
            : [],
          plans: Array.isArray(payload.plans)
            ? payload.plans.map((p) => ({
                ...p,
                marketType: p.marketType || inferMarketType(p.fundName, p.fundCode),
              }))
            : [],
          market: payload.market
            ? {
                ...payload.market,
                indices:
                  Array.isArray(payload.market.indices) && payload.market.indices.length > 0
                    ? payload.market.indices.filter(
                        (idx) =>
                          idx &&
                          (idx.source === 'eastmoney' || idx.source === 'tencent' || idx.source === 'sina') &&
                          Number.isFinite(idx.prevClose) &&
                          idx.prevClose > 0
                      )
                    : [],
              }
            : get().market,
          dailyHistory: Array.isArray(payload.dailyHistory) ? payload.dailyHistory : [],
          settings: payload.settings ? { ...get().settings, ...payload.settings } : get().settings,
          activeAccountId: 'all',
        });
        get().showToast('数据备份已恢复成功');
        return true;
      },

      clearAllData: (options) => {
        const resetSettings = Boolean(options?.resetSettings);
        // Clean legacy persisted keys too
        try {
          ['multi-asset-fund-bao-store-v1', 'multi-asset-fund-bao-store-v2', 'multi-asset-fund-bao-store-v3'].forEach(
            (k) => localStorage.removeItem(k)
          );
          if (resetSettings) {
            localStorage.removeItem('multi-asset-fund-bao-store-v4');
          }
        } catch {
          // Ignore storage errors silently
        }

        set((s) => ({
          accounts: resetSettings ? DEFAULT_ACCOUNTS.map((a) => ({ ...a })) : s.accounts,
          holdings: [],
          watchlist: [],
          transactions: [],
          plans: [],
          dailyHistory: [],
          market: { ...EMPTY_MARKET },
          marketError: null,
          navError: null,
          failedNavCodes: [],
          navSyncTimestamps: {},
          navHistoryByCode: {},
          debugLogs: [],
          settings: resetSettings ? { ...DEFAULT_SETTINGS } : s.settings,
          activeAccountId: 'all',
        }));

        get().showToast(
          resetSettings
            ? '已恢复出厂设置，全部本地数据与接口配置已清空'
            : '已清空账本与缓存数据（已保留 API Key 等设置）',
          'info'
        );
      },
    }),
    {
      name: 'multi-asset-fund-bao-store-v4',
      version: 4,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        accounts: state.accounts,
        holdings: state.holdings,
        watchlist: state.watchlist,
        transactions: state.transactions,
        plans: state.plans,
        navSyncTimestamps: state.navSyncTimestamps,
        navHistoryByCode: state.navHistoryByCode,
        market: {
          ...state.market,
          debugLogs: [],
        },
        dailyHistory: state.dailyHistory,
        settings: state.settings,
      }),
      migrate: (persistedState: unknown) => {
        const s = (persistedState || {}) as Partial<FundStoreState>;
        const holdings = Array.isArray(s.holdings) ? s.holdings.map((h) => ensureHoldingFields(h)) : [];
        const watchlist = Array.isArray(s.watchlist) ? s.watchlist : [];
        const validIndices = Array.isArray(s.market?.indices)
          ? s.market.indices.filter(
              (idx) =>
                idx &&
                (idx.source === 'eastmoney' || idx.source === 'tencent' || idx.source === 'sina') &&
                Number.isFinite(idx.prevClose) &&
                idx.prevClose > 0 &&
                Boolean(idx.statusLabel)
            )
          : [];
        const market =
          validIndices.length > 0 && s.market
            ? { ...s.market, indices: validIndices, debugLogs: [] }
            : { ...EMPTY_MARKET };
        return {
          ...s,
          holdings,
          watchlist,
          market,
        };
      },
    }
  )
);
