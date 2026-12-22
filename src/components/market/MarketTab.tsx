import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';
import { RefreshCw, SlidersHorizontal, ArrowUpRight } from 'lucide-react';
import { useFundStore } from '../../store/useFundStore';
import { FUND_PRESETS } from '../../utils/demoData';
import { calculateQdiiEstimatedChange } from '../../utils/finance';
import { formatPercent, getTrendBadgeStyle, getTrendStyle } from '../../utils/format';
import { ArcGauge, SPRING_TACTILE } from '../common/TactileUI';
import { MarketCalibrateModal } from './MarketCalibrateModal';
import type { FundPreset } from '../../types';
import type { QuickActionMode } from '../holdings/QuickActionSheet';

interface MarketTabProps {
  onOpenQuickAction: (opts: { mode: QuickActionMode; fundCode?: string }) => void;
}

export const MarketTab: React.FC<MarketTabProps> = ({ onOpenQuickAction }) => {
  const market = useFundStore((s) => s.market);
  const dailyHistory = useFundStore((s) => s.dailyHistory);
  const isRefreshing = useFundStore((s) => s.isRefreshing);
  const refreshValuation = useFundStore((s) => s.refreshValuation);

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | FundPreset['category']>('ALL');
  const [calibrateOpen, setCalibrateOpen] = useState(false);

  const drawdownPct =
    market.ndxAllTimeHigh > 0
      ? Math.min(0, (market.ndxPrice - market.ndxAllTimeHigh) / market.ndxAllTimeHigh)
      : 0;
  const drawdownAbs = Math.abs(drawdownPct * 100);

  const rhythmTip =
    drawdownAbs >= 15
      ? { label: '黄金击球区 · 建议加倍定投', bg: 'bg-[#C7E96E]', ink: 'text-[#1D3B0A]' }
      : drawdownAbs >= 8
        ? { label: '回调补仓区 · 可逢跌加仓', bg: 'bg-[#FCE89C]', ink: 'text-[#5C4406]' }
        : { label: '常态震荡区 · 坚持正常定投', bg: 'bg-[#ECECE9]', ink: 'text-[#111111]' };

  const trendData = useMemo(
    () => dailyHistory.slice(-40).map((d) => ({ date: d.date.slice(5), price: d.ndxPrice })),
    [dailyHistory]
  );

  const watchlist = useMemo(() => {
    const filtered =
      categoryFilter === 'ALL'
        ? FUND_PRESETS
        : FUND_PRESETS.filter((f) => f.category === categoryFilter);
    return filtered.map((f) => ({
      ...f,
      estChangePct: calculateQdiiEstimatedChange(
        market.ndxChangePct,
        market.usdCnhChangePct,
        f.trackingBeta
      ),
    }));
  }, [categoryFilter, market]);

  return (
    <div className="pb-28 space-y-4">
      <header className="px-4 pt-safe pt-5 flex items-start justify-between gap-2">
        <div>
          <div className="text-[11px] font-semibold text-[#8A8A86] mb-0.5 tabular">
            更新于 {market.lastUpdated}
          </div>
          <h1 className="text-[24px] leading-tight tracking-tight">
            <span className="text-[#8A8A86] font-medium">纳指 </span>
            <span className="text-[#111111] font-extrabold">行情温度计</span>
          </h1>
        </div>
        <div className="flex items-center gap-1.5 pt-1">
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => setCalibrateOpen(true)}
            className="px-3.5 py-2 rounded-full bg-[#111111] text-white text-xs font-bold flex items-center gap-1"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#C7E96E]" />
            校准
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={() => void refreshValuation()}
            className="w-9 h-9 rounded-full bg-[#ECECE9] text-[#111111] flex items-center justify-center"
            aria-label="刷新行情"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </motion.button>
        </div>
      </header>

      <div className="px-4 space-y-3.5">
        {/* Drawdown Thermometer Arc Card */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_TACTILE}
          className="soft-card rounded-[28px] p-5 flex flex-col items-center"
        >
          <div className="w-full flex items-center justify-between mb-1">
            <div>
              <div className="text-xs font-bold text-[#111111]">距历史高点回撤</div>
              <div className="text-[10px] text-[#8A8A86] tabular">
                前高 {market.ndxAllTimeHigh.toLocaleString('en-US', { maximumFractionDigits: 0 })}
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${rhythmTip.bg} ${rhythmTip.ink}`}>
              {rhythmTip.label}
            </span>
          </div>

          <ArcGauge
            progress={Math.min(1, drawdownAbs / 25)}
            size={210}
            strokeWidth={16}
            gradientId="drawdownGrad"
            gradientColors={['#111111', '#EF5B5B']}
            centerLabel="当前回撤幅度"
            centerValue={drawdownAbs === 0 ? '0.0%' : `-${drawdownAbs.toFixed(1)}%`}
            subLabel={`NDX ${market.ndxPrice.toLocaleString('en-US', { maximumFractionDigits: 0 })}`}
          />

          <div className="w-full grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-[#EAEAE6]">
            <div className="rounded-[16px] bg-[#F4F4F2] p-2.5 text-center">
              <div className="text-[10px] text-[#8A8A86]">纳指100</div>
              <div className="text-xs font-extrabold tabular mt-0.5" style={getTrendStyle(market.ndxChangePct)}>
                {formatPercent(market.ndxChangePct)}
              </div>
            </div>
            <div className="rounded-[16px] bg-[#F4F4F2] p-2.5 text-center">
              <div className="text-[10px] text-[#8A8A86]">纳指期货</div>
              <div className="text-xs font-extrabold tabular mt-0.5" style={getTrendStyle(market.ndxFuturesChangePct)}>
                {formatPercent(market.ndxFuturesChangePct)}
              </div>
            </div>
            <div className="rounded-[16px] bg-[#F4F4F2] p-2.5 text-center">
              <div className="text-[10px] text-[#8A8A86]">USD/CNH</div>
              <div className="text-xs font-extrabold tabular mt-0.5" style={getTrendStyle(market.usdCnhChangePct)}>
                {formatPercent(market.usdCnhChangePct)}
              </div>
            </div>
          </div>
        </motion.section>

        {/* Mini 40-day NDX trend */}
        <section className="soft-card rounded-[24px] p-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-bold text-[#111111]">近40交易日走势</h2>
            <span className="text-[11px] font-semibold text-[#8A8A86] tabular">
              汇率 {market.usdCnhPrice.toFixed(4)}
            </span>
          </div>
          <div className="h-[130px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="ndxSoftGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#C7E96E" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#C7E96E" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 10, fill: '#8A8A86' }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={26}
                />
                <YAxis
                  domain={['auto', 'auto']}
                  tick={{ fontSize: 10, fill: '#8A8A86' }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#EAEAE6',
                    borderRadius: '14px',
                    fontSize: '12px',
                  }}
                />
                <Area type="monotone" dataKey="price" stroke="#111111" strokeWidth={2} fill="url(#ndxSoftGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Watchlist Comparison */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-[15px] tracking-tight">
              <span className="text-[#8A8A86] font-medium">自选 </span>
              <span className="text-[#111111] font-bold">基金对比</span>
            </h2>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {(['ALL', 'A类', 'C类', '精选', 'ETF'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap transition-colors ${
                    categoryFilter === cat ? 'bg-[#111111] text-white' : 'bg-[#ECECE9] text-[#8A8A86]'
                  }`}
                >
                  {cat === 'ALL' ? '全部' : cat}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {watchlist.map((fund) => {
              const annualFee = (fund.managementFee + fund.custodyFee + fund.salesServiceFee).toFixed(2);
              const isUnlimited = fund.purchaseLimitAmount === null;
              return (
                <div
                  key={fund.code}
                  className="soft-card rounded-[22px] px-4 py-3.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13px] font-bold text-[#111111] truncate">{fund.shortName}</span>
                      <span className="text-[9.5px] px-1.5 py-[1px] rounded-full bg-[#ECECE9] text-[#8A8A86] font-semibold">
                        {fund.category}
                      </span>
                    </div>
                    <div className="flex items-center flex-wrap gap-1.5 mt-1 text-[10px] text-[#8A8A86] tabular">
                      <span>{fund.code}</span>
                      <span>·</span>
                      <span>年费 {annualFee}%</span>
                      <span
                        className={`px-1.5 py-[1px] rounded-full font-bold ${
                          isUnlimited
                            ? 'bg-[#EAF6C9] text-[#1D3B0A]'
                            : 'bg-[#FCE89C] text-[#5C4406]'
                        }`}
                      >
                        {fund.purchaseLimitText}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className="px-2 py-1 rounded-full text-[11px] font-bold tabular"
                      style={getTrendBadgeStyle(fund.estChangePct)}
                    >
                      {formatPercent(fund.estChangePct)}
                    </span>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      onClick={() => onOpenQuickAction({ mode: 'buy', fundCode: fund.code })}
                      className="w-8 h-8 rounded-full bg-[#111111] text-[#C7E96E] flex items-center justify-center"
                      aria-label="定投此基金"
                    >
                      <ArrowUpRight className="w-4 h-4" />
                    </motion.button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <MarketCalibrateModal open={calibrateOpen} onClose={() => setCalibrateOpen(false)} />
    </div>
  );
};
