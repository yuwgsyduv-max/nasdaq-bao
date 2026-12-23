import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Eye,
  EyeOff,
  RefreshCw,
  Plus,
  TrendingUp,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import { useFundStore } from '../../store/useFundStore';
import { computeHoldingMetrics, computePortfolioSummary } from '../../utils/finance';
import {
  formatCurrency,
  formatPercent,
  formatSplitCurrency,
  getTrendBadgeStyle,
  getTrendStyle,
} from '../../utils/format';
import {
  formatShortNavDate,
  hasRealTimeEstimateBenchmark,
  MARKET_META,
} from '../../utils/marketRules';
import { SPRING_TACTILE } from '../common/TactileUI';
import { FundDetailDrawer } from './FundDetailDrawer';
import { MarketCalibrateModal } from '../market/MarketCalibrateModal';
import type { Holding, MarketType } from '../../types';
import type { QuickActionMode } from './QuickActionSheet';

interface HoldingsTabProps {
  onOpenQuickAction: (opts: { mode: QuickActionMode; fundCode?: string; accountId?: string }) => void;
}

export const HoldingsTab: React.FC<HoldingsTabProps> = ({ onOpenQuickAction }) => {
  const accounts = useFundStore((s) => s.accounts);
  const holdings = useFundStore((s) => s.holdings);
  const transactions = useFundStore((s) => s.transactions);
  const market = useFundStore((s) => s.market);
  const settings = useFundStore((s) => s.settings);
  const activeAccountId = useFundStore((s) => s.activeAccountId);
  const isRefreshing = useFundStore((s) => s.isRefreshing);
  const isNavRefreshing = useFundStore((s) => s.isNavRefreshing);
  const marketError = useFundStore((s) => s.marketError);
  const navError = useFundStore((s) => s.navError);
  const failedNavCodes = useFundStore((s) => s.failedNavCodes);

  const setActiveAccountId = useFundStore((s) => s.setActiveAccountId);
  const toggleHideAmount = useFundStore((s) => s.toggleHideAmount);
  const updateSettings = useFundStore((s) => s.updateSettings);
  const refreshValuation = useFundStore((s) => s.refreshValuation);
  const refreshOfficialNavs = useFundStore((s) => s.refreshOfficialNavs);
  const addAccount = useFundStore((s) => s.addAccount);

  const valuationMode: 'official' | 'estimate' = settings.valuationMode === 'estimate' ? 'estimate' : 'official';
  const isManualCalibrated = market.dataSource === 'manual';

  const [marketFilter, setMarketFilter] = useState<'all' | MarketType>('all');
  const [selectedHoldingId, setSelectedHoldingId] = useState<string | null>(null);
  const [calibrateOpen, setCalibrateOpen] = useState(false);

  const accountHoldings = useMemo(
    () =>
      activeAccountId === 'all'
        ? holdings
        : holdings.filter((h) => h.accountId === activeAccountId),
    [holdings, activeAccountId]
  );

  // Full summary for the selected account (used for asset allocation bar)
  const summary = useMemo(
    () => computePortfolioSummary(accountHoldings, market, transactions, new Date(), valuationMode),
    [accountHoldings, market, transactions, valuationMode]
  );

  const filteredHoldings = useMemo(
    () =>
      marketFilter === 'all'
        ? accountHoldings
        : accountHoldings.filter((h) => h.marketType === marketFilter),
    [accountHoldings, marketFilter]
  );

  const splitTotal = formatSplitCurrency(summary.totalAsset, settings.hideAmount);

  const rows = useMemo(
    () =>
      filteredHoldings
        .map((holding) => ({
          holding,
          metrics: computeHoldingMetrics(holding, market, transactions, valuationMode),
          accountName: accounts.find((a) => a.id === holding.accountId)?.name || '默认',
          meta: MARKET_META[holding.marketType || 'a_share'],
        }))
        .sort((a, b) => b.metrics.currentMarketValue - a.metrics.currentMarketValue),
    [filteredHoldings, market, transactions, accounts, valuationMode]
  );

  const selectedHolding = useMemo(
    () => holdings.find((h) => h.id === selectedHoldingId) || null,
    [holdings, selectedHoldingId]
  );

  const keyTickerIndices = useMemo(
    () => (market.indices || []).filter((i) => ['ndx', 'csi300', 'hstech', 'au9999'].includes(i.id)),
    [market.indices]
  );

  const allLsjzSynced = useMemo(
    () => accountHoldings.length > 0 && accountHoldings.every((h) => h.navSource === 'lsjz'),
    [accountHoldings]
  );

  // Date sync progress across account holdings (e.g. "10/11 已更新至 12-21")
  const navDateProgress = useMemo(() => {
    const dated = accountHoldings.filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.navDate));
    if (dated.length === 0) return null;
    const latest = dated.reduce((max, h) => (h.navDate > max ? h.navDate : max), dated[0].navDate);
    const countAtLatest = dated.filter((h) => h.navDate === latest).length;
    const hasMixedDates = countAtLatest < accountHoldings.length;
    return { latest, countAtLatest, total: accountHoldings.length, hasMixedDates };
  }, [accountHoldings]);

  const pendingInfoByHolding = useMemo(() => {
    const map = new Map<string, { amount: number; earliestDate?: string }>();
    for (const tx of transactions) {
      if (tx.status !== 'pending' || (tx.type !== 'buy' && tx.type !== 'dca')) continue;
      const prev = map.get(tx.holdingId) || { amount: 0, earliestDate: undefined };
      const cand = tx.expectedConfirmDate || tx.confirmDate;
      const earliest =
        cand && (!prev.earliestDate || cand < prev.earliestDate) ? cand : prev.earliestDate;
      map.set(tx.holdingId, { amount: prev.amount + Math.max(0, tx.amount), earliestDate: earliest });
    }
    return map;
  }, [transactions]);

  const now = new Date();
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日`;

  const handleCreateAccount = () => {
    const name = window.prompt('输入新账户名称（如：雪球基金 / 蛋卷）：');
    if (name && name.trim()) {
      const acc = addAccount(name.trim());
      setActiveAccountId(acc.id);
    }
  };

  return (
    <div className="pb-[calc(9.5rem+env(safe-area-inset-bottom,0px))] space-y-4">
      {/* Top Bar */}
      <header className="px-4 pt-safe space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold text-[#8A8A86] tracking-wide mb-0.5 tabular">
              {dateLabel} · 多资产多平台汇总
            </div>
            <h1 className="text-[24px] leading-tight tracking-tight">
              <span className="text-[#8A8A86] font-medium">我的 </span>
              <span className="text-[#111111] font-extrabold">全市场基金资产</span>
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 pt-1">
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={toggleHideAmount}
              className="w-9 h-9 rounded-full bg-[#ECECE9] text-[#111111] flex items-center justify-center"
              aria-label="隐藏或显示金额"
            >
              {settings.hideAmount ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => void refreshValuation()}
              className="w-9 h-9 rounded-full bg-[#ECECE9] text-[#111111] flex items-center justify-center"
              aria-label="刷新实时行情与官方净值"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing || isNavRefreshing ? 'animate-spin' : ''}`} />
            </motion.button>
          </div>
        </div>

        {/* Account Pill Row */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {[{ id: 'all', name: '全部' }, ...accounts].map((acc) => {
            const active = activeAccountId === acc.id;
            return (
              <motion.button
                key={acc.id}
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => setActiveAccountId(acc.id)}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  active ? 'bg-[#111111] text-white' : 'bg-[#ECECE9] text-[#8A8A86]'
                }`}
              >
                {acc.name}
              </motion.button>
            );
          })}
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={handleCreateAccount}
            className="shrink-0 w-7 h-7 rounded-full bg-[#FFFFFF] border border-black/[0.06] text-[#111111] flex items-center justify-center"
            aria-label="新建账户"
          >
            <Plus className="w-3.5 h-3.5" />
          </motion.button>
        </div>
      </header>

      <div className="px-4 space-y-4">
        {/* Calm inline notice for individual delayed fund NAVs (never blocks UI or triggers full refetch) */}
        {navError && (
          <div className="rounded-[18px] bg-[#FCE89C]/55 border border-[#D49A18]/25 px-3.5 py-2 flex items-center justify-between gap-2.5">
            <div className="text-[11px] font-medium text-[#5C4406] leading-snug">
              <div>{navError}</div>
            </div>
            <button
              type="button"
              disabled={isNavRefreshing}
              onClick={() =>
                void refreshOfficialNavs({
                  onlyCodes: failedNavCodes.length > 0 ? failedNavCodes : undefined,
                  force: true,
                })
              }
              className="shrink-0 px-3 py-1 rounded-full bg-[#111111] text-[#C7E96E] text-[10.5px] font-bold disabled:opacity-50"
            >
              {isNavRefreshing ? '补拉中…' : '单独补拉'}
            </button>
          </div>
        )}

        {/* Hero Asset Card */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_TACTILE}
          className="soft-card rounded-[28px] p-5 space-y-4"
        >
          {/* Multi-market factor strip (permanently in document flow, fixed min-height to prevent collapse/flicker) */}
          <div className="flex items-center justify-between gap-2 min-h-[30px]">
            <button
              type="button"
              onClick={() => (keyTickerIndices.length > 0 ? setCalibrateOpen(true) : void refreshValuation())}
              className="inline-flex items-center gap-2 px-3 h-[28px] rounded-full bg-[#F4F4F2] text-[10.5px] font-semibold tabular overflow-x-auto no-scrollbar min-w-0 hover:bg-[#ECECE9] transition"
            >
              {keyTickerIndices.length === 0 ? (
                <span className="text-[#8A8A86] whitespace-nowrap">
                  {isRefreshing ? '正在拉取实时指数...' : marketError ? '行情拉取失败 · 点击重试' : '点击拉取实时指数'}
                </span>
              ) : (
                keyTickerIndices.map((idx, i) => (
                  <React.Fragment key={idx.id}>
                    {i > 0 && <span className="text-[#D4D4CE]">·</span>}
                    <span className="text-[#8A8A86] whitespace-nowrap">
                      {idx.id === 'ndx' ? '纳指' : idx.id === 'csi300' ? '沪300' : idx.id === 'au9999' ? '沪金' : idx.name.slice(0, 2)}{' '}
                      <strong style={getTrendStyle(idx.changePct)}>
                        {formatPercent(idx.changePct)}
                      </strong>
                    </span>
                  </React.Fragment>
                ))
              )}
              {isManualCalibrated && (
                <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full bg-[#111111] text-[#C7E96E] text-[9px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#C7E96E]" />
                  手校
                </span>
              )}
              <SlidersHorizontal className="w-3 h-3 text-[#8A8A86] shrink-0" />
            </button>

            <span
              className={`shrink-0 h-[26px] inline-flex items-center px-2.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                valuationMode === 'estimate'
                  ? 'bg-[#EAF6C9] text-[#1D3B0A]'
                  : allLsjzSynced
                    ? 'bg-[#C7E96E] text-[#1D3B0A]'
                    : 'bg-[#FCE89C] text-[#5C4406]'
              }`}
            >
              {valuationMode === 'estimate'
                ? isManualCalibrated
                  ? '● 手校估算'
                  : '● 参考估算'
                : allLsjzSynced
                  ? '✓ 官方DWJZ'
                  : isNavRefreshing
                    ? '● 同步净值'
                    : '● 待同步'}
            </span>
          </div>

          {/* Total Asset Display + Official / Estimate Mode Switcher */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-medium text-[#8A8A86]">
                {valuationMode === 'estimate'
                  ? '总持有市值 (CNY · 盘中参考估算)'
                  : '总持有市值 (CNY · 官方单位净值)'}
              </span>
              <div className="inline-flex items-center p-0.5 rounded-full bg-[#ECECE9] shrink-0">
                <button
                  type="button"
                  onClick={() => updateSettings({ valuationMode: 'official' })}
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold transition-colors ${
                    valuationMode === 'official'
                      ? 'bg-[#111111] text-white'
                      : 'text-[#8A8A86]'
                  }`}
                >
                  官方DWJZ
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ valuationMode: 'estimate' })}
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold transition-colors ${
                    valuationMode === 'estimate'
                      ? 'bg-[#111111] text-[#C7E96E]'
                      : 'text-[#8A8A86]'
                  }`}
                >
                  盘中估算
                </button>
              </div>
            </div>
            <div className="flex items-baseline tabular tracking-tight leading-none">
              <span className="text-[20px] font-bold text-[#8A8A86] mr-1">¥</span>
              <span className="text-[40px] font-extrabold text-[#111111]">
                {splitTotal.intPart}
              </span>
              {splitTotal.decPart && (
                <span className="text-[22px] font-bold text-[#B0B0AA]">
                  {splitTotal.decPart}
                </span>
              )}
            </div>
            {summary.pendingAmount > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10.5px] tabular">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F4F4F2] text-[#111111] font-semibold">
                  已确认市值 ¥{formatCurrency(summary.confirmedMarketValue, settings.hideAmount)}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FCE89C]/85 text-[#5C4406] font-bold">
                  ● 在途待确认 ¥{formatCurrency(summary.pendingAmount, settings.hideAmount)}
                </span>
              </div>
            )}
            {navDateProgress && navDateProgress.hasMixedDates && (
              <div className="mt-1.5 text-[10px] text-[#8A8A86] tabular">
                净值进度：{navDateProgress.countAtLatest}/{navDateProgress.total} 已更新至{' '}
                <strong className="text-[#111111]">{formatShortNavDate(navDateProgress.latest)}</strong>
                （A股与QDII存在T/T+1时差）
              </div>
            )}
          </div>

          {/* Bento Metrics Row */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[20px] bg-[#F4F4F2] p-3">
              <div className="text-[10px] font-medium text-[#8A8A86]">
                {valuationMode === 'estimate' ? '预估日收益' : '最新日收益'}
              </div>
              <div
                className="text-[14px] font-extrabold tabular mt-1 leading-tight"
                style={getTrendStyle(summary.todayProfit)}
              >
                {formatCurrency(summary.todayProfit, settings.hideAmount, true)}
              </div>
              <div
                className="text-[10px] font-semibold tabular mt-0.5"
                style={getTrendStyle(summary.todayProfitPct)}
              >
                {formatPercent(summary.todayProfitPct)}
              </div>
            </div>

            <div className="rounded-[20px] bg-[#F4F4F2] p-3">
              <div className="text-[10px] font-medium text-[#8A8A86]">持有收益</div>
              <div
                className="text-[14px] font-extrabold tabular mt-1 leading-tight"
                style={getTrendStyle(summary.holdingProfit)}
              >
                {formatCurrency(summary.holdingProfit, settings.hideAmount, true)}
              </div>
              <div
                className="text-[10px] font-semibold tabular mt-0.5"
                style={getTrendStyle(summary.holdingProfitPct)}
              >
                {formatPercent(summary.holdingProfitPct)}
              </div>
            </div>

            <div className="rounded-[20px] bg-[#111111] text-white p-3">
              <div className="text-[10px] font-medium text-white/60">XIRR 年化</div>
              <div className="text-[14px] font-extrabold text-[#C7E96E] tabular mt-1 leading-tight">
                {settings.hideAmount ? '****' : formatPercent(summary.xirr)}
              </div>
              <div className="text-[10px] text-white/50 mt-0.5 truncate">真实复利</div>
            </div>
          </div>

          {/* Multi-Asset Allocation Visualization Bar */}
          {summary.allocation.length > 0 && (
            <div className="pt-3 border-t border-[#EAEAE6] space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#111111]">多资产占比分布</span>
                {marketFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setMarketFilter('all')}
                    className="text-[#8A8A86] underline"
                  >
                    显示全部
                  </button>
                ) : (
                  <span className="text-[#8A8A86] text-[10px]">轻点标签筛选持仓</span>
                )}
              </div>

              {/* Segmented rounded allocation bar */}
              <div className="h-3 w-full rounded-full overflow-hidden flex gap-0.5 bg-[#ECECE9]">
                {summary.allocation.map((item) => (
                  <motion.div
                    key={item.marketType}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(3, item.pct * 100)}%` }}
                    transition={SPRING_TACTILE}
                    onClick={() =>
                      setMarketFilter((prev) =>
                        prev === item.marketType ? 'all' : item.marketType
                      )
                    }
                    className="h-full first:rounded-l-full last:rounded-r-full cursor-pointer"
                    style={{
                      backgroundColor: item.color,
                      opacity: marketFilter === 'all' || marketFilter === item.marketType ? 1 : 0.25,
                    }}
                    title={`${item.label} ${(item.pct * 100).toFixed(1)}%`}
                  />
                ))}
              </div>

              {/* Allocation legend pills */}
              <div className="flex flex-wrap gap-1.5">
                {summary.allocation.map((item) => {
                  const active = marketFilter === item.marketType;
                  return (
                    <button
                      key={item.marketType}
                      type="button"
                      onClick={() =>
                        setMarketFilter((prev) =>
                          prev === item.marketType ? 'all' : item.marketType
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-semibold tabular transition ${
                        active
                          ? 'bg-[#111111] text-white'
                          : 'bg-[#F4F4F2] text-[#111111]'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span>{MARKET_META[item.marketType].shortLabel}</span>
                      <span className={active ? 'text-[#C7E96E]' : 'text-[#8A8A86]'}>
                        {(item.pct * 100).toFixed(1)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </motion.section>

        {/* Holdings Section Header */}
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[15px] tracking-tight">
            <span className="text-[#8A8A86] font-medium">
              {marketFilter === 'all' ? '我的持仓 ' : `${MARKET_META[marketFilter].label} `}
            </span>
            <span className="text-[#111111] font-bold tabular">({rows.length})</span>
          </h2>
          <span className="text-[11px] text-[#8A8A86] tabular">更新于 {market.lastUpdated}</span>
        </div>

        {/* Independent Soft Tactile Holding Cards */}
        {rows.length === 0 ? (
          <div className="soft-card rounded-[24px] py-12 px-4 text-center">
            <p className="text-sm font-semibold text-[#111111] mb-1">暂无对应市场持仓</p>
            <p className="text-xs text-[#8A8A86] mb-4">点击底部中央黑色 + 号记一笔或批量截图导入</p>
            <button
              type="button"
              onClick={() => onOpenQuickAction({ mode: 'buy' })}
              className="px-5 py-2.5 rounded-full bg-[#111111] text-white text-xs font-bold"
            >
              立即记一笔
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {rows.map(({ holding, metrics, accountName, meta }, idx) => {
              const shortTitle = holding.fundName
                .replace('ETF联接', '')
                .replace('(QDII-LOF)', '')
                .replace('纳斯达克', '纳指');
              return (
                <motion.button
                  key={holding.id}
                  type="button"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...SPRING_TACTILE, delay: Math.min(idx * 0.04, 0.24) }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setSelectedHoldingId(holding.id)}
                  className="soft-card w-full rounded-[24px] p-4 flex items-center justify-between gap-3 text-left transition-shadow hover:shadow-[0_6px_20px_rgba(17,17,17,0.05)]"
                >
                  {/* Left: Market-colored icon + name + code/navDate/rule */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 font-extrabold text-[11px]"
                      style={{ backgroundColor: meta.color, color: holding.marketType === 'qdii_us' ? '#C7E96E' : '#FFFFFF' }}
                    >
                      {holding.marketType === 'qdii_us' ? (
                        <TrendingUp className="w-4.5 h-4.5" />
                      ) : (
                        meta.shortLabel
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-[14px] font-bold text-[#111111] truncate">
                          {shortTitle}
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-[#B0B0AA] shrink-0" />
                      </div>
                      <div className="flex items-center flex-wrap gap-1 mt-1">
                        <span className="text-[10.5px] text-[#8A8A86] tabular">
                          {holding.fundCode} · {accountName}
                        </span>
                        <span
                          className="text-[9.5px] px-1.5 py-[1px] rounded-full font-bold tabular"
                          style={{ backgroundColor: meta.softBg, color: meta.inkColor }}
                        >
                          {meta.confirmLagDays === 0 ? 'T日' : 'T+1'} · {formatShortNavDate(holding.navDate)}
                        </span>
                        {valuationMode === 'estimate' ? (
                          hasRealTimeEstimateBenchmark(holding) ? (
                            <span className="text-[9px] px-1.5 py-[1px] rounded-full bg-[#FCE89C] text-[#5C4406] font-bold">
                              {isManualCalibrated ? '手校估' : '估算'}
                            </span>
                          ) : (
                            <span className="text-[9px] px-1.5 py-[1px] rounded-full bg-[#ECECE9] text-[#555550] font-semibold">
                              暂按官方DWJZ
                            </span>
                          )
                        ) : (
                          holding.navSource === 'lsjz' && (
                            <span className="text-[9px] px-1.5 py-[1px] rounded-full bg-[#EAF6C9] text-[#1D3B0A] font-bold">
                              官方
                            </span>
                          )
                        )}
                        {holding.navError && (
                          <span className="text-[9px] px-1.5 py-[1px] rounded-full bg-[#FCE8E8] text-[#9E2A2B] font-bold">
                            净值失败
                          </span>
                        )}
                        {(() => {
                          const pInfo = pendingInfoByHolding.get(holding.id);
                          if (!pInfo || pInfo.amount <= 0) return null;
                          return (
                            <span className="text-[9px] px-1.5 py-[1px] rounded-full bg-[#FCE89C] text-[#5C4406] font-bold tabular">
                              在途待确认 ¥{settings.hideAmount ? '**' : pInfo.amount.toFixed(0)}
                              {pInfo.earliestDate ? `（预计${formatShortNavDate(pInfo.earliestDate)}确认）` : ''}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Right: Market value + today profit */}
                  <div className="text-right shrink-0 tabular">
                    <div className="text-[15px] font-extrabold text-[#111111]">
                      ¥{formatCurrency(metrics.currentMarketValue, settings.hideAmount)}
                    </div>
                    <div className="flex items-center justify-end gap-1.5 mt-1">
                      <span className="text-[11px] font-bold" style={getTrendStyle(metrics.todayProfit)}>
                        {formatCurrency(metrics.todayProfit, settings.hideAmount, true)}
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none"
                        style={getTrendBadgeStyle(metrics.todayProfitPct)}
                      >
                        {formatPercent(metrics.todayProfitPct)}
                      </span>
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}

        <p className="text-[10px] text-center text-[#B0B0AA] pt-1">
          本地优先多资产记录工具 · 数据存留设备 LocalStorage · 非真实交易
        </p>
      </div>

      {/* Holding Detail Sheet */}
      <FundDetailDrawer
        holding={selectedHolding}
        onClose={() => setSelectedHoldingId(null)}
        onQuickBuy={(h: Holding) =>
          onOpenQuickAction({ mode: 'buy', fundCode: h.fundCode, accountId: h.accountId })
        }
        onQuickAutoDca={(h: Holding) =>
          onOpenQuickAction({ mode: 'auto_dca', fundCode: h.fundCode, accountId: h.accountId })
        }
        onQuickSell={(h: Holding) =>
          onOpenQuickAction({ mode: 'sell', fundCode: h.fundCode, accountId: h.accountId })
        }
      />

      <MarketCalibrateModal open={calibrateOpen} onClose={() => setCalibrateOpen(false)} />
    </div>
  );
};
