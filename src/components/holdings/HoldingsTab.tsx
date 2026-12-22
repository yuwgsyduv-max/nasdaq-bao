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
import { SPRING_TACTILE } from '../common/TactileUI';
import { FundDetailDrawer } from './FundDetailDrawer';
import { MarketCalibrateModal } from '../market/MarketCalibrateModal';
import type { Holding } from '../../types';
import type { QuickActionMode } from './QuickActionSheet';

interface HoldingsTabProps {
  onOpenQuickAction: (opts: { mode: QuickActionMode; fundCode?: string; accountId?: string }) => void;
}

const FUND_BADGE_COLORS = ['#111111', '#2B4C7E', '#3A6B4C', '#7C5832', '#5A4A7E'];

export const HoldingsTab: React.FC<HoldingsTabProps> = ({ onOpenQuickAction }) => {
  const accounts = useFundStore((s) => s.accounts);
  const holdings = useFundStore((s) => s.holdings);
  const transactions = useFundStore((s) => s.transactions);
  const market = useFundStore((s) => s.market);
  const settings = useFundStore((s) => s.settings);
  const activeAccountId = useFundStore((s) => s.activeAccountId);
  const isRefreshing = useFundStore((s) => s.isRefreshing);

  const setActiveAccountId = useFundStore((s) => s.setActiveAccountId);
  const toggleHideAmount = useFundStore((s) => s.toggleHideAmount);
  const refreshValuation = useFundStore((s) => s.refreshValuation);
  const addAccount = useFundStore((s) => s.addAccount);

  const [selectedHoldingId, setSelectedHoldingId] = useState<string | null>(null);
  const [calibrateOpen, setCalibrateOpen] = useState(false);

  const filteredHoldings = useMemo(
    () =>
      activeAccountId === 'all'
        ? holdings
        : holdings.filter((h) => h.accountId === activeAccountId),
    [holdings, activeAccountId]
  );

  const summary = useMemo(
    () => computePortfolioSummary(filteredHoldings, market, transactions),
    [filteredHoldings, market, transactions]
  );

  const splitTotal = formatSplitCurrency(summary.totalAsset, settings.hideAmount);

  const rows = useMemo(
    () =>
      filteredHoldings
        .map((holding) => ({
          holding,
          metrics: computeHoldingMetrics(holding, market, transactions),
          accountName: accounts.find((a) => a.id === holding.accountId)?.name || '默认',
        }))
        .sort((a, b) => b.metrics.currentMarketValue - a.metrics.currentMarketValue),
    [filteredHoldings, market, transactions, accounts]
  );

  const selectedHolding = useMemo(
    () => holdings.find((h) => h.id === selectedHoldingId) || null,
    [holdings, selectedHoldingId]
  );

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
    <div className="pb-28 space-y-4">
      {/* Top Bar: Dual-tone headline + circular warm gray utility buttons */}
      <header className="px-4 pt-safe pt-5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold text-[#8A8A86] tracking-wide mb-0.5 tabular">
              {dateLabel} · 多平台汇总
            </div>
            <h1 className="text-[24px] leading-tight tracking-tight">
              <span className="text-[#8A8A86] font-medium">今日预估 </span>
              <span className="text-[#111111] font-extrabold">纳指100收益</span>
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
              aria-label="刷新实时估值"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </motion.button>
          </div>
        </div>

        {/* Account Pill Filter Row */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {[{ id: 'all', name: '全部' }, ...accounts].map((acc) => {
            const active = activeAccountId === acc.id;
            return (
              <motion.button
                key={acc.id}
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => setActiveAccountId(acc.id)}
                className={`relative shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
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
        {/* Hero Asset Card (Breathing tactile minimalism) */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_TACTILE}
          className="soft-card rounded-[28px] p-5 space-y-4"
        >
          {/* Mini NDX & USD/CNH factor strip */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setCalibrateOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F4F4F2] text-[11px] font-semibold tabular hover:bg-[#ECECE9] transition"
            >
              <span className="text-[#8A8A86]">
                NDX{' '}
                <strong style={getTrendStyle(market.ndxChangePct)}>
                  {formatPercent(market.ndxChangePct)}
                </strong>
              </span>
              <span className="text-[#D4D4CE]">·</span>
              <span className="text-[#8A8A86]">
                USD/CNH{' '}
                <strong style={getTrendStyle(market.usdCnhChangePct)}>
                  {formatPercent(market.usdCnhChangePct)}
                </strong>
              </span>
              <SlidersHorizontal className="w-3 h-3 text-[#8A8A86]" />
            </button>

            <span
              className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                summary.status === 'updated'
                  ? 'bg-[#C7E96E] text-[#1D3B0A]'
                  : 'bg-[#FCE89C] text-[#5C4406]'
              }`}
            >
              {summary.status === 'updated' ? '✓ 净值已更新' : '● 估值中'}
            </span>
          </div>

          {/* Big Hero Total Market Value with softened decimals */}
          <div>
            <div className="text-xs font-medium text-[#8A8A86] mb-1">
              总持有市值 (CNY)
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
              <div className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FCE89C]/75 text-[#5C4406] text-[10px] font-semibold tabular">
                ● 含在途待确认 ¥{formatCurrency(summary.pendingAmount, settings.hideAmount)}
              </div>
            )}
          </div>

          {/* Horizontal Bento Metric Row */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="rounded-[20px] bg-[#F4F4F2] p-3">
              <div className="text-[10px] font-medium text-[#8A8A86]">今日预估</div>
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
              <div className="text-[10px] text-white/50 mt-0.5 truncate">
                真实复利
              </div>
            </div>
          </div>
        </motion.section>

        {/* Holdings Section Header */}
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[15px] tracking-tight">
            <span className="text-[#8A8A86] font-medium">我的持仓 </span>
            <span className="text-[#111111] font-bold tabular">({rows.length})</span>
          </h2>
          <span className="text-[11px] text-[#8A8A86] tabular">更新于 {market.lastUpdated}</span>
        </div>

        {/* Independent Soft Tactile Holding Cards */}
        {rows.length === 0 ? (
          <div className="soft-card rounded-[24px] py-12 px-4 text-center">
            <p className="text-sm font-semibold text-[#111111] mb-1">暂无纳指100持仓</p>
            <p className="text-xs text-[#8A8A86] mb-4">点击底部中央黑色 + 号极速记一笔</p>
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
            {rows.map(({ holding, metrics, accountName }, idx) => {
              const badgeColor = FUND_BADGE_COLORS[idx % FUND_BADGE_COLORS.length];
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
                  transition={{ ...SPRING_TACTILE, delay: Math.min(idx * 0.05, 0.25) }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setSelectedHoldingId(holding.id)}
                  className="soft-card w-full rounded-[24px] p-4 flex items-center justify-between gap-3 text-left transition-shadow hover:shadow-[0_6px_20px_rgba(17,17,17,0.05)]"
                >
                  {/* Left: Circular icon + name + code/account pill */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0 font-bold text-xs"
                      style={{ backgroundColor: badgeColor }}
                    >
                      {idx === 0 ? <TrendingUp className="w-4.5 h-4.5 text-[#C7E96E]" /> : shortTitle.slice(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-[14px] font-bold text-[#111111] truncate">
                          {shortTitle}
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-[#B0B0AA] shrink-0" />
                      </div>
                      <div className="flex items-center flex-wrap gap-1.5 mt-1">
                        <span className="text-[11px] text-[#8A8A86] tabular">
                          {holding.fundCode} · {accountName}
                        </span>
                        {metrics.pendingAmount > 0 && (
                          <span className="text-[9.5px] px-1.5 py-[1px] rounded-full bg-[#FCE89C] text-[#5C4406] font-bold">
                            在途
                          </span>
                        )}
                        <span
                          className={`text-[9.5px] px-1.5 py-[1px] rounded-full font-bold ${
                            holding.navStatus === 'updated'
                              ? 'bg-[#EAF6C9] text-[#1D3B0A]'
                              : 'bg-[#ECECE9] text-[#8A8A86]'
                          }`}
                        >
                          {holding.navStatus === 'updated' ? '已更新' : '估'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Holding value + today change pill */}
                  <div className="text-right shrink-0 tabular">
                    <div className="text-[15px] font-extrabold text-[#111111]">
                      ¥{formatCurrency(metrics.currentMarketValue, settings.hideAmount)}
                    </div>
                    <div className="flex items-center justify-end gap-1.5 mt-1">
                      <span
                        className="text-[11px] font-bold"
                        style={getTrendStyle(metrics.todayProfit)}
                      >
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
          本地优先记录工具 · 数据存留设备 LocalStorage · 非真实交易
        </p>
      </div>

      {/* Holding Detail Bottom Sheet */}
      <FundDetailDrawer
        holding={selectedHolding}
        onClose={() => setSelectedHoldingId(null)}
        onQuickBuy={(h: Holding) =>
          onOpenQuickAction({ mode: 'buy', fundCode: h.fundCode, accountId: h.accountId })
        }
        onQuickSell={(h: Holding) =>
          onOpenQuickAction({ mode: 'sell', fundCode: h.fundCode, accountId: h.accountId })
        }
      />

      {/* Intraday Calibration Modal */}
      <MarketCalibrateModal open={calibrateOpen} onClose={() => setCalibrateOpen(false)} />
    </div>
  );
};
