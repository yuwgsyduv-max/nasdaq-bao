import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceDot,
  Legend,
} from 'recharts';
import { ChevronLeft, ChevronRight, Award, RefreshCw } from 'lucide-react';
import { useFundStore } from '../../store/useFundStore';
import { calculateModifiedDietz } from '../../utils/finance';
import {
  formatCompactProfit,
  formatCurrency,
  formatPercent,
  getCalendarHeatStyle,
  getTrendStyle,
} from '../../utils/format';
import { ArcGauge, SPRING_TACTILE } from '../common/TactileUI';
import { SlidingSegmentedControl } from '../common/SlidingSegmentedControl';
import { ReportCardModal } from './ReportCardModal';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const ANNUAL_DCA_GOAL = 30000;

export const ProfitTab: React.FC = () => {
  const dailyHistory = useFundStore((s) => s.dailyHistory);
  const holdings = useFundStore((s) => s.holdings);
  const transactions = useFundStore((s) => s.transactions);
  const accounts = useFundStore((s) => s.accounts);
  const settings = useFundStore((s) => s.settings);
  const updateSettings = useFundStore((s) => s.updateSettings);
  const backfillProfitCalendar = useFundStore((s) => s.backfillProfitCalendar);

  const calendarDateMode: 'fsrq' | 'update' = settings.calendarDateMode === 'update' ? 'update' : 'fsrq';
  const [backfilling, setBackfilling] = useState(false);

  const [subTab, setSubTab] = useState<'calendar' | 'smile'>('calendar');
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(
    dailyHistory[dailyHistory.length - 1]?.date || null
  );
  const [reportOpen, setReportOpen] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const breakdownRef = React.useRef<HTMLElement>(null);

  const runBackfill = React.useCallback(
    (mode: 'fsrq' | 'update') => {
      if (holdings.length === 0) return;
      setBackfilling(true);
      setSyncProgress({ done: 0, total: new Set(holdings.map((h) => h.fundCode)).size });
      void backfillProfitCalendar(mode, (done, total) => setSyncProgress({ done, total }))
        .finally(() => {
          setBackfilling(false);
        });
    },
    [holdings, backfillProfitCalendar]
  );

  const autoBackfilledKeyRef = React.useRef<string>('');

  React.useEffect(() => {
    if (holdings.length === 0 || backfilling) return;
    const latestRec = dailyHistory[dailyHistory.length - 1];
    const coveredCount = latestRec?.breakdowns?.length ?? 0;
    const activeHoldings = holdings.filter((h) => h.shares > 0.0001);
    const activeHoldingsCount = activeHoldings.length;
    const key = `${calendarDateMode}:${activeHoldings.map((h) => h.fundCode).sort().join(',')}`;
    if (
      autoBackfilledKeyRef.current !== key &&
      (dailyHistory.length === 0 || (activeHoldingsCount > 0 && coveredCount < activeHoldingsCount))
    ) {
      autoBackfilledKeyRef.current = key;
      runBackfill(calendarDateMode);
    }
  }, [holdings, dailyHistory, backfilling, calendarDateMode, runBackfill]);

  const historyMap = useMemo(() => {
    const map = new Map<string, (typeof dailyHistory)[number]>();
    dailyHistory.forEach((r) => map.set(r.date, r));
    return map;
  }, [dailyHistory]);

  const dcaDatesSet = useMemo(() => {
    const set = new Set<string>();
    transactions
      .filter((t) => t.type === 'dca' || t.type === 'buy')
      .forEach((t) => set.add(t.date));
    return set;
  }, [transactions]);

  const totalInvested = useMemo(() => {
    const last = dailyHistory[dailyHistory.length - 1];
    if (last && last.totalPrincipal > 0) return last.totalPrincipal;
    return transactions
      .filter((t) => t.type === 'dca' || t.type === 'buy' || t.type === 'init')
      .reduce((acc, t) => acc + t.amount, 0);
  }, [dailyHistory, transactions]);

  const monthKey = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;
  const monthRecords = useMemo(
    () => dailyHistory.filter((r) => r.date.startsWith(monthKey)),
    [dailyHistory, monthKey]
  );

  const monthStats = useMemo(() => {
    const totalProfit = monthRecords.reduce((a, r) => a + r.dailyProfit, 0);
    const positiveDays = monthRecords.filter((r) => r.dailyProfit > 0.01).length;
    const negativeDays = monthRecords.filter((r) => r.dailyProfit < -0.01).length;
    const activeDays = positiveDays + negativeDays;
    const winRatePct = activeDays > 0 ? (positiveDays / activeDays) * 100 : 0;
    const maxAbs = monthRecords.reduce((m, r) => Math.max(m, Math.abs(r.dailyProfit)), 120);

    const startDate = `${monthKey}-01`;
    const lastDay = new Date(viewYear, viewMonth + 1, 0).getDate();
    const endDate = `${monthKey}-${String(lastDay).padStart(2, '0')}`;
    const firstRec = monthRecords[0];
    const startValue = firstRec ? Math.max(0, firstRec.totalMarketValue - firstRec.dailyProfit) : 0;
    const monthCashFlows = transactions
      .filter(
        (t) =>
          t.status === 'confirmed' &&
          t.date.startsWith(monthKey) &&
          (t.type === 'buy' || t.type === 'dca' || t.type === 'sell')
      )
      .map((t) => ({
        date: t.date,
        amount: t.type === 'sell' ? -Math.abs(t.amount) : Math.abs(t.amount),
      }));

    // Modified Dietz time-weighted monthly return (prevents distortion from big mid-month buys/sells)
    const monthReturnPct = calculateModifiedDietz({
      startValue,
      periodProfit: totalProfit,
      startDate,
      endDate,
      cashFlows: monthCashFlows,
    });

    let benchFactor = 1;
    monthRecords.forEach((r) => {
      benchFactor *= 1 + r.ndxChangePct;
    });
    const benchmarkPct = monthRecords.length > 0 ? benchFactor - 1 : 0;

    return {
      totalProfit,
      positiveDays,
      negativeDays,
      activeDays,
      winRatePct,
      maxAbs,
      monthReturnPct,
      benchmarkPct,
    };
  }, [monthRecords, monthKey, viewYear, viewMonth, transactions]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const startWeekday = (firstDay.getDay() + 6) % 7;
    const cells: Array<{ day: number | null; dateStr: string | null }> = [];
    for (let i = 0; i < startWeekday; i++) cells.push({ day: null, dateStr: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        dateStr: `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const selectedRecord = selectedDate ? historyMap.get(selectedDate) : null;
  const selectedDayTxs = useMemo(
    () => (selectedDate ? transactions.filter((t) => t.date === selectedDate) : []),
    [transactions, selectedDate]
  );

  const smileCurveData = useMemo(() => {
    if (dailyHistory.length === 0) return [];
    const firstNdx = dailyHistory[0]?.ndxPrice || 1;
    let cumUnits = 0;
    let cumCash = 0;
    return dailyHistory.map((r) => {
      const dayBuys = transactions.filter(
        (t) => t.date === r.date && (t.type === 'buy' || t.type === 'dca' || t.type === 'init')
      );
      dayBuys.forEach((t) => {
        cumCash += t.amount;
        cumUnits += t.amount / Math.max(1, r.ndxPrice);
      });
      const avgCostNdx = cumUnits > 0 ? cumCash / cumUnits : firstNdx;
      return {
        date: r.date.slice(5),
        fullDate: r.date,
        ndxPrice: Math.round(r.ndxPrice),
        costLine: Math.round(avgCostNdx),
        isBuy: dcaDatesSet.has(r.date),
      };
    });
  }, [dailyHistory, transactions, dcaDatesSet]);

  const principalVsMvData = useMemo(
    () =>
      dailyHistory.map((r) => ({
        date: r.date.slice(5),
        principal: Math.round(r.totalPrincipal),
        marketValue: Math.round(r.totalMarketValue),
      })),
    [dailyHistory]
  );

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else setViewMonth((m) => m - 1);
  };
  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else setViewMonth((m) => m + 1);
  };

  const monthLabel = `${viewYear}年${viewMonth + 1}月`;
  const goalProgress = Math.min(1, totalInvested / ANNUAL_DCA_GOAL);

  return (
    <div className="pb-[calc(104px+env(safe-area-inset-bottom,0px))] space-y-3.5">
      {/* Dual-tone Header */}
      <header className="px-4 pt-safe flex items-start justify-between gap-2">
        <div>
          <div className="text-[11px] font-semibold text-[#8A8A86] mb-0.5">定投轨迹与复盘</div>
          <h1 className="text-[24px] leading-tight tracking-tight">
            <span className="text-[#8A8A86] font-medium">我的 </span>
            <span className="text-[#111111] font-extrabold">收益与曲线</span>
          </h1>
        </div>
        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={() => setReportOpen(true)}
          className="mt-1 px-3.5 py-2 rounded-full bg-[#111111] text-[#C7E96E] text-xs font-bold flex items-center gap-1.5 shrink-0"
        >
          <Award className="w-3.5 h-3.5" />
          战报
        </motion.button>
      </header>

      {/* Sliding Segmented Control */}
      <div className="px-4">
        <SlidingSegmentedControl
          value={subTab}
          onChange={setSubTab}
          variant="dark"
          ariaLabel="收益视图切换"
          options={[
            { value: 'calendar', label: '收益日历' },
            { value: 'smile', label: '微笑曲线' },
          ]}
        />
      </div>

      <div className="px-4 space-y-3.5">
        <AnimatePresence mode="wait">
          {subTab === 'calendar' ? (
            <motion.div
              key="calendar-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={SPRING_TACTILE}
              className="space-y-3.5"
            >
              {/* Calendar Soft Card */}
              <section className="soft-card rounded-[28px] p-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <SlidingSegmentedControl
                    value={calendarDateMode}
                    onChange={(mode) => {
                      updateSettings({ calendarDateMode: mode });
                      runBackfill(mode);
                    }}
                    variant="light"
                    size="sm"
                    fullWidth={false}
                    ariaLabel="收益日历日期口径"
                    options={[
                      { value: 'fsrq', label: '净值日' },
                      { value: 'update', label: '更新日' },
                    ]}
                  />

                  <div className="flex items-center gap-1.5">
                    {syncProgress && (
                      <span className="text-[10px] font-semibold text-[#8A8A86] tabular">
                        {syncProgress.done}/{syncProgress.total} {backfilling ? '同步中' : '已同步'}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={backfilling || holdings.length === 0}
                      onClick={() => runBackfill(calendarDateMode)}
                      aria-label="回填历史净值"
                      title="回填历史净值"
                      className="w-7 h-7 rounded-full bg-[#F4F4F2] text-[#111111] flex items-center justify-center disabled:opacity-45"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${backfilling ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between mb-3">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    onClick={handlePrevMonth}
                    className="w-8 h-8 rounded-full bg-[#F4F4F2] text-[#111111] flex items-center justify-center"
                    aria-label="上个月"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </motion.button>
                  <div className="text-sm font-extrabold text-[#111111] tabular">{monthLabel}</div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    onClick={handleNextMonth}
                    className="w-8 h-8 rounded-full bg-[#F4F4F2] text-[#111111] flex items-center justify-center"
                    aria-label="下个月"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </motion.button>
                </div>

                {/* Month summary pills */}
                <div className="grid grid-cols-3 gap-2 mb-3">
                  <div className="rounded-[18px] bg-[#F4F4F2] px-2 py-2 text-center">
                    <div className="text-[10px] text-[#8A8A86]">本月盈亏</div>
                    <div
                      className="text-[13px] font-extrabold tabular mt-0.5 leading-tight"
                      style={getTrendStyle(monthStats.totalProfit)}
                    >
                      {formatCurrency(monthStats.totalProfit, settings.hideAmount, true)}
                    </div>
                    <div
                      className="text-[9.5px] font-bold tabular mt-0.5 leading-none"
                      style={monthStats.monthReturnPct !== null ? getTrendStyle(monthStats.monthReturnPct) : undefined}
                    >
                      {monthStats.monthReturnPct !== null ? formatPercent(monthStats.monthReturnPct) : '--'}
                    </div>
                  </div>
                  <div className="rounded-[18px] bg-[#F4F4F2] px-2 py-2 text-center flex flex-col justify-center">
                    <div className="text-[10px] text-[#8A8A86]">盈亏天数</div>
                    <div className="text-xs font-extrabold text-[#111111] tabular mt-1">
                      <span style={{ color: 'var(--color-up)' }}>{monthStats.positiveDays}</span>
                      <span className="text-[#B0B0AA] mx-1">/</span>
                      <span style={{ color: 'var(--color-down)' }}>{monthStats.negativeDays}</span>
                    </div>
                  </div>
                  <div className="rounded-[18px] bg-[#111111] text-white px-2 py-2 text-center flex flex-col justify-center">
                    <div className="text-[10px] text-white/55">月度胜率</div>
                    <div className="text-sm font-extrabold text-[#C7E96E] tabular mt-0.5">
                      {monthStats.winRatePct.toFixed(0)}%
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1 mb-1.5 text-center">
                  {WEEKDAYS.map((w) => (
                    <div key={w} className="text-[10px] font-semibold text-[#B0B0AA]">
                      {w}
                    </div>
                  ))}
                </div>

                {/* 3-tier soft pastel cells with top-right DCA dot */}
                <div className="grid grid-cols-7 gap-1.5">
                  {calendarCells.map((cell, idx) => {
                    if (!cell.day || !cell.dateStr) {
                      return <div key={`e-${idx}`} className="h-[46px]" />;
                    }
                    const rec = historyMap.get(cell.dateStr);
                    const isSelected = selectedDate === cell.dateStr;
                    const hasDca = dcaDatesSet.has(cell.dateStr);
                    const heat = rec
                      ? getCalendarHeatStyle(rec.dailyProfit, monthStats.maxAbs, settings.colorScheme)
                      : { backgroundColor: '#F4F4F2', color: '#B0B0AA' };

                    return (
                      <motion.button
                        key={cell.dateStr}
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        onClick={() => {
                          setSelectedDate(cell.dateStr);
                          window.setTimeout(() => {
                            breakdownRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                          }, 80);
                        }}
                        className={`relative h-[46px] rounded-[13px] pt-0.5 px-0.5 flex flex-col items-center justify-center tabular transition-shadow ${
                          isSelected ? 'ring-2 ring-[#111111] ring-offset-1 ring-offset-white' : ''
                        }`}
                        style={{
                          backgroundColor: rec ? heat.backgroundColor : '#F7F7F5',
                          color: rec ? heat.color : '#B0B0AA',
                        }}
                      >
                        <span className="text-[11px] font-bold leading-none">{cell.day}</span>
                        {rec && (
                          <span className="text-[9px] font-bold mt-1 leading-none tracking-tight">
                            {formatCompactProfit(rec.dailyProfit, settings.hideAmount)}
                          </span>
                        )}
                        {hasDca && (
                          <span className="absolute right-1.5 top-1.5 w-1 h-1 rounded-full bg-[#111111]" />
                        )}
                      </motion.button>
                    );
                  })}
                </div>

                <div className="mt-3 flex items-center justify-between text-[10px] text-[#8A8A86] px-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#111111] inline-block" />
                    右上角黑点表示当日有定投/加仓
                  </span>
                  <span>点击任意日期复盘</span>
                </div>
              </section>

              {/* Selected Day Breakdown Card */}
              <AnimatePresence mode="wait">
                {selectedDate && (
                  <motion.section
                    ref={breakdownRef}
                    key={selectedDate}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={SPRING_TACTILE}
                    className="soft-card rounded-[24px] p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[#111111] tabular">
                        {selectedDate} 复盘
                      </span>
                      {selectedRecord ? (
                        <span
                          className="text-xs font-extrabold tabular"
                          style={getTrendStyle(selectedRecord.dailyProfit)}
                        >
                          {formatCurrency(selectedRecord.dailyProfit, settings.hideAmount, true)} (
                          {formatPercent(selectedRecord.dailyReturnPct)})
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#8A8A86]">休市 / 暂无数据</span>
                      )}
                    </div>

                    {selectedRecord && selectedRecord.breakdowns.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-[#EAEAE6]">
                        <div className="text-[10px] font-semibold text-[#8A8A86]">
                          当日持仓盈亏明细（{selectedRecord.breakdowns.length}只）
                        </div>
                        {selectedRecord.breakdowns.map((b) => {
                          const acc = accounts.find((a) => a.id === b.accountId);
                          return (
                            <div
                              key={`${b.holdingId}-${selectedDate}`}
                              className="flex items-center justify-between text-xs py-0.5 gap-2"
                            >
                              <span className="text-[#111111] font-medium truncate">
                                {b.fundName}
                                {acc?.name && (
                                  <span className="text-[10px] text-[#8A8A86] ml-1.5">{acc.name}</span>
                                )}
                              </span>
                              <span
                                className="tabular font-bold shrink-0 text-[11px]"
                                style={getTrendStyle(b.profit)}
                              >
                                {formatCurrency(b.profit, settings.hideAmount, true)}
                                <span className="text-[10px] font-semibold opacity-80 ml-1">
                                  ({formatPercent(b.changePct)})
                                </span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {selectedDayTxs.length > 0 && (
                      <div className="pt-2 border-t border-[#EAEAE6] space-y-1.5">
                        {selectedDayTxs.map((tx) => {
                          const label = tx.type === 'sell' ? '减仓' : tx.type === 'dca' ? '定投' : '加仓';
                          return (
                            <div key={tx.id} className="flex items-center justify-between text-[11px] gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[#8A8A86] truncate">
                                <span className="px-2 py-0.5 rounded-full bg-[#ECECE9] text-[#111111] text-[9.5px] font-bold shrink-0">
                                  {label}
                                </span>
                                <span className="truncate">{tx.fundName}</span>
                              </span>
                              <span className="tabular font-bold text-[#111111] shrink-0">
                                {label} ¥{formatCurrency(tx.amount, settings.hideAmount)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </motion.section>
                )}
              </AnimatePresence>
            </motion.div>
          ) : (
            <motion.div
              key="smile-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={SPRING_TACTILE}
              className="space-y-3.5"
            >
              {/* Thick Rounded-Cap Arc Gauge for Annual DCA Target */}
              <section className="soft-card rounded-[28px] p-5 flex flex-col items-center">
                <div className="w-full flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-[#111111]">年度定投目标达成</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#EAF6C9] text-[#1D3B0A] text-[10px] font-bold tabular">
                    目标 ¥{(ANNUAL_DCA_GOAL / 10000).toFixed(1)}万
                  </span>
                </div>

                <ArcGauge
                  progress={goalProgress}
                  size={200}
                  strokeWidth={16}
                  gradientId="dcaGoalGrad"
                  gradientColors={['#111111', '#C7E96E']}
                  centerLabel="已累计投入"
                  centerValue={`${(goalProgress * 100).toFixed(0)}%`}
                  subLabel={
                    settings.hideAmount
                      ? '****'
                      : `¥${Math.round(totalInvested).toLocaleString('zh-CN')} / ¥${ANNUAL_DCA_GOAL.toLocaleString('zh-CN')}`
                  }
                />
              </section>

              {/* Smile Curve */}
              <section className="soft-card rounded-[28px] p-4">
                <div className="mb-2.5">
                  <h2 className="text-sm font-bold text-[#111111]">多资产定投微笑曲线与成本线</h2>
                  <p className="text-[11px] text-[#8A8A86]">牛油果绿圆点为定投买点，虚线为综合成本线</p>
                </div>
                <div className="h-[205px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={smileCurveData} margin={{ top: 8, right: 6, left: -16, bottom: 0 }}>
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
                        width={46}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#EAEAE6',
                          borderRadius: '16px',
                          fontSize: '12px',
                          boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Line
                        name="纳指100"
                        type="monotone"
                        dataKey="ndxPrice"
                        stroke="#111111"
                        strokeWidth={2.2}
                        dot={false}
                      />
                      <Line
                        name="综合成本线"
                        type="monotone"
                        dataKey="costLine"
                        stroke="#8A8A86"
                        strokeDasharray="4 4"
                        strokeWidth={1.8}
                        dot={false}
                      />
                      {smileCurveData
                        .filter((d) => d.isBuy)
                        .map((d) => (
                          <ReferenceDot
                            key={d.fullDate}
                            x={d.date}
                            y={d.ndxPrice}
                            r={3.8}
                            fill="#C7E96E"
                            stroke="#111111"
                            strokeWidth={1.4}
                          />
                        ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </section>

              {/* Principal vs Market Value */}
              <section className="soft-card rounded-[28px] p-4">
                <div className="mb-2.5">
                  <h2 className="text-sm font-bold text-[#111111]">累计本金 vs 总市值</h2>
                  <p className="text-[11px] text-[#8A8A86]">长期坚持复利生长曲线</p>
                </div>
                <div className="h-[180px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={principalVsMvData} margin={{ top: 8, right: 6, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="avocadoArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#C7E96E" stopOpacity={0.55} />
                          <stop offset="100%" stopColor="#C7E96E" stopOpacity={0.02} />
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
                        tick={{ fontSize: 10, fill: '#8A8A86' }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                        tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#EAEAE6',
                          borderRadius: '16px',
                          fontSize: '12px',
                        }}
                        formatter={(v: number, name: string) => [
                          settings.hideAmount ? '****' : `¥${v.toLocaleString('zh-CN')}`,
                          name,
                        ]}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Area
                        name="总市值"
                        type="monotone"
                        dataKey="marketValue"
                        stroke="#111111"
                        strokeWidth={2.2}
                        fill="url(#avocadoArea)"
                      />
                      <Line
                        name="累计本金"
                        type="monotone"
                        dataKey="principal"
                        stroke="#8A8A86"
                        strokeDasharray="4 4"
                        strokeWidth={1.6}
                        dot={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <ReportCardModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        monthLabel={monthLabel}
        monthProfit={monthStats.totalProfit}
        monthReturnPct={monthStats.monthReturnPct ?? 0}
        benchmarkPct={monthStats.benchmarkPct}
        winRatePct={monthStats.winRatePct}
        positiveDays={monthStats.positiveDays}
        totalDays={monthStats.activeDays}
        dcaDays={dcaDatesSet.size}
        hideAmount={settings.hideAmount}
      />
    </div>
  );
};
