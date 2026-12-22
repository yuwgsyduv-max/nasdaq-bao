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
  calculateBuyOrder,
  calculateHoldingEstimatedChange,
  calculateSellOrder,
  formatDateISO,
  roundTo,
} from '../utils/finance';
import {
  createDemoDataset,
  DEFAULT_CORE_INDICES,
  DEFAULT_WATCHLIST,
  FUND_PRESETS,
} from '../utils/demoData';
import {
  fetchFundNavQuote,
  fetchLatestMarketSnapshot,
  getLatestWeekdayISO,
  type FundSearchResult,
} from '../services/marketApi';
import { formatShortTime } from '../utils/format';
import { getExpectedConfirmDate, inferBenchmarkId, inferMarketType, MARKET_META } from '../utils/marketRules';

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
  refreshValuation: () => Promise<void>;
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
    type: TxType;
    status: TxStatus;
    trackingBeta?: number;
    purchaseLimitText?: string;
    note?: string;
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
    shares: number;
    avgCost: number;
    latestNav: number;
    yesterdayNav?: number;
    marketType?: MarketType;
    navDate?: string;
    purchaseLimitText?: string;
    defaultFeeRate?: number;
  }) => void;
  deleteHolding: (holdingId: string) => void;
  confirmPendingTransaction: (txId: string, confirmNav: number) => void;
  deleteTransaction: (txId: string) => void;

  // OCR Batch Import
  importOcrItems: (items: OcrParsedItem[]) => number;

  // Plans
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
  }) => void;
  togglePlanActive: (planId: string) => void;
  deletePlan: (planId: string) => void;
  checkInPlan: (planId: string, asPending?: boolean) => void;

  // Backup & Reset
  buildExportPayload: () => ExportPayload;
  importBackupPayload: (payload: ExportPayload) => boolean;
  resetDemoData: () => void;
  clearAllData: () => void;
}

const ACCOUNT_COLORS = ['#1677FF', '#FF6B00', '#07C160', '#7C3AED', '#E11D48', '#0891B2'];
const initialDemo = createDemoDataset();

function ensureHoldingFields(h: Partial<Holding> & Pick<Holding, 'id' | 'fundCode' | 'fundName' | 'accountId'>): Holding {
  const preset = FUND_PRESETS.find((f) => f.code === h.fundCode);
  const marketType = h.marketType || preset?.marketType || inferMarketType(h.fundName, h.fundCode);
  const benchmarkId = h.benchmarkId || preset?.benchmarkId || inferBenchmarkId(h.fundName, marketType);
  const fallbackNavDate = preset?.navDate || getLatestWeekdayISO();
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
    yesterdayNav: h.yesterdayNav ?? preset?.referenceNav ?? 1,
    latestNav: h.latestNav ?? preset?.referenceNav ?? 1,
    navDate: h.navDate || fallbackNavDate,
    navStatus: h.navStatus || 'estimated',
    trackingBeta: h.trackingBeta ?? preset?.trackingBeta ?? 0.96,
    defaultFeeRate: h.defaultFeeRate ?? preset?.defaultFeeRate ?? MARKET_META[marketType].defaultFeeRate,
    purchaseLimitText: h.purchaseLimitText ?? preset?.purchaseLimitText ?? '不限购',
    lastDcaDate: h.lastDcaDate ?? null,
    navUpdatedAt: h.navUpdatedAt ?? `${h.navDate || fallbackNavDate}`,
  };
}

export const useFundStore = create<FundStoreState>()(
  persist(
    (set, get) => ({
      accounts: initialDemo.accounts,
      holdings: initialDemo.holdings,
      watchlist: initialDemo.watchlist,
      transactions: initialDemo.transactions,
      plans: initialDemo.plans,
      market: initialDemo.market,
      dailyHistory: initialDemo.dailyHistory,
      settings: {
        theme: 'light',
        colorScheme: 'cn',
        hideAmount: false,
      },

      activeTab: 'holdings',
      activeAccountId: 'all',
      isRefreshing: false,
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
        };
        set((s) => ({ watchlist: [entry, ...s.watchlist] }));
        get().showToast(`已添加自选「${item.shortName}」`);
        // Try silent live quote enrichment via Eastmoney JSONP
        void get().refreshWatchlistItem(item.code);
      },

      removeFromWatchlist: (code) => {
        set((s) => ({ watchlist: s.watchlist.filter((w) => w.code !== code) }));
        get().showToast('已移出自选', 'info');
      },

      refreshWatchlistItem: async (code) => {
        const quote = await fetchFundNavQuote(code);
        if (!quote) return;
        set((s) => ({
          watchlist: s.watchlist.map((w) =>
            w.code === code
              ? { ...w, unitNav: quote.unitNav, navDate: quote.navDate, dailyChangePct: quote.dailyChangePct }
              : w
          ),
        }));
      },

      refreshValuation: async () => {
        if (get().isRefreshing) return;
        set({ isRefreshing: true });
        try {
          const next = await fetchLatestMarketSnapshot(get().market);
          set({ market: next, isRefreshing: false });
          get().showToast(`全市场行情已刷新 (${next.lastUpdated})`, 'info');
        } catch {
          set({ isRefreshing: false });
          get().showToast('刷新失败，请稍后重试', 'error');
        }
      },

      updateMarketManual: (patch) => {
        set((s) => {
          const nextNdxChange = patch.ndxChangePct ?? s.market.ndxChangePct;
          const nextNdxPrice =
            patch.ndxPrice ??
            (patch.ndxChangePct !== undefined
              ? roundTo((s.market.ndxPrice / (1 + s.market.ndxChangePct)) * (1 + nextNdxChange), 2)
              : s.market.ndxPrice);
          const nextFxChange = patch.usdCnhChangePct ?? s.market.usdCnhChangePct;
          const nextFxPrice =
            patch.usdCnhPrice ??
            (patch.usdCnhChangePct !== undefined
              ? roundTo((s.market.usdCnhPrice / (1 + s.market.usdCnhChangePct)) * (1 + nextFxChange), 4)
              : s.market.usdCnhPrice);

          const nextIndices = (s.market.indices || DEFAULT_CORE_INDICES).map((idx) => {
            if (idx.id === 'ndx') {
              return { ...idx, price: nextNdxPrice, allTimeHigh: Math.max(idx.allTimeHigh, nextNdxPrice), changePct: nextNdxChange };
            }
            if (idx.id === 'usdcnh') {
              return { ...idx, price: nextFxPrice, changePct: nextFxChange };
            }
            return idx;
          });

          return {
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
            holdings: s.holdings.map((h) => ({ ...h, navStatus: 'estimated' })),
          };
        });
        get().showToast('已更新行情并重算全资产实时估值');
      },

      updateIndexManual: (id, changePct) => {
        set((s) => {
          const nextIndices = (s.market.indices || DEFAULT_CORE_INDICES).map((idx) => {
            if (idx.id !== id) return idx;
            const prevPrice = idx.price / (1 + idx.changePct || 1);
            const dec = id === 'usdcnh' ? 4 : id === 'bond' ? 3 : 2;
            const price = roundTo(prevPrice * (1 + changePct), dec);
            return { ...idx, changePct, price, allTimeHigh: Math.max(idx.allTimeHigh, price) };
          });
          const ndx = nextIndices.find((i) => i.id === 'ndx');
          const fx = nextIndices.find((i) => i.id === 'usdcnh');
          return {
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
            holdings: s.holdings.map((h) => ({ ...h, navStatus: 'estimated' })),
          };
        });
        get().showToast('已校准指数涨跌并重算相关基金估值');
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
        const safeNav = params.nav > 0 ? params.nav : preset?.referenceNav ?? 1;
        const { fee, confirmedShares } = calculateBuyOrder(params.amount, safeNav, params.feeRate);
        const expectedConfirmDate = getExpectedConfirmDate(params.date, marketType);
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
          confirmDate: expectedConfirmDate,
          amount: roundTo(params.amount, 2),
          fee,
          feeRate: params.feeRate,
          nav: roundTo(safeNav, 4),
          shares: params.status === 'confirmed' ? confirmedShares : 0,
          note:
            params.note ||
            (params.status === 'pending'
              ? `在途（预计 ${expectedConfirmDate} 确认）`
              : params.type === 'dca'
                ? '定投打卡'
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
              const nextShares = roundTo(h.shares + confirmedShares, 4);
              const nextCostBasis = roundTo(h.costBasis + params.amount, 2);
              return {
                ...h,
                shares: nextShares,
                costBasis: nextCostBasis,
                avgCost: nextShares > 0 ? roundTo(nextCostBasis / nextShares, 4) : 0,
                lastDcaDate: params.type === 'dca' ? params.date : h.lastDcaDate,
              };
            });
          } else {
            const initShares = params.status === 'confirmed' ? confirmedShares : 0;
            const initCost = params.status === 'confirmed' ? roundTo(params.amount, 2) : 0;
            nextHoldings.push({
              id: holdingId,
              fundCode: params.fundCode,
              fundName: params.fundName,
              accountId: params.accountId,
              marketType,
              benchmarkId,
              shares: initShares,
              costBasis: initCost,
              avgCost: initShares > 0 ? roundTo(initCost / initShares, 4) : roundTo(safeNav, 4),
              realizedProfit: 0,
              yesterdayNav: roundTo(safeNav, 4),
              latestNav: roundTo(safeNav, 4),
              navDate,
              navStatus: 'estimated',
              trackingBeta: params.trackingBeta ?? preset?.trackingBeta ?? 0.96,
              defaultFeeRate: params.feeRate ?? preset?.defaultFeeRate ?? MARKET_META[marketType].defaultFeeRate,
              purchaseLimitText: params.purchaseLimitText ?? preset?.purchaseLimitText ?? '不限购',
              lastDcaDate: params.type === 'dca' ? params.date : null,
              navUpdatedAt: `${navDate} ${MARKET_META[marketType].confirmRuleText}`,
            });
          }
          return { holdings: nextHoldings, transactions: [newTx, ...s.transactions] };
        });

        get().showToast(
          params.status === 'pending'
            ? `已记在途 ¥${params.amount.toFixed(0)}（${MARKET_META[marketType].confirmRuleText}）`
            : `已确认 ${confirmedShares.toFixed(2)} 份`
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

      modifyHolding: ({ holdingId, shares, avgCost, latestNav, yesterdayNav, marketType, navDate, purchaseLimitText, defaultFeeRate }) => {
        const safeShares = Math.max(0, roundTo(shares, 4));
        const safeAvg = Math.max(0, roundTo(avgCost, 4));
        const safeNav = Math.max(0.0001, roundTo(latestNav, 4));
        const safeCostBasis = roundTo(safeShares * safeAvg, 2);

        set((s) => ({
          holdings: s.holdings.map((h) =>
            h.id === holdingId
              ? {
                  ...h,
                  shares: safeShares,
                  avgCost: safeAvg,
                  costBasis: safeCostBasis,
                  latestNav: safeNav,
                  yesterdayNav: yesterdayNav && yesterdayNav > 0 ? roundTo(yesterdayNav, 4) : h.yesterdayNav,
                  marketType: marketType ?? h.marketType,
                  navDate: navDate ?? h.navDate,
                  purchaseLimitText: purchaseLimitText ?? h.purchaseLimitText,
                  defaultFeeRate: defaultFeeRate ?? h.defaultFeeRate,
                }
              : h
          ),
        }));
        get().showToast('持仓信息已更新');
      },

      deleteHolding: (holdingId) => {
        set((s) => ({
          holdings: s.holdings.filter((h) => h.id !== holdingId),
          transactions: s.transactions.filter((t) => t.holdingId !== holdingId),
          plans: s.plans.filter((p) => p.holdingId !== holdingId),
        }));
        get().showToast('已删除该持仓及关联流水', 'info');
      },

      confirmPendingTransaction: (txId, confirmNav) => {
        const tx = get().transactions.find((t) => t.id === txId);
        if (!tx || tx.status !== 'pending') return;
        const safeNav = confirmNav > 0 ? confirmNav : tx.nav;
        const { fee, confirmedShares } = calculateBuyOrder(tx.amount, safeNav, tx.feeRate);
        const today = formatDateISO(new Date());

        set((s) => ({
          transactions: s.transactions.map((t) =>
            t.id === txId
              ? {
                  ...t,
                  status: 'confirmed',
                  confirmDate: today,
                  nav: roundTo(safeNav, 4),
                  fee,
                  shares: confirmedShares,
                  note: `${t.note ? t.note + ' · ' : ''}已确认`,
                }
              : t
          ),
          holdings: s.holdings.map((h) => {
            if (h.id !== tx.holdingId) return h;
            const nextShares = roundTo(h.shares + confirmedShares, 4);
            const nextCostBasis = roundTo(h.costBasis + tx.amount, 2);
            return {
              ...h,
              shares: nextShares,
              costBasis: nextCostBasis,
              avgCost: nextShares > 0 ? roundTo(nextCostBasis / nextShares, 4) : 0,
              latestNav: roundTo(safeNav, 4),
            };
          }),
        }));
        get().showToast(`在途份额已确认：+${confirmedShares.toFixed(2)} 份`);
      },

      deleteTransaction: (txId) => {
        set((s) => ({ transactions: s.transactions.filter((t) => t.id !== txId) }));
        get().showToast('已移除流水记录', 'info');
      },

      importOcrItems: (items) => {
        const selected = items.filter((it) => it.selected && it.marketValue > 0);
        if (selected.length === 0) return 0;
        const today = formatDateISO(new Date());

        selected.forEach((item) => {
          const account = get().addAccount(item.accountName || '支付宝');
          const preset = FUND_PRESETS.find((f) => f.code === item.fundCode);
          const marketType = item.marketType || preset?.marketType || inferMarketType(item.fundName, item.fundCode);
          const benchmarkId = preset?.benchmarkId || inferBenchmarkId(item.fundName, marketType);
          const refNav = preset?.referenceNav ?? 1.5;
          const navDate = preset?.navDate || getLatestWeekdayISO();
          const costBasis = Math.max(0.01, roundTo(item.marketValue - item.holdingProfit, 2));
          const shares = roundTo(item.marketValue / refNav, 4);
          const avgCost = shares > 0 ? roundTo(costBasis / shares, 4) : refNav;
          const code = item.fundCode || `CUSTOM-${Math.floor(Math.random() * 9000 + 1000)}`;

          const existing = get().holdings.find(
            (h) => h.fundCode === code && h.accountId === account.id
          );
          if (existing) {
            get().modifyHolding({
              holdingId: existing.id,
              shares,
              avgCost,
              latestNav: refNav,
              yesterdayNav: refNav,
              marketType,
              navDate,
            });
          } else {
            const newId = `h-ocr-${code}-${account.id}-${Date.now()}`;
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
                  realizedProfit: 0,
                  yesterdayNav: refNav,
                  latestNav: refNav,
                  navDate,
                  navStatus: 'estimated',
                  trackingBeta: preset?.trackingBeta ?? 0.95,
                  defaultFeeRate: preset?.defaultFeeRate ?? MARKET_META[marketType].defaultFeeRate,
                  purchaseLimitText: preset?.purchaseLimitText ?? '不限购',
                  lastDcaDate: today,
                  navUpdatedAt: `${navDate} OCR导入`,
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
                  note: 'OCR批量导入持仓',
                },
                ...s.transactions,
              ],
            }));
          }
        });

        get().showToast(`成功批量导入 ${selected.length} 只多资产基金`);
        return selected.length;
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
          const refNav = preset?.referenceNav ?? 1;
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
                navUpdatedAt: `${navDate} 定投建仓`,
              },
            ],
          }));
        }

        const plan: AutoInvestPlan = {
          id: `plan-${Date.now()}`,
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
          active: true,
          lastCheckInDate: null,
          totalCheckIns: 0,
        };
        set((s) => ({ plans: [plan, ...s.plans] }));
        get().showToast(`已添加「${params.fundName}」定投计划`);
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
          watchlist: Array.isArray(payload.watchlist) ? payload.watchlist : DEFAULT_WATCHLIST,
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
                    ? payload.market.indices
                    : DEFAULT_CORE_INDICES,
              }
            : get().market,
          dailyHistory: Array.isArray(payload.dailyHistory) ? payload.dailyHistory : [],
          settings: payload.settings ? { ...get().settings, ...payload.settings } : get().settings,
          activeAccountId: 'all',
        });
        get().showToast('数据备份已恢复成功');
        return true;
      },

      resetDemoData: () => {
        const fresh = createDemoDataset();
        set({
          accounts: fresh.accounts,
          holdings: fresh.holdings,
          watchlist: fresh.watchlist,
          transactions: fresh.transactions,
          plans: fresh.plans,
          market: fresh.market,
          dailyHistory: fresh.dailyHistory,
          activeAccountId: 'all',
        });
        get().showToast('已重置为多资产 4 个月演示数据');
      },

      clearAllData: () => {
        set({ holdings: [], transactions: [], plans: [], dailyHistory: [], activeAccountId: 'all' });
        get().showToast('已清空所有持仓与流水数据', 'info');
      },
    }),
    {
      name: 'multi-asset-fund-bao-store-v2',
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        accounts: state.accounts,
        holdings: state.holdings,
        watchlist: state.watchlist,
        transactions: state.transactions,
        plans: state.plans,
        market: state.market,
        dailyHistory: state.dailyHistory,
        settings: state.settings,
      }),
      migrate: (persistedState: unknown) => {
        const s = (persistedState || {}) as Partial<FundStoreState>;
        const holdings = Array.isArray(s.holdings) ? s.holdings.map((h) => ensureHoldingFields(h)) : initialDemo.holdings;
        const watchlist = Array.isArray(s.watchlist) && s.watchlist.length > 0 ? s.watchlist : DEFAULT_WATCHLIST;
        const market = s.market
          ? {
              ...s.market,
              indices: Array.isArray(s.market.indices) && s.market.indices.length > 0 ? s.market.indices : DEFAULT_CORE_INDICES,
            }
          : initialDemo.market;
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
