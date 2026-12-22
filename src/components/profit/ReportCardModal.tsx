import React from 'react';
import { Award, CalendarCheck2, TrendingUp } from 'lucide-react';
import { BottomDrawer } from '../common/Modal';
import { formatCurrency, formatPercent } from '../../utils/format';

interface ReportCardModalProps {
  open: boolean;
  onClose: () => void;
  monthLabel: string;
  monthProfit: number;
  monthReturnPct: number;
  benchmarkPct: number;
  winRatePct: number;
  positiveDays: number;
  totalDays: number;
  dcaDays: number;
  hideAmount: boolean;
}

export const ReportCardModal: React.FC<ReportCardModalProps> = ({
  open,
  onClose,
  monthLabel,
  monthProfit,
  monthReturnPct,
  benchmarkPct,
  winRatePct,
  positiveDays,
  totalDays,
  dcaDays,
  hideAmount,
}) => {
  const beatBenchmark = monthReturnPct - benchmarkPct;

  return (
    <BottomDrawer
      open={open}
      onClose={onClose}
      title="月度复盘战报"
      subtitle="极简 obsidian 卡片风格，可截图打卡分享"
    >
      <div className="rounded-[28px] bg-[#111111] text-white p-6 relative overflow-hidden">
        <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-[#C7E96E]/20 blur-2xl pointer-events-none" />

        <div className="relative flex items-center justify-between mb-6">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#C7E96E] text-[#1D3B0A] flex items-center justify-center">
              <Award className="w-4.5 h-4.5" />
            </div>
            <div>
              <div className="text-xs font-bold">纳指宝 · 定投战报</div>
              <div className="text-[10px] text-white/55">{monthLabel}</div>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#C7E96E]/15 text-[#C7E96E] text-[10px] font-bold">
            长期主义者
          </span>
        </div>

        <div className="relative mb-6">
          <div className="text-[11px] text-white/55 mb-1">本月累计收益 (CNY)</div>
          <div className="text-[36px] font-extrabold text-[#C7E96E] tabular leading-none tracking-tight">
            {formatCurrency(monthProfit, hideAmount, true)}
          </div>
          <div className="text-[11px] text-white/70 mt-2 tabular">
            收益率 {formatPercent(monthReturnPct)} ·{' '}
            {beatBenchmark >= 0 ? '跑赢' : '跑输'}纳指 {formatPercent(Math.abs(beatBenchmark), false)}
          </div>
        </div>

        <div className="relative grid grid-cols-3 gap-2 pt-4 border-t border-white/10">
          <div>
            <div className="text-[10px] text-white/50 flex items-center gap-1">
              <TrendingUp className="w-3 h-3" /> 胜率
            </div>
            <div className="text-base font-extrabold tabular mt-0.5">{winRatePct.toFixed(0)}%</div>
            <div className="text-[10px] text-white/45 tabular">
              {positiveDays}/{totalDays} 天
            </div>
          </div>
          <div className="border-l border-white/10 pl-3">
            <div className="text-[10px] text-white/50 flex items-center gap-1">
              <CalendarCheck2 className="w-3 h-3" /> 坚持定投
            </div>
            <div className="text-base font-extrabold tabular mt-0.5">{dcaDays} 次</div>
            <div className="text-[10px] text-white/45">微笑曲线</div>
          </div>
          <div className="border-l border-white/10 pl-3">
            <div className="text-[10px] text-white/50">基准 NDX</div>
            <div className="text-base font-extrabold tabular mt-0.5">{formatPercent(benchmarkPct)}</div>
            <div className="text-[10px] text-white/45">当月涨跌</div>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="w-full mt-3 py-3 rounded-full bg-[#ECECE9] text-[#111111] text-xs font-bold"
      >
        返回收益页面
      </button>
    </BottomDrawer>
  );
};
