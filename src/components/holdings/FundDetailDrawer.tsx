import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
} from 'recharts';
import {
  CalendarClock,
  TrendingUp,
  TrendingDown,
  Pencil,
  List,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import { BottomDrawer } from '../common/Modal';
import { useFundStore } from '../../store/useFundStore';
import { computeHoldingMetrics, formatDateISO } from '../../utils/finance';
import {
  formatCurrency,
  formatNav,
  formatPercent,
  formatShares,
  getTrendStyle,
} from '../../utils/format';
import type { Holding } from '../../types';

interface FundDetailDrawerProps {
  holding: Holding | null;
  onClose: () => void;
  onQuickBuy: (holding: Holding) => void;
  onQuickSell: (holding: Holding) => void;
}

export const FundDetailDrawer: React.FC<FundDetailDrawerProps> = ({
  holding,
  onClose,
  onQuickBuy,
  onQuickSell,
}) => {
  const accounts = useFundStore((s) => s.accounts);
  const market = useFundStore((s) => s.market);
  const transactions = useFundStore((s) => s.transactions);
  const dailyHistory = useFundStore((s) => s.dailyHistory);
  const hideAmount = useFundStore((s) => s.settings.hideAmount);
  const modifyHolding = useFundStore((s) => s.modifyHolding);
  const deleteHolding = useFundStore((s) => s.deleteHolding);
  const confirmPendingTransaction = useFundStore((s) => s.confirmPendingTransaction);
  const deleteTransaction = useFundStore((s) => s.deleteTransaction);

  const [panel, setPanel] = useState<'overview' | 'edit' | 'txs'>('overview');
  const [editShares, setEditShares] = useState('');
  const [editAvgCost, setEditAvgCost] = useState('');
  const [editLatestNav, setEditLatestNav] = useState('');
  const [editYesterdayNav, setEditYesterdayNav] = useState('');

  React.useEffect(() => {
    if (!holding) return;
    setPanel('overview');
    setEditShares(holding.shares.toFixed(4));
    setEditAvgCost(holding.avgCost.toFixed(4));
    setEditLatestNav(holding.latestNav.toFixed(4));
    setEditYesterdayNav(holding.yesterdayNav.toFixed(4));
  }, [holding]);

  const metrics = useMemo(
    () => (holding ? computeHoldingMetrics(holding, market, transactions) : null),
    [holding, market, transactions]
  );

  const fundTxs = useMemo(() => {
    if (!holding) return [];
    return transactions
      .filter((t) => t.holdingId === holding.id)
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [holding, transactions]);

  const chartData = useMemo(() => {
    if (!holding || dailyHistory.length === 0) return [];
    const baseNdx = dailyHistory[dailyHistory.length - 1]?.ndxPrice || 1;
    const txByDate = new Set(
      fundTxs.filter((t) => t.type === 'dca' || t.type === 'buy').map((t) => t.date)
    );
    return dailyHistory.slice(-45).map((rec) => {
      const proxyNav = holding.latestNav * Math.pow(rec.ndxPrice / baseNdx, holding.trackingBeta);
      return {
        date: rec.date.slice(5),
        fullDate: rec.date,
        nav: Number(proxyNav.toFixed(4)),
        isBuy: txByDate.has(rec.date),
      };
    });
  }, [holding, dailyHistory, fundTxs]);

  if (!holding || !metrics) return null;

  const account = accounts.find((a) => a.id === holding.accountId);

  return (
    <BottomDrawer
      open={Boolean(holding)}
      onClose={onClose}
      title={holding.fundName}
      subtitle={`${holding.fundCode} · ${account?.name || '默认账户'} · ${holding.purchaseLimitText}`}
      fullHeight
      footer={
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onQuickBuy(holding);
            }}
            className="col-span-2 py-3 rounded-full bg-[#111111] text-white text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95 transition"
          >
            <CalendarClock className="w-4 h-4 text-[#C7E96E]" />
            定投打卡 / 加仓
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onQuickSell(holding);
            }}
            className="py-3 rounded-full bg-[#ECECE9] text-[#111111] text-xs font-semibold flex items-center justify-center gap-1 active:scale-95 transition"
          >
            <TrendingDown className="w-3.5 h-3.5" />
            减仓
          </button>
          <button
            type="button"
            onClick={() => setPanel(panel === 'edit' ? 'overview' : 'edit')}
            className={`py-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1 active:scale-95 transition ${
              panel === 'edit' ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-[#ECECE9] text-[#111111]'
            }`}
          >
            <Pencil className="w-3.5 h-3.5" />
            校正
          </button>
        </div>
      }
    >
      {/* Hero mini summary */}
      <div className="grid grid-cols-3 gap-2 mb-3">
        <div className="rounded-[20px] bg-[#111111] text-white p-3">
          <div className="text-[10px] text-white/60">持有金额</div>
          <div className="text-sm font-bold tabular mt-1">
            {formatCurrency(metrics.currentMarketValue, hideAmount)}
          </div>
        </div>
        <div className="rounded-[20px] bg-[#F4F4F2] p-3">
          <div className="text-[10px] text-[#8A8A86]">持有收益</div>
          <div className="text-sm font-bold tabular mt-1" style={getTrendStyle(metrics.holdingProfit)}>
            {formatCurrency(metrics.holdingProfit, hideAmount, true)}
          </div>
          <div className="text-[10px] tabular font-medium" style={getTrendStyle(metrics.holdingProfitPct)}>
            {formatPercent(metrics.holdingProfitPct)}
          </div>
        </div>
        <div className="rounded-[20px] bg-[#F4F4F2] p-3">
          <div className="text-[10px] text-[#8A8A86]">今日{holding.navStatus === 'updated' ? '收益' : '估算'}</div>
          <div className="text-sm font-bold tabular mt-1" style={getTrendStyle(metrics.todayProfit)}>
            {formatCurrency(metrics.todayProfit, hideAmount, true)}
          </div>
          <div className="text-[10px] tabular font-medium" style={getTrendStyle(metrics.todayProfitPct)}>
            {formatPercent(metrics.todayProfitPct)}
          </div>
        </div>
      </div>

      {/* Specs bar */}
      <div className="grid grid-cols-4 gap-1 py-3 px-2 rounded-[20px] bg-[#F4F4F2] mb-4 text-center">
        <div>
          <div className="text-[10px] text-[#8A8A86]">持仓份额</div>
          <div className="text-xs font-bold text-[#111111] tabular mt-0.5">
            {formatShares(holding.shares, hideAmount)}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[#8A8A86]">持仓均价</div>
          <div className="text-xs font-bold text-[#111111] tabular mt-0.5">{formatNav(holding.avgCost)}</div>
        </div>
        <div>
          <div className="text-[10px] text-[#8A8A86]">最新净值</div>
          <div className="text-xs font-bold text-[#111111] tabular mt-0.5">
            {formatNav(metrics.estimatedNav)}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[#8A8A86]">距上次定投</div>
          <div className="text-xs font-bold text-[#111111] tabular mt-0.5">
            {metrics.daysSinceLastDca !== null ? `${metrics.daysSinceLastDca}天` : '--'}
          </div>
        </div>
      </div>

      {/* Segmented switcher */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#ECECE9] mb-4">
        {[
          { id: 'overview' as const, label: '走势曲线', icon: TrendingUp },
          { id: 'txs' as const, label: `明细 (${fundTxs.length})`, icon: List },
          { id: 'edit' as const, label: '修改持仓', icon: Pencil },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setPanel(id)}
            className={`py-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              panel === id ? 'bg-[#111111] text-white' : 'text-[#8A8A86]'
            }`}
          >
            <Icon className="w-3 h-3" />
            {label}
          </button>
        ))}
      </div>

      {panel === 'overview' && (
        <div className="space-y-3">
          <div className="h-[195px] w-full rounded-[24px] bg-[#F4F4F2] p-3">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 6, bottom: 0, left: -18 }}>
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 10, fill: '#8A8A86' }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={22}
                />
                <YAxis
                  domain={['auto', 'auto']}
                  tick={{ fontSize: 10, fill: '#8A8A86' }}
                  axisLine={false}
                  tickLine={false}
                  width={46}
                  tickFormatter={(v: number) => v.toFixed(2)}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#EAEAE6',
                    borderRadius: '16px',
                    fontSize: '12px',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                  }}
                  formatter={(val: number) => [val.toFixed(4), '净值']}
                />
                <ReferenceLine
                  y={holding.avgCost}
                  stroke="#111111"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
                <Line type="monotone" dataKey="nav" stroke="#111111" strokeWidth={2.2} dot={false} />
                {chartData
                  .filter((d) => d.isBuy)
                  .map((d) => (
                    <ReferenceDot
                      key={d.fullDate}
                      x={d.date}
                      y={d.nav}
                      r={4}
                      fill="#C7E96E"
                      stroke="#111111"
                      strokeWidth={1.5}
                    />
                  ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#8A8A86] px-1">
            <span className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-[#111111] inline-block" /> 成本虚线
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#C7E96E] border border-[#111111] inline-block" /> 买点
              </span>
            </span>
            <span>更新于 {holding.navUpdatedAt || formatDateISO(new Date())}</span>
          </div>

          <button
            type="button"
            onClick={() => {
              if (window.confirm(`确认删除「${holding.fundName}」及其全部流水？`)) {
                deleteHolding(holding.id);
                onClose();
              }
            }}
            className="w-full py-2.5 rounded-full bg-[#FCE8E8] text-[#B32626] text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            删除该持仓
          </button>
        </div>
      )}

      {panel === 'edit' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            modifyHolding({
              holdingId: holding.id,
              shares: parseFloat(editShares) || 0,
              avgCost: parseFloat(editAvgCost) || 0,
              latestNav: parseFloat(editLatestNav) || holding.latestNav,
              yesterdayNav: parseFloat(editYesterdayNav) || holding.yesterdayNav,
            });
            setPanel('overview');
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-2.5">
            <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 block">
              <span className="text-[10px] text-[#8A8A86] block">持仓份额</span>
              <input
                type="number"
                step="0.0001"
                value={editShares}
                onChange={(e) => setEditShares(e.target.value)}
                className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
            <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 block">
              <span className="text-[10px] text-[#8A8A86] block">持仓均价</span>
              <input
                type="number"
                step="0.0001"
                value={editAvgCost}
                onChange={(e) => setEditAvgCost(e.target.value)}
                className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
            <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 block">
              <span className="text-[10px] text-[#8A8A86] block">最新净值</span>
              <input
                type="number"
                step="0.0001"
                value={editLatestNav}
                onChange={(e) => setEditLatestNav(e.target.value)}
                className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
            <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 block">
              <span className="text-[10px] text-[#8A8A86] block">昨日净值</span>
              <input
                type="number"
                step="0.0001"
                value={editYesterdayNav}
                onChange={(e) => setEditYesterdayNav(e.target.value)}
                className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
          </div>
          <button
            type="submit"
            className="w-full py-3 rounded-full bg-[#111111] text-white text-sm font-bold"
          >
            保存持仓修改
          </button>
        </form>
      )}

      {panel === 'txs' && (
        <div className="space-y-2">
          {fundTxs.length === 0 ? (
            <div className="text-xs text-[#8A8A86] text-center py-6">暂无交易记录</div>
          ) : (
            fundTxs.map((tx) => (
              <div
                key={tx.id}
                className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white text-[#111111] font-bold">
                      {tx.type === 'dca' ? '定投' : tx.type === 'buy' ? '加仓' : tx.type === 'sell' ? '减仓' : '底仓'}
                    </span>
                    {tx.status === 'pending' && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FCE89C] text-[#5C4406] font-semibold">
                        在途
                      </span>
                    )}
                    <span className="text-xs font-semibold text-[#111111] tabular">{tx.date}</span>
                  </div>
                  <div className="text-[10px] text-[#8A8A86] mt-1 truncate">{tx.note}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right tabular">
                    <div className="text-xs font-bold text-[#111111]">
                      {tx.type === 'sell' ? '+' : '-'}¥{formatCurrency(tx.amount, hideAmount)}
                    </div>
                    <div className="text-[10px] text-[#8A8A86]">
                      {tx.status === 'confirmed' ? `${tx.shares > 0 ? '+' : ''}${tx.shares.toFixed(2)}份` : '待确认'}
                    </div>
                  </div>
                  {tx.status === 'pending' ? (
                    <button
                      type="button"
                      onClick={() => confirmPendingTransaction(tx.id, holding.latestNav)}
                      className="w-7 h-7 rounded-full bg-[#C7E96E] text-[#1D3B0A] flex items-center justify-center"
                      title="确认份额"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => deleteTransaction(tx.id)}
                      className="p-1 text-[#B0B0AA] hover:text-[#EF5B5B]"
                      title="移除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </BottomDrawer>
  );
};
