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
  Plus,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { BottomDrawer } from '../common/Modal';
import { SlidingSegmentedControl } from '../common/SlidingSegmentedControl';
import { useFundStore } from '../../store/useFundStore';
import {
  fetchFundNavHistory,
  fetchOfficialFundNav,
  searchFundsEastmoney,
  type FundNavHistoryPoint,
} from '../../services/marketApi';
import { computeHoldingMetrics, formatDateISO } from '../../utils/finance';
import {
  formatCurrency,
  formatNav,
  formatPercent,
  formatShares,
  getTrendStyle,
} from '../../utils/format';
import { formatShortNavDate, MARKET_META } from '../../utils/marketRules';
import { getNextValidNavPoint } from '../../utils/pendingSettlement';
import type { Holding, MarketType, WatchlistFund } from '../../types';

interface FundDetailDrawerProps {
  holding: Holding | null;
  watchlistFund?: WatchlistFund | null;
  onClose: () => void;
  onQuickBuy: (holding: Holding) => void;
  onQuickSell: (holding: Holding) => void;
  onQuickAutoDca?: (holding: Holding) => void;
}

export const FundDetailDrawer: React.FC<FundDetailDrawerProps> = ({
  holding,
  watchlistFund,
  onClose,
  onQuickBuy,
  onQuickSell,
  onQuickAutoDca,
}) => {
  const accounts = useFundStore((s) => s.accounts);
  const market = useFundStore((s) => s.market);
  const transactions = useFundStore((s) => s.transactions);
  const dailyHistory = useFundStore((s) => s.dailyHistory);
  const navHistoryByCode = useFundStore((s) => s.navHistoryByCode);
  const hideAmount = useFundStore((s) => s.settings.hideAmount);
  const modifyHolding = useFundStore((s) => s.modifyHolding);
  const deleteHolding = useFundStore((s) => s.deleteHolding);
  const recordDividend = useFundStore((s) => s.recordDividend);
  const confirmPendingTransaction = useFundStore((s) => s.confirmPendingTransaction);
  const resolveNeedsReviewOrder = useFundStore((s) => s.resolveNeedsReviewOrder);
  const calibrateTransactionShares = useFundStore((s) => s.calibrateTransactionShares);
  const deleteTransaction = useFundStore((s) => s.deleteTransaction);

  const [panel, setPanel] = useState<'overview' | 'edit' | 'txs'>('overview');
  const [divOpen, setDivOpen] = useState(false);
  const [divMode, setDivMode] = useState<'cash' | 'reinvest'>('cash');
  const [divAmount, setDivAmount] = useState('');
  const [editFundCode, setEditFundCode] = useState('');
  const [editFundName, setEditFundName] = useState('');
  const [editShares, setEditShares] = useState('');
  const [editAvgCost, setEditAvgCost] = useState('');
  const [editLatestNav, setEditLatestNav] = useState('');
  const [editYesterdayNav, setEditYesterdayNav] = useState('');
  const [editMarketType, setEditMarketType] = useState<MarketType>('a_share');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupMsg, setLookupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const lastLookedUpRef = React.useRef<string>('');
  const [navHistory, setNavHistory] = useState<FundNavHistoryPoint[]>([]);
  const [navHistoryLoading, setNavHistoryLoading] = useState(false);
  const [navHistoryError, setNavHistoryError] = useState<string | null>(null);
  const [navReloadTick, setNavReloadTick] = useState(0);

  const isOpen = Boolean(holding || watchlistFund);

  // Build synthetic Holding proxy when previewing an unheld watchlist fund
  const subjectFund = holding || (watchlistFund
    ? {
        id: `watch-${watchlistFund.code}`,
        fundCode: watchlistFund.code,
        fundName: watchlistFund.name,
        accountId: accounts[0]?.id || 'alipay',
        marketType: watchlistFund.marketType,
        benchmarkId: watchlistFund.benchmarkId,
        shares: 0,
        costBasis: 0,
        avgCost: 0,
        realizedProfit: 0,
        yesterdayNav: watchlistFund.unitNav / (1 + (watchlistFund.dailyChangePct || 0)),
        latestNav: watchlistFund.unitNav,
        navDate: watchlistFund.navDate,
        navStatus: 'updated' as const,
        trackingBeta: watchlistFund.trackingBeta ?? 0.96,
        defaultFeeRate: watchlistFund.defaultFeeRate ?? MARKET_META[watchlistFund.marketType].defaultFeeRate,
        purchaseLimitText: watchlistFund.purchaseLimitText ?? '不限购',
        lastDcaDate: null,
        navUpdatedAt: watchlistFund.navDate,
      }
    : null);

  React.useEffect(() => {
    if (!holding) {
      setPanel('overview');
      return;
    }
    setPanel('overview');
    setEditFundCode(holding.fundCode);
    setEditFundName(holding.fundName);
    setEditShares(holding.shares.toFixed(4));
    setEditAvgCost(holding.avgCost.toFixed(4));
    setEditLatestNav(holding.latestNav.toFixed(4));
    setEditYesterdayNav(holding.yesterdayNav.toFixed(4));
    setEditMarketType(holding.marketType);
    setLookupMsg(null);
    lastLookedUpRef.current = holding.fundCode;
  }, [holding, watchlistFund]);

  const lookupByCode = React.useCallback(async (rawCode: string) => {
    const code = rawCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setLookupMsg({ ok: false, text: '请输入 6 位数字基金代码' });
      return;
    }
    setLookupLoading(true);
    setLookupMsg(null);
    lastLookedUpRef.current = code;
    try {
      const [searchRes, navRes] = await Promise.allSettled([
        searchFundsEastmoney(code, 5500),
        fetchOfficialFundNav(code),
      ]);
      let foundName = '';
      let foundMarket: MarketType | null = null;
      if (searchRes.status === 'fulfilled') {
        const exact = searchRes.value.results.find((r) => r.code === code);
        if (exact?.name) {
          foundName = exact.name;
          foundMarket = exact.marketType;
        }
      }
      if (foundName) {
        setEditFundName(foundName);
      }
      if (foundMarket) {
        setEditMarketType(foundMarket);
      }
      if (navRes.status === 'fulfilled' && navRes.value.unitNav > 0) {
        setEditLatestNav(navRes.value.unitNav.toFixed(4));
        if (navRes.value.prevUnitNav > 0) {
          setEditYesterdayNav(navRes.value.prevUnitNav.toFixed(4));
        }
      }
      if (foundName) {
        setLookupMsg({ ok: true, text: `已识别官方名称：${foundName}` });
      } else if (navRes.status === 'fulfilled') {
        setLookupMsg({ ok: true, text: `已同步净值 ${navRes.value.unitNav.toFixed(4)}（未匹配名称，可手动输入）` });
      } else {
        setLookupMsg({ ok: false, text: `未查到 ${code}，请核对代码或手动填写名称` });
      }
    } catch (err) {
      setLookupMsg({ ok: false, text: err instanceof Error ? err.message : '查询失败，请重试' });
    } finally {
      setLookupLoading(false);
    }
  }, []);

  // 400ms debounced auto-lookup when user edits fund code to a new 6-digit code
  React.useEffect(() => {
    if (panel !== 'edit') return;
    const code = editFundCode.trim();
    if (!/^\d{6}$/.test(code) || code === lastLookedUpRef.current) return;
    const t = window.setTimeout(() => {
      void lookupByCode(code);
    }, 400);
    return () => window.clearTimeout(t);
  }, [panel, editFundCode, lookupByCode]);

  const activeFundCode = subjectFund?.fundCode || '';
  React.useEffect(() => {
    if (!isOpen || !/^\d{6}$/.test(activeFundCode)) {
      setNavHistory([]);
      setNavHistoryError(null);
      setNavHistoryLoading(false);
      return;
    }
    let cancelled = false;
    setNavHistoryLoading(true);
    setNavHistoryError(null);
    fetchFundNavHistory(activeFundCode, 90)
      .then((pts) => {
        if (cancelled) return;
        setNavHistory(pts);
        setNavHistoryLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setNavHistory([]);
        setNavHistoryError(err instanceof Error ? err.message : '官方历史净值拉取失败');
        setNavHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeFundCode, navReloadTick]);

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

  // Real Eastmoney lsjz unit NAV (DWJZ) curve with buy-point dots
  const chartData = useMemo(() => {
    if (!subjectFund || navHistory.length === 0) return [];
    const txByDate = new Set(
      fundTxs.filter((t) => t.type === 'dca' || t.type === 'buy' || t.type === 'init').map((t) => t.date)
    );
    return navHistory.map((pt) => ({
      date: pt.date.slice(5),
      fullDate: pt.date,
      nav: pt.nav,
      isBuy: txByDate.has(pt.date),
    }));
  }, [subjectFund, navHistory, fundTxs]);

  // Always include holding.avgCost inside Y-axis bounds so dashed cost line is never clipped
  const chartYDomain = useMemo<[number, number] | ['auto', 'auto']>(() => {
    if (chartData.length === 0) return ['auto', 'auto'];
    let min = Infinity;
    let max = -Infinity;
    for (const d of chartData) {
      if (d.nav < min) min = d.nav;
      if (d.nav > max) max = d.nav;
    }
    if (holding && holding.avgCost > 0 && Number.isFinite(holding.avgCost)) {
      if (holding.avgCost < min) min = holding.avgCost;
      if (holding.avgCost > max) max = holding.avgCost;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return ['auto', 'auto'];
    const pad = Math.max((max - min) * 0.1, min * 0.005);
    return [Math.max(0, min - pad), max + pad];
  }, [chartData, holding]);

  const _unusedDailyHistoryRef = dailyHistory.length;
  void _unusedDailyHistoryRef;

  if (!isOpen || !subjectFund) return null;

  const meta = MARKET_META[subjectFund.marketType || 'a_share'];
  const account = accounts.find((a) => a.id === subjectFund.accountId);
  const dailyChange =
    holding && metrics
      ? metrics.todayProfitPct
      : watchlistFund?.dailyChangePct ?? 0;

  return (
    <BottomDrawer
      open={isOpen}
      onClose={onClose}
      title={subjectFund.fundName}
      subtitle={`${subjectFund.fundCode} · ${meta.label} · ${meta.confirmRuleText} · 净值日期 ${formatShortNavDate(subjectFund.navDate)}`}
      fullHeight
      footer={
        holding ? (
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const target = holding;
                onClose();
                window.setTimeout(() => onQuickBuy(target), 0);
              }}
              className="py-3 rounded-full bg-[#111111] text-white text-[11px] font-bold flex items-center justify-center gap-1 active:scale-95 transition"
            >
              <TrendingUp className="w-3.5 h-3.5 text-[#C7E96E]" />
              手动加仓
            </button>
            <button
              type="button"
              onClick={() => {
                const target = holding;
                onClose();
                window.setTimeout(() => {
                  if (onQuickAutoDca) onQuickAutoDca(target);
                  else onQuickBuy(target);
                }, 0);
              }}
              className="py-3 rounded-full bg-[#C7E96E] text-[#1D3B0A] text-[11px] font-bold flex items-center justify-center gap-1 active:scale-95 transition"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              设日定投
            </button>
            <button
              type="button"
              onClick={() => {
                const target = holding;
                onClose();
                window.setTimeout(() => onQuickSell(target), 0);
              }}
              className="py-3 rounded-full bg-[#ECECE9] text-[#111111] text-[11px] font-semibold flex items-center justify-center gap-1 active:scale-95 transition"
            >
              <TrendingDown className="w-3.5 h-3.5" />
              减仓
            </button>
            <button
              type="button"
              onClick={() => setPanel(panel === 'edit' ? 'overview' : 'edit')}
              className={`py-3 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1 active:scale-95 transition ${
                panel === 'edit' ? 'bg-[#111111] text-[#C7E96E]' : 'bg-[#ECECE9] text-[#111111]'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
              校正
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClose();
              onQuickBuy(subjectFund);
            }}
            className="w-full py-3.5 rounded-full bg-[#111111] text-[#C7E96E] text-sm font-bold flex items-center justify-center gap-1.5 active:scale-95 transition"
          >
            <Plus className="w-4 h-4" />
            立即定投建仓该基金
          </button>
        )
      }
    >
      {/* Market & rule badge header */}
      <div className="flex items-center flex-wrap gap-1.5 mb-3">
        <span
          className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold"
          style={{ backgroundColor: meta.softBg, color: meta.inkColor }}
        >
          {meta.label}
        </span>
        <span className="px-2.5 py-0.5 rounded-full bg-[#F4F4F2] text-[#111111] text-[10.5px] font-semibold">
          {meta.confirmRuleText}
        </span>
        {holding && (
          <span className="px-2.5 py-0.5 rounded-full bg-[#F4F4F2] text-[#8A8A86] text-[10.5px] font-medium">
            {account?.name || '默认账户'}
          </span>
        )}
      </div>

      {/* Hero summary row */}
      {holding && metrics ? (
        <>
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
              <div className="text-[10px] text-[#8A8A86]">最新日收益</div>
              <div className="text-sm font-bold tabular mt-1" style={getTrendStyle(metrics.todayProfit)}>
                {formatCurrency(metrics.todayProfit, hideAmount, true)}
              </div>
              <div className="text-[10px] tabular font-medium" style={getTrendStyle(metrics.todayProfitPct)}>
                {formatPercent(metrics.todayProfitPct)}
              </div>
            </div>
          </div>

          <div className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 mb-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] tabular">
              <div className="flex items-center gap-3">
                <span className="text-[#8A8A86]">
                  累计收益{' '}
                  <strong style={getTrendStyle(metrics.totalProfit)}>
                    {formatCurrency(metrics.totalProfit, hideAmount, true)}
                  </strong>
                </span>
                <span className="text-[#8A8A86]">
                  已实现{' '}
                  <strong style={getTrendStyle(holding.realizedProfit || 0)}>
                    {formatCurrency(holding.realizedProfit || 0, hideAmount, true)}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDivOpen((v) => !v)}
                className="shrink-0 px-2 py-0.5 rounded-full bg-white text-[#111111] text-[10px] font-bold"
              >
                {divOpen ? '收起' : '+ 记录分红'}
              </button>
            </div>

            {divOpen && (
              <div className="pt-2 border-t border-black/[0.06] space-y-2">
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-full bg-[#ECECE9]">
                  <button
                    type="button"
                    onClick={() => setDivMode('cash')}
                    className={`py-1 rounded-full text-[10px] font-bold ${
                      divMode === 'cash' ? 'bg-[#111111] text-[#C7E96E]' : 'text-[#8A8A86]'
                    }`}
                  >
                    现金分红（计已实现）
                  </button>
                  <button
                    type="button"
                    onClick={() => setDivMode('reinvest')}
                    className={`py-1 rounded-full text-[10px] font-bold ${
                      divMode === 'reinvest' ? 'bg-[#111111] text-[#C7E96E]' : 'text-[#8A8A86]'
                    }`}
                  >
                    红利再投（加份额）
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.01"
                    value={divAmount}
                    onChange={(e) => setDivAmount(e.target.value)}
                    placeholder="输入分红金额 (元)"
                    className="flex-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#111111] tabular focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const amt = parseFloat(divAmount);
                      if (!Number.isFinite(amt) || amt <= 0) return;
                      recordDividend({
                        holdingId: holding.id,
                        mode: divMode,
                        amount: amt,
                        nav: holding.latestNav,
                        date: formatDateISO(new Date()),
                      });
                      setDivAmount('');
                      setDivOpen(false);
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#111111] text-white text-[11px] font-bold shrink-0"
                  >
                    记入
                  </button>
                </div>
              </div>
            )}
          </div>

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
              <div className="text-[10px] text-[#8A8A86]">单位净值</div>
              <div className="text-xs font-bold text-[#111111] tabular mt-0.5">
                {formatNav(holding.latestNav)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#8A8A86]">距上次定投</div>
              <div className="text-xs font-bold text-[#111111] tabular mt-0.5">
                {metrics.daysSinceLastDca !== null ? `${metrics.daysSinceLastDca}天` : '--'}
              </div>
            </div>
          </div>

          <SlidingSegmentedControl
            value={panel}
            onChange={(v) => setPanel(v as typeof panel)}
            variant="dark"
            size="sm"
            className="mb-4"
            ariaLabel="持仓详情视图切换"
            options={[
              {
                value: 'overview',
                label: (
                  <span className="inline-flex items-center justify-center gap-1">
                    <TrendingUp className="w-3 h-3" />
                    走势曲线
                  </span>
                ),
              },
              {
                value: 'txs',
                label: (
                  <span className="inline-flex items-center justify-center gap-1">
                    <List className="w-3 h-3" />
                    明细 ({fundTxs.length})
                  </span>
                ),
              },
              {
                value: 'edit',
                label: (
                  <span className="inline-flex items-center justify-center gap-1">
                    <Pencil className="w-3 h-3" />
                    修改持仓
                  </span>
                ),
              },
            ]}
          />
        </>
      ) : (
        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="rounded-[20px] bg-[#111111] text-white p-3">
            <div className="text-[10px] text-white/60">单位净值</div>
            <div className="text-base font-extrabold tabular mt-0.5">{formatNav(subjectFund.latestNav)}</div>
          </div>
          <div className="rounded-[20px] bg-[#F4F4F2] p-3">
            <div className="text-[10px] text-[#8A8A86]">日涨跌幅</div>
            <div className="text-base font-extrabold tabular mt-0.5" style={getTrendStyle(dailyChange)}>
              {formatPercent(dailyChange)}
            </div>
          </div>
          <div className="rounded-[20px] bg-[#F4F4F2] p-3">
            <div className="text-[10px] text-[#8A8A86]">净值日期</div>
            <div className="text-xs font-bold text-[#111111] tabular mt-1">
              {subjectFund.navDate}
            </div>
          </div>
        </div>
      )}

      {panel === 'overview' && (
        <div className="space-y-3">
          <div className="h-[195px] w-full rounded-[24px] bg-[#F4F4F2] p-3">
            {navHistoryLoading ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-[#8A8A86]">
                <Loader2 className="w-5 h-5 animate-spin text-[#111111]" />
                <span>正在拉取近 90 日官方单位净值 (DWJZ)...</span>
              </div>
            ) : navHistoryError ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-center px-4">
                <div className="text-[11px] text-[#B32626]">{navHistoryError}</div>
                <button
                  type="button"
                  onClick={() => setNavReloadTick((n) => n + 1)}
                  className="px-3 py-1 rounded-full bg-[#111111] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  重试
                </button>
              </div>
            ) : chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-[11px] text-[#8A8A86]">
                暂无可用历史净值曲线
              </div>
            ) : (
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
                    domain={chartYDomain}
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
                    formatter={(val: number) => [val.toFixed(4), '单位净值(DWJZ)']}
                  />
                  {holding && holding.avgCost > 0 && (
                    <ReferenceLine
                      y={holding.avgCost}
                      stroke="#111111"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                  )}
                  <Line type="monotone" dataKey="nav" stroke="#111111" strokeWidth={2.2} dot={false} />
                  {holding &&
                    chartData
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
            )}
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#8A8A86] px-1">
            <span className="flex items-center gap-3">
              {holding ? (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-[#111111] inline-block" /> 成本均价线
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#C7E96E] border border-[#111111] inline-block" /> 买入点
                  </span>
                </>
              ) : (
                <span>暂未持有该基金，建仓后自动叠加成本线与买点</span>
              )}
            </span>
            <span className="tabular">
              {chartData.length > 0
                ? `东财lsjz · ${chartData.length}日`
                : subjectFund.navDate || formatDateISO(new Date())}
            </span>
          </div>

          {holding && (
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
          )}
        </div>
      )}

      {panel === 'edit' && holding && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            modifyHolding({
              holdingId: holding.id,
              fundCode: editFundCode,
              fundName: editFundName,
              shares: parseFloat(editShares) || 0,
              avgCost: parseFloat(editAvgCost) || 0,
              latestNav: parseFloat(editLatestNav) || holding.latestNav,
              yesterdayNav: parseFloat(editYesterdayNav) || holding.yesterdayNav,
              marketType: editMarketType,
            });
            setPanel('overview');
          }}
          className="space-y-3"
        >
          <div className="space-y-2">
            <div className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="text-[10px] text-[#8A8A86] block">基金代码（6位自动识别官方名与净值）</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={editFundCode}
                  onChange={(e) => setEditFundCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  onBlur={() => {
                    if (/^\d{6}$/.test(editFundCode.trim()) && editFundCode.trim() !== lastLookedUpRef.current) {
                      void lookupByCode(editFundCode.trim());
                    }
                  }}
                  placeholder="如 017641"
                  className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={lookupLoading}
                onClick={() => void lookupByCode(editFundCode)}
                className="shrink-0 px-3 py-1.5 rounded-full bg-[#111111] text-[#C7E96E] text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
              >
                {lookupLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                查名称
              </button>
            </div>

            {lookupMsg && (
              <div
                className={`rounded-[12px] px-3 py-1.5 text-[10.5px] font-semibold ${
                  lookupMsg.ok ? 'bg-[#EAF6C9] text-[#1D3B0A]' : 'bg-[#FCE8E8] text-[#9E2A2B]'
                }`}
              >
                {lookupMsg.text}
              </div>
            )}

            <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 block">
              <span className="text-[10px] text-[#8A8A86] block">基金名称（可手动修改）</span>
              <input
                type="text"
                value={editFundName}
                onChange={(e) => setEditFundName(e.target.value)}
                placeholder="输入或自动识别官方基金名称"
                className="w-full bg-transparent text-sm font-bold text-[#111111] mt-0.5 focus:outline-none"
              />
            </label>
          </div>

          <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 block">
            <span className="text-[10px] text-[#8A8A86] block">市场分类 (影响确认规则与资产占比)</span>
            <select
              value={editMarketType}
              onChange={(e) => setEditMarketType(e.target.value as MarketType)}
              className="w-full bg-transparent text-sm font-bold text-[#111111] mt-0.5 focus:outline-none"
            >
              <option value="qdii_us">美股/QDII（T+1确认）</option>
              <option value="qdii_global">海外/全球QDII（T+1确认）</option>
              <option value="a_share">A股（T日确认）</option>
              <option value="hk">港股（T+1确认）</option>
              <option value="gold">黄金（T日确认）</option>
              <option value="bond">债券（T日确认）</option>
            </select>
          </label>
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

      {panel === 'txs' && holding && (
        <div className="space-y-2">
          {fundTxs.length === 0 ? (
            <div className="text-xs text-[#8A8A86] text-center py-6">暂无交易记录</div>
          ) : (
            fundTxs.map((tx) => {
              const nextValidNav = tx.needsReview
                ? getNextValidNavPoint(navHistoryByCode[tx.fundCode], tx.targetNavDate || tx.date)
                : null;
              return (
                <div
                  key={tx.id}
                  className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white text-[#111111] font-bold">
                          {tx.type === 'dca' ? '定投' : tx.type === 'buy' ? '加仓' : tx.type === 'sell' ? '减仓' : '底仓'}
                        </span>
                        {tx.status === 'pending' ? (
                          tx.needsReview ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FCE8E8] text-[#9E2A2B] font-bold">
                              {tx.reviewReason || '该日无净值/可能休市'}
                            </span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FCE89C] text-[#5C4406] font-semibold">
                              在途{tx.autoConfirm !== false ? '·自动确认' : ''} · 预计{formatShortNavDate(tx.confirmDate)}确认
                            </span>
                          )
                        ) : tx.settledBy === 'auto' ? (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#EAF6C9] text-[#1D3B0A] font-bold">
                            自动确认
                          </span>
                        ) : null}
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
                          {tx.status === 'confirmed' ? `${tx.shares > 0 ? '+' : ''}${tx.shares.toFixed(4)}份` : '待确认'}
                        </div>
                      </div>
                      {tx.status === 'pending' && !tx.needsReview ? (
                        <button
                          type="button"
                          onClick={() => {
                            const navBase = holding.latestNav > 0 ? holding.latestNav : tx.nav;
                            const estShares = navBase > 0 ? (tx.amount / (1 + tx.feeRate)) / navBase : 0;
                            const input = window.prompt(
                              `核对确认「${tx.fundName}」\n买入 ¥${tx.amount.toFixed(2)}，留空按官方净值 ${navBase.toFixed(4)} 外扣法自动算份额；或直接输入支付宝实得份额：`,
                              estShares > 0 ? estShares.toFixed(4) : ''
                            );
                            if (input === null) return;
                            const parsedShares = parseFloat(input.trim());
                            confirmPendingTransaction(
                              tx.id,
                              navBase,
                              Number.isFinite(parsedShares) && parsedShares > 0 ? parsedShares : undefined
                            );
                          }}
                          className="px-2.5 h-7 rounded-full bg-[#C7E96E] text-[#1D3B0A] text-[10px] font-bold flex items-center gap-1 shrink-0"
                          title="核对确认份额"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          确认
                        </button>
                      ) : tx.status === 'confirmed' ? (
                        <div className="flex items-center gap-1">
                          {(tx.type === 'buy' || tx.type === 'dca') && (
                            <button
                              type="button"
                              onClick={() => {
                                const input = window.prompt(
                                  `校准实得份额（${tx.fundName} ${tx.confirmDate || tx.date}）\n当前记录：${tx.shares.toFixed(4)} 份，输入支付宝实际确认份额以修正尾差：`,
                                  tx.shares.toFixed(4)
                                );
                                if (input === null) return;
                                const next = parseFloat(input.trim());
                                if (Number.isFinite(next) && next > 0) {
                                  calibrateTransactionShares(tx.id, next);
                                }
                              }}
                              className="px-2 h-6 rounded-full bg-white text-[#111111] text-[9.5px] font-bold border border-black/10 shrink-0"
                            >
                              校准份额
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteTransaction(tx.id)}
                            className="p-1 text-[#B0B0AA] hover:text-[#EF5B5B]"
                            title="移除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {tx.status === 'pending' && tx.needsReview && (
                    <div className="flex items-center gap-1.5 pt-1 border-t border-black/[0.05]">
                      {nextValidNav && (
                        <button
                          type="button"
                          onClick={() =>
                            resolveNeedsReviewOrder(tx.id, nextValidNav.nav, nextValidNav.date)
                          }
                          className="flex-1 py-1.5 rounded-full bg-[#111111] text-[#C7E96E] text-[10px] font-bold"
                        >
                          按次一有效净值确认 ({nextValidNav.date.slice(5)} · {nextValidNav.nav.toFixed(4)})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const navBase = nextValidNav?.nav || holding.latestNav || tx.nav || 1;
                          const input = window.prompt(
                            `手动输入「${tx.fundName}」实得份额（买入 ¥${tx.amount.toFixed(2)}）：`,
                            ((tx.amount / (1 + tx.feeRate)) / navBase).toFixed(4)
                          );
                          if (input === null) return;
                          const parsedShares = parseFloat(input.trim());
                          if (Number.isFinite(parsedShares) && parsedShares > 0) {
                            confirmPendingTransaction(tx.id, navBase, parsedShares);
                          }
                        }}
                        className="px-3 py-1.5 rounded-full bg-white text-[#111111] text-[10px] font-bold border border-black/10"
                      >
                        手动填份额
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </BottomDrawer>
  );
};
