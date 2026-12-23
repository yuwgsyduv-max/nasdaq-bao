import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, RefreshCw, SlidersHorizontal } from 'lucide-react';
import type { CoreIndexQuote } from '../../types';
import { fetchIndexKlineSeries, type IndexKlineSeries, type KlineRange } from '../../services/marketApi';
import { formatPercent, getTrendBadgeStyle, getTrendStyle } from '../../utils/format';
import { BottomDrawer } from '../common/Modal';

interface IndexDetailDrawerProps {
  quote: CoreIndexQuote | null;
  onClose: () => void;
  onOpenCalibrate?: () => void;
}

const RANGE_OPTIONS: Array<{ id: KlineRange; label: string }> = [
  { id: '1m', label: '近1月' },
  { id: '3m', label: '近3月' },
  { id: '1y', label: '近1年' },
  { id: 'all', label: '全部' },
];

const SOURCE_LABEL: Record<CoreIndexQuote['source'], string> = {
  eastmoney: '东财',
  tencent: '腾讯',
  sina: '新浪',
  unavailable: '离线',
};

function getDecimals(id: CoreIndexQuote['id']): number {
  return id === 'usdcnh' ? 4 : id === 'bond' ? 3 : 2;
}

function fmtNum(val: number | undefined, dec: number): string {
  if (val === undefined || !Number.isFinite(val) || val <= 0) return '--';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

export const IndexDetailDrawer: React.FC<IndexDetailDrawerProps> = ({
  quote,
  onClose,
  onOpenCalibrate,
}) => {
  const [range, setRange] = useState<KlineRange>('3m');
  const [series, setSeries] = useState<IndexKlineSeries | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadKline = useCallback(async (q: CoreIndexQuote, r: KlineRange) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchIndexKlineSeries(q.id, r);
      setSeries(data);
    } catch (err) {
      setSeries(null);
      setError(err instanceof Error ? err.message : '历史走势数据拉取失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!quote) {
      setSeries(null);
      setError(null);
      setLoading(false);
      return;
    }
    void loadKline(quote, range);
  }, [quote, range, loadKline]);

  const decimals = quote ? getDecimals(quote.id) : 2;

  const changeAmount = quote && quote.prevClose > 0 ? quote.price - quote.prevClose : 0;
  const isUp = quote ? quote.changePct >= 0 : true;
  const strokeColor = isUp ? 'var(--color-up, #EF5B5B)' : 'var(--color-down, #2E9E5B)';

  const rangeStats = useMemo(() => {
    if (!series || series.points.length < 2) return null;
    const first = series.points[0].close;
    const last = series.points[series.points.length - 1].close;
    const pct = first > 0 ? (last - first) / first : 0;
    let hi = -Infinity;
    let lo = Infinity;
    for (const p of series.points) {
      if (p.high > hi) hi = p.high;
      if (p.low < lo) lo = p.low;
    }
    return {
      pct,
      high: Number.isFinite(hi) ? hi : last,
      low: Number.isFinite(lo) ? lo : last,
      startDate: series.points[0].date,
      endDate: series.points[series.points.length - 1].date,
    };
  }, [series]);

  const yDomain = useMemo<[number, number] | ['auto', 'auto']>(() => {
    if (!series || series.points.length === 0) return ['auto', 'auto'];
    let min = Infinity;
    let max = -Infinity;
    for (const p of series.points) {
      if (p.close < min) min = p.close;
      if (p.close > max) max = p.close;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return ['auto', 'auto'];
    const pad = Math.max((max - min) * 0.08, min * 0.002);
    return [min - pad, max + pad];
  }, [series]);

  const latestBar = series?.points[series.points.length - 1];

  return (
    <BottomDrawer
      open={Boolean(quote)}
      onClose={onClose}
      title={quote ? `${quote.name}` : '行情详情'}
      subtitle={
        quote
          ? `${quote.secid || quote.symbol}${quote.officialName ? ` (${quote.officialName})` : ''}${quote.unit ? ` · ${quote.unit}` : ''} · ${quote.source === 'eastmoney' ? '东财' : SOURCE_LABEL[quote.source]} · ${quote.statusLabel}`
          : undefined
      }
      footer={
        quote && onOpenCalibrate ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCalibrate();
            }}
            className="w-full py-3 rounded-full bg-[#ECECE9] text-[#111111] text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            手动校准行情 / 净值结算
          </button>
        ) : undefined
      }
    >
      {quote && (
        <div className="space-y-4">
          {/* Price Hero */}
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-[32px] font-extrabold text-[#111111] tabular leading-none tracking-tight">
                {fmtNum(quote.price, decimals)}
              </div>
              <div className="flex items-center gap-2 mt-2 tabular">
                <span className="text-xs font-bold" style={getTrendStyle(changeAmount)}>
                  {changeAmount >= 0 ? '+' : ''}
                  {changeAmount.toFixed(decimals)}
                </span>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold leading-none"
                  style={getTrendBadgeStyle(quote.changePct)}
                >
                  {formatPercent(quote.changePct)}
                </span>
              </div>
            </div>
            <div className="text-right text-[10.5px] text-[#8A8A86] tabular leading-relaxed">
              <div
                className={`inline-flex items-center gap-1 font-bold ${
                  quote.isTrading ? 'text-[#1D3B0A]' : 'text-[#555550]'
                }`}
              >
                {quote.isTrading && <span className="w-1.5 h-1.5 rounded-full bg-[#2E9E5B]" />}
                {quote.isTrading ? '交易中' : '已收盘'}
              </div>
              <div>{quote.quoteTime || quote.statusLabel}</div>
            </div>
          </div>

          {/* 4-column OHLC Metrics */}
          <div className="grid grid-cols-4 gap-2 rounded-[20px] bg-[#F4F4F2] p-3 text-center tabular">
            <div>
              <div className="text-[10px] text-[#8A8A86]">昨收</div>
              <div className="text-xs font-bold text-[#111111] mt-0.5">
                {fmtNum(quote.prevClose, decimals)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#8A8A86]">今开</div>
              <div className="text-xs font-bold text-[#111111] mt-0.5">
                {quote.open && quote.open > 0
                  ? fmtNum(quote.open, decimals)
                  : loading && !latestBar
                    ? '...'
                    : fmtNum(latestBar?.open, decimals)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#8A8A86]">最高</div>
              <div className="text-xs font-bold text-[#111111] mt-0.5">
                {quote.high && quote.high > 0
                  ? fmtNum(quote.high, decimals)
                  : loading && !latestBar
                    ? '...'
                    : fmtNum(latestBar?.high, decimals)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#8A8A86]">最低</div>
              <div className="text-xs font-bold text-[#111111] mt-0.5">
                {quote.low && quote.low > 0
                  ? fmtNum(quote.low, decimals)
                  : loading && !latestBar
                    ? '...'
                    : fmtNum(latestBar?.low, decimals)}
              </div>
            </div>
          </div>

          {/* Range Switcher Pills */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#ECECE9]">
            {RANGE_OPTIONS.map((opt) => {
              const active = range === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRange(opt.id)}
                  className={`py-1.5 rounded-full text-[11px] font-bold transition-colors ${
                    active ? 'bg-[#111111] text-white' : 'text-[#8A8A86]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Historical K-line Area Chart */}
          <div className="rounded-[24px] bg-[#F4F4F2] p-3">
            {loading ? (
              <div className="h-[200px] flex flex-col items-center justify-center gap-2 text-xs text-[#8A8A86]">
                <RefreshCw className="w-5 h-5 animate-spin text-[#111111]" />
                <span>正在拉取真实历史走势...</span>
              </div>
            ) : error ? (
              quote && (quote.id === 'usdcnh' || quote.id === 'au9999' || quote.id === 'xau') ? (
                <div className="h-[180px] flex flex-col items-center justify-center gap-1.5 text-center px-4">
                  <div className="text-xs font-bold text-[#111111]">
                    该品种暂仅支持实时行情快照
                  </div>
                  <div className="text-[11px] text-[#8A8A86] leading-snug">
                    暂无历史 K 线数据源，上方实时点位与今开 / 最高 / 最低均为东财实盘快照。
                  </div>
                </div>
              ) : (
                <div className="h-[200px] flex flex-col items-center justify-center gap-2.5 text-center px-3">
                  <AlertTriangle className="w-6 h-6 text-[#9E2A2B]" />
                  <div className="text-[11px] font-semibold text-[#9E2A2B] leading-snug">
                    {error}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadKline(quote, range)}
                    className="px-4 py-1.5 rounded-full bg-[#111111] text-[#C7E96E] text-xs font-bold"
                  >
                    重试拉取
                  </button>
                </div>
              )
            ) : series && series.points.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1 text-[10px] text-[#8A8A86] tabular">
                  <span>{series.sourceLabel}</span>
                  {rangeStats && (
                    <span style={getTrendStyle(rangeStats.pct)} className="font-bold">
                      区间 {formatPercent(rangeStats.pct)}
                    </span>
                  )}
                </div>

                <div className="h-[188px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={series.points}
                      margin={{ top: 6, right: 6, left: -12, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id={`klineGrad-${quote.id}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={strokeColor} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={strokeColor} stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 9.5, fill: '#8A8A86' }}
                        tickFormatter={(d: string) => (range === '1m' || range === '3m' ? d.slice(5) : d.slice(2, 7))}
                        axisLine={false}
                        tickLine={false}
                        minTickGap={28}
                      />
                      <YAxis
                        domain={yDomain}
                        tick={{ fontSize: 9.5, fill: '#8A8A86' }}
                        tickFormatter={(v: number) => v.toFixed(decimals === 4 ? 2 : 0)}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '14px',
                          border: '1px solid rgba(0,0,0,0.06)',
                          boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                          fontSize: '11px',
                        }}
                        formatter={(val: number) => [fmtNum(val, decimals), '收盘']}
                        labelFormatter={(label: string) => `日期 ${label}`}
                      />
                      {quote.prevClose > 0 && range === '1m' && (
                        <ReferenceLine
                          y={quote.prevClose}
                          stroke="#B0B0AA"
                          strokeDasharray="3 3"
                          strokeWidth={1}
                        />
                      )}
                      <Area
                        type="monotone"
                        dataKey="close"
                        stroke={strokeColor}
                        strokeWidth={2}
                        fill={`url(#klineGrad-${quote.id})`}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                {rangeStats && (
                  <div className="flex items-center justify-between px-1 pt-1 border-t border-black/[0.04] text-[10px] text-[#8A8A86] tabular">
                    <span>
                      区间高 <strong className="text-[#111111]">{fmtNum(rangeStats.high, decimals)}</strong>
                    </span>
                    <span>
                      {rangeStats.startDate.slice(2)} ~ {rangeStats.endDate.slice(2)}
                    </span>
                    <span>
                      区间低 <strong className="text-[#111111]">{fmtNum(rangeStats.low, decimals)}</strong>
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="h-[200px] flex items-center justify-center text-xs text-[#8A8A86]">
                暂无历史 K 线数据
              </div>
            )}
          </div>

          {quote.allTimeHigh > 0 && (
            <div className="rounded-[18px] bg-[#ECECE9]/75 px-3.5 py-2.5 flex items-center justify-between text-[11px] tabular">
              <span className="text-[#555550]">
                {quote.highSource || '历史K线'}高点
                {quote.highDate ? ` (${quote.highDate})` : ''}
              </span>
              <span className="font-bold text-[#111111]">
                {fmtNum(quote.allTimeHigh, decimals)}
              </span>
            </div>
          )}
        </div>
      )}
    </BottomDrawer>
  );
};
