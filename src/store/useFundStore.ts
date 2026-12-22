import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type {
  Account,
  AppSettings,
  AutoInvestPlan,
  DailyHistoryRecord,
  ExportPayload,
  Holding,
  MarketSnapshot,
  OcrParsedItem,
  PlanFrequency,
  TabId,
  Transaction,
  TxStatus,
  TxType,
} from '../types';
import {
  calculateBuyOrder,
  calculateQdiiEstimatedChange,
  calculateSellOrder,
  formatDateISO,
  roundTo,
} from '../utils/finance';
import { createDemoDataset, FUND_PRESETS } from '../utils/demoData';
import { fetchLatestMarketSnapshot } from '../services/marketApi';
import { formatShortTime } from '../utils/format';

interface ToastState {
  message: string;
  type: 'success' | 'info' | 'error';
  id: number;
}

interface FundStoreState {
  accounts: Account[];
  holdings: Holding[];
  transactions: Transaction[];
  plans: AutoInvestPlan[];
  market: MarketSnapshot;
  dailyHistory: DailyHistoryRecord[];
  settings: AppSettings;

  // Ephemeral UI state (excluded from persistence)
  activeTab: TabId;
  activeAccountId: string; // 'all' | account.id
  isRefreshing: boolean;
  toast: ToastState | null;

  // Navigation & UI actions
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

  // Market & Refresh
  refreshValuation: () => Promise<void>;
  updateMarketManual: (patch: Partial<Pick<MarketSnapshot, 'ndxChangePct' | 'ndxFuturesChangePct' | 'usdCnhChangePct' | 'ndxPrice' | 'usdCnhPrice'>>) => void;
  settleOfficialNav: (params: { holdingId: string; todayNav: number; date?: string }) => void;
  settleAllOfficialByMarket: (date?: string) => void;

  // Holdings & Transactions
  addHoldingOrBuy: (params: {
    fundCode: string;
    fundName: string;
    accountId: string;
    amount: number;
    nav: number;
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
    purchaseLimitText?: string;
    defaultFeeRate?: number;
  }) => void;
  deleteHolding: (holdingId: string) => void;
  confirmPendingTransaction: (txId: string, confirmNav: number) => void;
  deleteTransaction: (txId: string) => void;

  // OCR Batch Import
  importOcrItems: (items: OcrParsedItem[]) => number;

  // Auto-Invest Plans
  addPlan: (params: {
    fundCode: string;
    fundName: string;
    accountId: string;
    frequency: PlanFrequency;
    dayOfWeek?: number;
    dayOfMonth?: number;
    amount: number;
    feeRate: number;
  }) => void;
  togglePlanActive: (planId: string) => void;
  deletePlan: (planId: string) => void;
  checkInPlan: (planId: string, asPending?: boolean) => void;

  // Data Backup & Reset
  buildExportPayload: () => ExportPayload;
  importBackupPayload: (payload: ExportPayload) => boolean;
  resetDemoData: () => void;
  clearAllData: () => void;
}

const ACCOUNT_COLORS = ['#1677FF', '#FF6B00', '#07C160', '#7C3AED', '#E11D48', '#0891B2'];

const initialDemo = createDemoDataset();

export const useFundStore = create<FundStoreState>()(
  persist(
    (set, get) => ({
      accounts: initialDemo.accounts,
      holdings: initialDemo.holdings,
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
          if (get().toast?.id === id) {
            set({ toast: null });
          }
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
      updateSettings: (patch) =>
        set((s) => ({ settings: { ...s.settings, ...patch } })),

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
        const hasHoldings = get().holdings.some((h) => h.accountId === id);
        if (hasHoldings) {
          get().showToast('该账户下仍有持仓，请先清理后再删除', 'error');
          return;
        }
        set((s) => ({
          accounts: s.accounts.filter((a) => a.id !== id),
          activeAccountId: s.activeAccountId === id ? 'all' : s.activeAccountId,
        }));
        get().showToast('账户已删除', 'info');
      },

      refreshValuation: async () => {
        if (get().isRefreshing) return;
        set({ isRefreshing: true });
        try {
          const next = await fetchLatestMarketSnapshot(get().market);
          set({ market: next, isRefreshing: false });
          get().showToast(`估值已刷新 (${next.lastUpdated})`, 'info');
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

          return {
            market: {
              ...s.market,
              ndxPrice: nextNdxPrice,
              ndxAllTimeHigh: Math.max(s.market.ndxAllTimeHigh, nextNdxPrice),
              ndxChangePct: nextNdxChange,
              ndxFuturesChangePct: patch.ndxFuturesChangePct ?? s.market.ndxFuturesChangePct,
              usdCnhPrice: nextFxPrice,
              usdCnhChangePct: nextFxChange,
              lastUpdated: formatShortTime(),
              dataSource: 'manual',
            },
            // Re-enable live estimation preview when user manually calibrates intraday moves
            holdings: s.holdings.map((h) => ({ ...h, navStatus: 'estimated' })),
          };
        });
        get().showToast('已更新行情并重算全站实时估值');
      },

      settleOfficialNav: ({ holdingId, todayNav, date }) => {
        if (todayNav <= 0 || !Number.isFinite(todayNav)) {
          get().showToast('请输入有效的官方净值', 'error');
          return;
        }
        const recordDate = date || formatDateISO(new Date());
        set((s) => {
          const updatedHoldings = s.holdings.map((h) => {
            if (h.id !== holdingId) return h;
            return {
              ...h,
              latestNav: roundTo(todayNav, 4),
              navStatus: 'updated' as const,
              navUpdatedAt: `${recordDate} 官方更新`,
            };
          });

          // Upsert today's record into dailyHistory
          const breakdowns = updatedHoldings
            .filter((h) => h.shares > 0)
            .map((h) => {
              const estChg = calculateQdiiEstimatedChange(
                s.market.ndxChangePct,
                s.market.usdCnhChangePct,
                h.trackingBeta
              );
              const navToUse = h.navStatus === 'updated' ? h.latestNav : h.yesterdayNav * (1 + estChg);
              const profit = roundTo(h.shares * (navToUse - h.yesterdayNav), 2);
              const changePct = h.yesterdayNav > 0 ? (navToUse - h.yesterdayNav) / h.yesterdayNav : 0;
              return {
                holdingId: h.id,
                fundCode: h.fundCode,
                fundName: h.fundName,
                accountId: h.accountId,
                profit,
                changePct,
              };
            });

          const totalMv = roundTo(
            updatedHoldings.reduce((acc, h) => {
              const estChg = calculateQdiiEstimatedChange(
                s.market.ndxChangePct,
                s.market.usdCnhChangePct,
                h.trackingBeta
              );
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

          return {
            holdings: updatedHoldings,
            dailyHistory: nextHistory,
          };
        });
        get().showToast('官方净值已更新并记入每日收益');
      },

      settleAllOfficialByMarket: (date) => {
        const recordDate = date || formatDateISO(new Date());
        set((s) => {
          const updatedHoldings = s.holdings.map((h) => {
            const estChg = calculateQdiiEstimatedChange(
              s.market.ndxChangePct,
              s.market.usdCnhChangePct,
              h.trackingBeta
            );
            const settledNav = roundTo(h.yesterdayNav * (1 + estChg), 4);
            return {
              ...h,
              latestNav: settledNav,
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
        get().showToast(`已将 ${recordDate} 收益全部结算写入历史`);
      },

      addHoldingOrBuy: (params) => {
        const {
          fundCode,
          fundName,
          accountId,
          amount,
          nav,
          feeRate,
          date,
          type,
          status,
          trackingBeta,
          purchaseLimitText,
          note,
        } = params;

        const preset = FUND_PRESETS.find((f) => f.code === fundCode);
        const existing = get().holdings.find(
          (h) => h.fundCode === fundCode && h.accountId === accountId
        );

        const holdingId = existing ? existing.id : `h-${fundCode}-${accountId}-${Date.now()}`;
        const safeNav = nav > 0 ? nav : preset?.referenceNav ?? 1;
        const { fee, confirmedShares } = calculateBuyOrder(amount, safeNav, feeRate);

        const newTx: Transaction = {
          id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          holdingId,
          fundCode,
          fundName,
          accountId,
          type,
          status,
          date,
          confirmDate: status === 'confirmed' ? date : undefined,
          amount: roundTo(amount, 2),
          fee,
          feeRate,
          nav: roundTo(safeNav, 4),
          shares: status === 'confirmed' ? confirmedShares : 0,
          note: note || (type === 'dca' ? '定投打卡' : status === 'pending' ? '在途待确认' : '手动加仓'),
        };

        set((s) => {
          let nextHoldings = [...s.holdings];
          if (existing) {
            nextHoldings = nextHoldings.map((h) => {
              if (h.id !== existing.id) return h;
              if (status === 'pending') {
                return {
                  ...h,
                  lastDcaDate: type === 'dca' ? date : h.lastDcaDate,
                };
              }
              const nextShares = roundTo(h.shares + confirmedShares, 4);
              const nextCostBasis = roundTo(h.costBasis + amount, 2);
              return {
                ...h,
                shares: nextShares,
                costBasis: nextCostBasis,
                avgCost: nextShares > 0 ? roundTo(nextCostBasis / nextShares, 4) : 0,
                lastDcaDate: type === 'dca' ? date : h.lastDcaDate,
              };
            });
          } else {
            const initShares = status === 'confirmed' ? confirmedShares : 0;
            const initCost = status === 'confirmed' ? roundTo(amount, 2) : 0;
            nextHoldings.push({
              id: holdingId,
              fundCode,
              fundName,
              accountId,
              shares: initShares,
              costBasis: initCost,
              avgCost: initShares > 0 ? roundTo(initCost / initShares, 4) : roundTo(safeNav, 4),
              realizedProfit: 0,
              yesterdayNav: roundTo(safeNav, 4),
              latestNav: roundTo(safeNav, 4),
              navStatus: 'estimated',
              trackingBeta: trackingBeta ?? preset?.trackingBeta ?? 0.96,
              defaultFeeRate: feeRate ?? preset?.defaultFeeRate ?? 0.0012,
              purchaseLimitText: purchaseLimitText ?? preset?.purchaseLimitText ?? '不限购',
              lastDcaDate: type === 'dca' ? date : null,
              navUpdatedAt: `${date} 手动录入`,
            });
          }

          return {
            holdings: nextHoldings,
            transactions: [newTx, ...s.transactions],
          };
        });

        get().showToast(
          status === 'pending'
            ? `已记入在途资金 ¥${amount.toFixed(2)}`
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
          type: 'sell',
          status: 'confirmed',
          date,
          confirmDate: date,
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
        get().showToast(
          `减仓成功，落袋盈亏 ${sellResult.realizedProfit >= 0 ? '+' : ''}${sellResult.realizedProfit.toFixed(2)}`
        );
      },

      modifyHolding: ({ holdingId, shares, avgCost, latestNav, yesterdayNav, purchaseLimitText, defaultFeeRate }) => {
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
        set((s) => ({
          transactions: s.transactions.filter((t) => t.id !== txId),
        }));
        get().showToast('已移除流水记录（如需调整份额请使用修改持仓）', 'info');
      },

      importOcrItems: (items) => {
        const selected = items.filter((it) => it.selected && it.marketValue > 0);
        if (selected.length === 0) return 0;
        const today = formatDateISO(new Date());

        selected.forEach((item) => {
          const account = get().addAccount(item.accountName || '支付宝');
          const preset = FUND_PRESETS.find((f) => f.code === item.fundCode);
          const refNav = preset?.referenceNav ?? 2.0;
          const costBasis = Math.max(0.01, roundTo(item.marketValue - item.holdingProfit, 2));
          const shares = roundTo(item.marketValue / refNav, 4);
          const avgCost = shares > 0 ? roundTo(costBasis / shares, 4) : refNav;

          const existing = get().holdings.find(
            (h) => h.fundCode === item.fundCode && h.accountId === account.id
          );
          if (existing) {
            get().modifyHolding({
              holdingId: existing.id,
              shares,
              avgCost,
              latestNav: refNav,
              yesterdayNav: refNav,
            });
          } else {
            const newId = `h-ocr-${item.fundCode}-${account.id}-${Date.now()}`;
            set((s) => ({
              holdings: [
                ...s.holdings,
                {
                  id: newId,
                  fundCode: item.fundCode,
                  fundName: item.fundName,
                  accountId: account.id,
                  shares,
                  costBasis,
                  avgCost,
                  realizedProfit: 0,
                  yesterdayNav: refNav,
                  latestNav: refNav,
                  navStatus: 'estimated',
                  trackingBeta: preset?.trackingBeta ?? 0.96,
                  defaultFeeRate: preset?.defaultFeeRate ?? 0.0012,
                  purchaseLimitText: preset?.purchaseLimitText ?? '不限购',
                  lastDcaDate: today,
                  navUpdatedAt: `${today} OCR导入`,
                },
              ],
              transactions: [
                {
                  id: `tx-ocr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                  holdingId: newId,
                  fundCode: item.fundCode,
                  fundName: item.fundName,
                  accountId: account.id,
                  type: 'init',
                  status: 'confirmed',
                  date: today,
                  confirmDate: today,
                  amount: costBasis,
                  fee: 0,
                  feeRate: 0,
                  nav: refNav,
                  shares,
                  note: 'OCR截图导入持仓',
                },
                ...s.transactions,
              ],
            }));
          }
        });

        get().showToast(`成功导入 ${selected.length} 只基金持仓`);
        return selected.length;
      },

      addPlan: (params) => {
        const preset = FUND_PRESETS.find((f) => f.code === params.fundCode);
        const existing = get().holdings.find(
          (h) => h.fundCode === params.fundCode && h.accountId === params.accountId
        );
        let holdingId = existing?.id;
        if (!holdingId) {
          holdingId = `h-${params.fundCode}-${params.accountId}-${Date.now()}`;
          const refNav = preset?.referenceNav ?? 1;
          set((s) => ({
            holdings: [
              ...s.holdings,
              {
                id: holdingId!,
                fundCode: params.fundCode,
                fundName: params.fundName,
                accountId: params.accountId,
                shares: 0,
                costBasis: 0,
                avgCost: refNav,
                realizedProfit: 0,
                yesterdayNav: refNav,
                latestNav: refNav,
                navStatus: 'estimated',
                trackingBeta: preset?.trackingBeta ?? 0.96,
                defaultFeeRate: params.feeRate,
                purchaseLimitText: preset?.purchaseLimitText ?? '不限购',
                lastDcaDate: null,
                navUpdatedAt: `${formatDateISO(new Date())} 定投建仓`,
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
        const market = get().market;
        const estChg = calculateQdiiEstimatedChange(
          market.ndxChangePct,
          market.usdCnhChangePct,
          holding?.trackingBeta ?? 0.96
        );
        const estNav = holding ? holding.yesterdayNav * (1 + estChg) : 1;

        get().addHoldingOrBuy({
          fundCode: plan.fundCode,
          fundName: plan.fundName,
          accountId: plan.accountId,
          amount: plan.amount,
          nav: estNav,
          feeRate: plan.feeRate,
          date: today,
          type: 'dca',
          status: asPending ? 'pending' : 'confirmed',
          note: asPending ? '定投计划打卡（在途待确认）' : '定投计划打卡（立即确认）',
        });

        set((s) => ({
          plans: s.plans.map((p) =>
            p.id === planId
              ? { ...p, lastCheckInDate: today, totalCheckIns: p.totalCheckIns + 1 }
              : p
          ),
        }));
      },

      buildExportPayload: () => {
        const s = get();
        return {
          version: 1,
          exportedAt: new Date().toISOString(),
          accounts: s.accounts,
          holdings: s.holdings,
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
          holdings: payload.holdings,
          transactions: Array.isArray(payload.transactions) ? payload.transactions : [],
          plans: Array.isArray(payload.plans) ? payload.plans : [],
          market: payload.market ?? get().market,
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
          transactions: fresh.transactions,
          plans: fresh.plans,
          market: fresh.market,
          dailyHistory: fresh.dailyHistory,
          activeAccountId: 'all',
        });
        get().showToast('已重置为内置 4 个月演示数据');
      },

      clearAllData: () => {
        set({
          holdings: [],
          transactions: [],
          plans: [],
          dailyHistory: [],
          activeAccountId: 'all',
        });
        get().showToast('已清空所有持仓与流水数据', 'info');
      },
    }),
    {
      name: 'nasdaq-bao-store-v1',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        accounts: state.accounts,
        holdings: state.holdings,
        transactions: state.transactions,
        plans: state.plans,
        market: state.market,
        dailyHistory: state.dailyHistory,
        settings: state.settings,
      }),
    }
  )
);
