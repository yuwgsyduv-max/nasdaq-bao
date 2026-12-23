import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';
import {
  Plus,
  Trash2,
  CheckCircle2,
  Download,
  Upload,
  FileSpreadsheet,
  Clock,
  ArrowLeftRight,
  Wifi,
  ChevronDown,
  RefreshCw,
  Scale,
  Pencil,
  Check,
} from 'lucide-react';
import { useFundStore } from '../../store/useFundStore';
import {
  calculateBreakEvenGain,
  calculateDcaCompound,
  calculateTopUpProjection,
  formatDateISO,
} from '../../utils/finance';
import { getNextAutoDcaDate } from '../../utils/autoDca';
import {
  escapeCsvCell,
  formatCurrency,
  formatNav,
  formatPercent,
  getTrendStyle,
} from '../../utils/format';
import {
  TEXT_LLM_PRESETS,
  testTextLlmConnectivity,
  type TextLlmPresetId,
} from '../../services/ocrTextLlmService';
import { BottomDrawer } from '../common/Modal';
import { FundPicker } from '../common/FundPicker';
import { ObsidianToggle, TactileStepper } from '../common/TactileUI';
import { MARKET_META } from '../../utils/marketRules';
import type { AutoInvestPlan, ExportPayload, MarketType, PlanFrequency } from '../../types';

const FREQ_LABELS: Record<PlanFrequency, string> = {
  daily: '每个交易日',
  weekly: '每周',
  biweekly: '每两周',
  monthly: '每月',
};
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export const ToolsTab: React.FC = () => {
  const accounts = useFundStore((s) => s.accounts);
  const holdings = useFundStore((s) => s.holdings);
  const transactions = useFundStore((s) => s.transactions);
  const plans = useFundStore((s) => s.plans);
  const settings = useFundStore((s) => s.settings);

  const addPlan = useFundStore((s) => s.addPlan);
  const updatePlan = useFundStore((s) => s.updatePlan);
  const togglePlanActive = useFundStore((s) => s.togglePlanActive);
  const deletePlan = useFundStore((s) => s.deletePlan);
  const confirmPendingTransaction = useFundStore((s) => s.confirmPendingTransaction);
  const toggleColorScheme = useFundStore((s) => s.toggleColorScheme);
  const updateSettings = useFundStore((s) => s.updateSettings);
  const buildExportPayload = useFundStore((s) => s.buildExportPayload);
  const importBackupPayload = useFundStore((s) => s.importBackupPayload);
  const clearAllData = useFundStore((s) => s.clearAllData);
  const calibrateAllHoldingsNamesAndNavs = useFundStore((s) => s.calibrateAllHoldingsNamesAndNavs);
  const showToast = useFundStore((s) => s.showToast);

  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearAlsoSettings, setClearAlsoSettings] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [calibratingAll, setCalibratingAll] = useState(false);
  const [llmTesting, setLlmTesting] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [newPlanCode, setNewPlanCode] = useState(holdings[0]?.fundCode || '');
  const [newPlanName, setNewPlanName] = useState(holdings[0]?.fundName || '');
  const [newPlanMarketType, setNewPlanMarketType] = useState<MarketType>(holdings[0]?.marketType || 'qdii_us');
  const [newPlanAccount, setNewPlanAccount] = useState(holdings[0]?.accountId || accounts[0]?.id || 'alipay');
  const [newPlanFreq, setNewPlanFreq] = useState<PlanFrequency>('daily');
  const [newPlanDow, setNewPlanDow] = useState(4);
  const [newPlanDom, setNewPlanDom] = useState(15);
  const [newPlanAmount, setNewPlanAmount] = useState('100');
  const [newPlanFeePct, setNewPlanFeePct] = useState('0.12');
  const [newPlanStartDate, setNewPlanStartDate] = useState(formatDateISO(new Date()));
  const [newPlanActive, setNewPlanActive] = useState(true);

  const openCreatePlanModal = () => {
    setEditingPlanId(null);
    const first = holdings[0];
    setNewPlanCode(first?.fundCode || '');
    setNewPlanName(first?.fundName || '');
    setNewPlanMarketType(first?.marketType || 'qdii_us');
    setNewPlanAccount(first?.accountId || accounts[0]?.id || 'alipay');
    setNewPlanFreq('daily');
    setNewPlanDow(4);
    setNewPlanDom(15);
    setNewPlanAmount('100');
    setNewPlanFeePct(first ? ((first.defaultFeeRate ?? 0.0012) * 100).toFixed(2) : '0.12');
    setNewPlanStartDate(formatDateISO(new Date()));
    setNewPlanActive(true);
    setPlanModalOpen(true);
  };

  const openEditPlanModal = (p: AutoInvestPlan) => {
    setEditingPlanId(p.id);
    setNewPlanCode(p.fundCode);
    setNewPlanName(p.fundName);
    setNewPlanMarketType(p.marketType || 'qdii_us');
    setNewPlanAccount(p.accountId);
    setNewPlanFreq(p.frequency);
    setNewPlanDow(p.dayOfWeek ?? 4);
    setNewPlanDom(p.dayOfMonth ?? 15);
    setNewPlanAmount(String(p.amount));
    setNewPlanFeePct((p.feeRate * 100).toFixed(2));
    setNewPlanStartDate(p.startDate || formatDateISO(new Date()));
    setNewPlanActive(p.active);
    setPlanModalOpen(true);
  };

  const [calcTab, setCalcTab] = useState<'topup' | 'compound' | 'rebalance' | 'breakeven'>('topup');
  const [calcHoldingId, setCalcHoldingId] = useState(holdings[0]?.id || '');
  const [topUpMode, setTopUpMode] = useState<'amount' | 'target'>('amount');
  const [topUpAmount, setTopUpAmount] = useState(2000);
  const [targetCost, setTargetCost] = useState('');
  const [lossPctInput, setLossPctInput] = useState('15');
  const [sipAmount, setSipAmount] = useState('1000');
  const [sipPeriodsPerYear, setSipPeriodsPerYear] = useState('12');
  const [sipReturnPct, setSipReturnPct] = useState('12');
  const [sipYears, setSipYears] = useState('10');
  const [targetWeights, setTargetWeights] = useState<Record<MarketType, number>>({
    qdii_us: 60,
    qdii_global: 10,
    a_share: 15,
    hk: 5,
    gold: 5,
    bond: 5,
  });

  const fileImportRef = useRef<HTMLInputElement>(null);
  const todayStr = formatDateISO(new Date());

  const pendingTxs = transactions.filter((t) => t.status === 'pending');

  const selectedCalcHolding = holdings.find((h) => h.id === calcHoldingId) || holdings[0];
  const topUpResult = useMemo(() => {
    if (!selectedCalcHolding) return null;
    if (topUpMode === 'amount') {
      return calculateTopUpProjection({
        currentShares: selectedCalcHolding.shares,
        currentAvgCost: selectedCalcHolding.avgCost,
        currentNav: selectedCalcHolding.latestNav,
        addAmount: topUpAmount,
        feeRate: selectedCalcHolding.defaultFeeRate,
      });
    }
    return calculateTopUpProjection({
      currentShares: selectedCalcHolding.shares,
      currentAvgCost: selectedCalcHolding.avgCost,
      currentNav: selectedCalcHolding.latestNav,
      targetAvgCost: parseFloat(targetCost) || 0,
      feeRate: selectedCalcHolding.defaultFeeRate,
    });
  }, [selectedCalcHolding, topUpMode, topUpAmount, targetCost]);

  const breakEvenGain = calculateBreakEvenGain(parseFloat(lossPctInput) || 0);
  const compoundResult = useMemo(
    () =>
      calculateDcaCompound({
        amountPerPeriod: parseFloat(sipAmount) || 0,
        periodsPerYear: parseInt(sipPeriodsPerYear, 10) || 12,
        expectedAnnualReturnPct: parseFloat(sipReturnPct) || 0,
        years: parseFloat(sipYears) || 1,
      }),
    [sipAmount, sipPeriodsPerYear, sipReturnPct, sipYears]
  );

  const handleExportJson = () => {
    const payload = buildExportPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nasdaq-bao-backup-${todayStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    const nowLabel = `${todayStr} ${new Date().toTimeString().slice(0, 5)}`;
    updateSettings({ lastBackupAt: nowLabel });
    showToast('已导出 JSON 备份');
  };

  const handleExportCsv = () => {
    const header = ['日期', '类型', '状态', '账户', '基金代码', '基金名称', '金额', '手续费', '净值', '份额', '备注'];
    const lines = [header.join(',')];
    transactions.forEach((tx) => {
      const accName = accounts.find((a) => a.id === tx.accountId)?.name || tx.accountId;
      lines.push(
        [
          tx.date,
          tx.type,
          tx.status,
          accName,
          tx.fundCode,
          tx.fundName,
          tx.amount.toFixed(2),
          tx.fee.toFixed(2),
          tx.nav.toFixed(4),
          tx.shares.toFixed(4),
          tx.note || '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    });
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nasdaq-bao-transactions-${todayStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出 CSV 交易流水');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as ExportPayload;
      importBackupPayload(parsed);
    } catch {
      showToast('备份文件格式有误', 'error');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="pb-[calc(9.5rem+env(safe-area-inset-bottom,0px))] space-y-4">
      <header className="px-4 pt-safe">
        <div className="text-[11px] font-semibold text-[#8A8A86] mb-0.5">计划 · 计算 · 备份</div>
        <h1 className="text-[24px] leading-tight tracking-tight">
          <span className="text-[#8A8A86] font-medium">养基 </span>
          <span className="text-[#111111] font-extrabold">工具与设置</span>
        </h1>
      </header>

      <div className="px-4 space-y-3.5">
        {/* In-transit queue */}
        {pendingTxs.length > 0 && (
          <section className="soft-card rounded-[24px] p-4 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#5C4406]">
              <Clock className="w-4 h-4" />
              在途待确认 ({pendingTxs.length})
            </div>
            {pendingTxs.map((tx) => {
              const h = holdings.find((it) => it.id === tx.holdingId);
              return (
                <div
                  key={tx.id}
                  className="rounded-[16px] bg-[#FCE89C]/45 px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#111111] truncate">{tx.fundName}</div>
                    <div className="text-[10px] text-[#5C4406] tabular mt-0.5">
                      {tx.date} · ¥{tx.amount.toFixed(2)} {tx.confirmDate ? `· 预计${tx.confirmDate.slice(5)}确认` : ''}
                      {tx.source === 'auto_dca' ? ' · 自动定投' : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => confirmPendingTransaction(tx.id, h?.latestNav ?? tx.nav)}
                    className="shrink-0 px-3 py-1 rounded-full bg-[#111111] text-[#C7E96E] text-[11px] font-bold flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> 确认
                  </button>
                </div>
              );
            })}
          </section>
        )}

        {/* Auto-invest Plans Card */}
        <section className="soft-card rounded-[28px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#111111]">自动定投计划</h2>
              <p className="text-[10px] text-[#8A8A86] mt-0.5">
                按交易日自动生成在途订单，净值公布后自动转正
              </p>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={openCreatePlanModal}
              className="px-3 py-1.5 rounded-full bg-[#111111] text-white text-[11px] font-bold flex items-center gap-0.5 shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#C7E96E]" /> 新建
            </motion.button>
          </div>
          {plans.length === 0 ? (
            <div className="text-xs text-[#8A8A86] text-center py-4">
              暂无自动定投计划，点击右上角「新建」或底部「+ → 自动定投」添加
            </div>
          ) : (
            <div className="space-y-2">
              {plans.map((p) => {
                const acc = accounts.find((a) => a.id === p.accountId);
                const freqText =
                  p.frequency === 'weekly' || p.frequency === 'biweekly'
                    ? `${FREQ_LABELS[p.frequency]}${WEEKDAY_NAMES[p.dayOfWeek ?? 1]}`
                    : p.frequency === 'monthly'
                      ? `每月${p.dayOfMonth ?? 1}日`
                      : '每交易日';
                const nextDate = getNextAutoDcaDate(p, todayStr);
                const executedCount = p.totalExecutedCount ?? p.totalCheckIns ?? 0;
                return (
                  <div
                    key={p.id}
                    className="rounded-[20px] bg-[#F4F4F2] px-3.5 py-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs font-bold truncate ${p.active ? 'text-[#111111]' : 'text-[#8A8A86]'}`}>
                        {p.fundName}
                      </div>
                      <div className="text-[10px] text-[#8A8A86] mt-0.5 tabular">
                        {freqText} ¥{p.amount} · {p.active ? '运行中' : '已暂停'}
                        {nextDate ? ` · 下次 ${nextDate.slice(5)}` : ''} · 累计 {executedCount} 期
                      </div>
                      <div className="text-[9.5px] text-[#B0B0AA] mt-0.5 tabular">
                        {acc?.name || p.accountId} · 费率 {(p.feeRate * 100).toFixed(2)}%
                        {p.startDate ? ` · 生效 ${p.startDate.slice(5)}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <ObsidianToggle
                        checked={p.active}
                        onChange={() => togglePlanActive(p.id)}
                        ariaLabel="切换定投计划开关"
                      />
                      <button
                        type="button"
                        onClick={() => openEditPlanModal(p)}
                        className="p-1 text-[#8A8A86] hover:text-[#111111]"
                        aria-label="编辑"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePlan(p.id)}
                        className="p-1 text-[#B0B0AA] hover:text-[#EF5B5B]"
                        aria-label="删除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Calculators Card */}
        <section className="soft-card rounded-[28px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#111111]">定投实用工具箱</h2>
            <span className="text-[10px] text-[#8A8A86]">补仓 / 复利 / 配比</span>
          </div>
          <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#ECECE9]">
            {[
              { id: 'topup', label: '补仓摊薄' },
              { id: 'compound', label: '定投复利' },
              { id: 'rebalance', label: '再平衡' },
              { id: 'breakeven', label: '回本涨幅' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setCalcTab(t.id as typeof calcTab)}
                className={`py-1.5 rounded-full text-[11px] font-bold transition-colors ${
                  calcTab === t.id ? 'bg-[#111111] text-white' : 'text-[#8A8A86]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {calcTab === 'topup' && (
            <div className="space-y-3">
              {holdings.length === 0 ? (
                <div className="text-xs text-[#8A8A86] text-center py-4">请先添加持仓</div>
              ) : (
                <>
                  <select
                    value={selectedCalcHolding?.id || ''}
                    onChange={(e) => setCalcHoldingId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-[18px] bg-[#F4F4F2] text-xs font-semibold text-[#111111]"
                  >
                    {holdings.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.fundName} (均价 {formatNav(h.avgCost)} / 现价 {formatNav(h.latestNav)})
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setTopUpMode('amount')}
                      className={`py-2 rounded-full font-bold transition ${
                        topUpMode === 'amount' ? 'bg-[#111111] text-[#C7E96E]' : 'bg-[#F4F4F2] text-[#8A8A86]'
                      }`}
                    >
                      按补仓金额
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTopUpMode('target');
                        if (selectedCalcHolding && !targetCost) {
                          setTargetCost(((selectedCalcHolding.avgCost + selectedCalcHolding.latestNav) / 2).toFixed(4));
                        }
                      }}
                      className={`py-2 rounded-full font-bold transition ${
                        topUpMode === 'target' ? 'bg-[#111111] text-[#C7E96E]' : 'bg-[#F4F4F2] text-[#8A8A86]'
                      }`}
                    >
                      按目标成本
                    </button>
                  </div>

                  {topUpMode === 'amount' ? (
                    <TactileStepper value={topUpAmount} step={500} min={0} onChange={setTopUpAmount} />
                  ) : (
                    <label className="rounded-[18px] bg-[#F4F4F2] px-4 py-2.5 block">
                      <span className="text-[10px] text-[#8A8A86] block">期望目标持仓均价</span>
                      <input
                        type="number"
                        step="0.0001"
                        value={targetCost}
                        onChange={(e) => setTargetCost(e.target.value)}
                        className="w-full bg-transparent text-base font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
                      />
                    </label>
                  )}

                  {topUpResult && selectedCalcHolding ? (() => {
                    const costDropPct =
                      selectedCalcHolding.avgCost > 0
                        ? (topUpResult.newAvgCost - selectedCalcHolding.avgCost) / selectedCalcHolding.avgCost
                        : 0;
                    const neededGainPct =
                      selectedCalcHolding.latestNav > 0 && topUpResult.newAvgCost > selectedCalcHolding.latestNav
                        ? ((topUpResult.newAvgCost - selectedCalcHolding.latestNav) / selectedCalcHolding.latestNav) * 100
                        : 0;
                    return (
                      <div className="rounded-[20px] bg-[#EAF6C9] p-3.5 space-y-2">
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div>
                            <div className="text-[10px] text-[#1D3B0A]/70">补仓金额</div>
                            <div className="text-xs font-extrabold text-[#1D3B0A] tabular mt-0.5">
                              ¥{formatCurrency(topUpResult.addAmount)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#1D3B0A]/70">新均价</div>
                            <div className="text-xs font-extrabold text-[#1D3B0A] tabular mt-0.5">
                              {formatNav(topUpResult.newAvgCost)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#1D3B0A]/70">新收益率</div>
                            <div className="text-xs font-extrabold tabular mt-0.5" style={getTrendStyle(topUpResult.newReturnPct)}>
                              {formatPercent(topUpResult.newReturnPct)}
                            </div>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-[#1D3B0A]/10 flex items-center justify-between text-[10px] text-[#1D3B0A] tabular">
                          <span>成本变动：{formatPercent(costDropPct)}</span>
                          <span>
                            {neededGainPct > 0.01
                              ? `距回本还需 +${neededGainPct.toFixed(2)}%`
                              : '当前已处于盈利/回本区'}
                          </span>
                        </div>
                      </div>
                    );
                  })() : (
                    <div className="rounded-[16px] bg-[#FCE89C] text-[#5C4406] text-[11px] px-3 py-2">
                      目标均价需介于「当前均价」与「最新净值」之间
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {calcTab === 'rebalance' && (() => {
            const totalMv = holdings.reduce((acc, h) => acc + Math.max(0, h.shares * h.latestNav), 0);
            const cats: MarketType[] = ['qdii_us', 'qdii_global', 'a_share', 'hk', 'gold', 'bond'];
            const totalTarget = cats.reduce((acc, c) => acc + (Number(targetWeights[c]) || 0), 0);
            return (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[10.5px] text-[#8A8A86] px-1">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#111111]">
                    <Scale className="w-3.5 h-3.5" /> 目标权重 vs 实际持仓
                  </span>
                  <span className={Math.abs(totalTarget - 100) < 0.01 ? 'text-[#1D3B0A] font-bold' : 'text-[#9E2A2B] font-bold'}>
                    权重合计 {totalTarget.toFixed(0)}%
                  </span>
                </div>
                <div className="space-y-2">
                  {cats.map((cat) => {
                    const actualVal = holdings
                      .filter((h) => h.marketType === cat)
                      .reduce((acc, h) => acc + Math.max(0, h.shares * h.latestNav), 0);
                    const actualPct = totalMv > 0 ? (actualVal / totalMv) * 100 : 0;
                    const targetPct = Number(targetWeights[cat]) || 0;
                    const targetVal = totalMv * (targetPct / 100);
                    const diffVal = targetVal - actualVal; // >0 means under-allocated (need buy)
                    return (
                      <div key={cat} className="rounded-[16px] bg-[#F4F4F2] px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: MARKET_META[cat].color }}
                            />
                            <span className="text-[11px] font-bold text-[#111111]">
                              {MARKET_META[cat].shortLabel}
                            </span>
                            <span className="text-[10px] text-[#8A8A86] tabular">
                              实际 {actualPct.toFixed(1)}%
                            </span>
                          </div>
                          {totalMv > 0 && (
                            <div
                              className={`text-[9.5px] font-semibold tabular mt-0.5 ${
                                Math.abs(diffVal) < 5
                                  ? 'text-[#8A8A86]'
                                  : diffVal > 0
                                    ? 'text-[#1B683A]'
                                    : 'text-[#B32626]'
                              }`}
                            >
                              {Math.abs(diffVal) < 5
                                ? '基本均衡'
                                : diffVal > 0
                                  ? `低配 · 建议加仓 ¥${diffVal.toFixed(0)}`
                                  : `超配 · 超出 ¥${Math.abs(diffVal).toFixed(0)}`}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[9.5px] text-[#8A8A86]">目标</span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={targetWeights[cat]}
                            onChange={(e) =>
                              setTargetWeights((prev) => ({
                                ...prev,
                                [cat]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                              }))
                            }
                            className="w-12 rounded-lg bg-white px-1.5 py-1 text-right text-[11px] font-bold text-[#111111] tabular focus:outline-none"
                          />
                          <span className="text-[10px] text-[#8A8A86]">%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {totalMv === 0 && (
                  <div className="text-[10px] text-center text-[#8A8A86] pt-1">
                    添加持仓后自动计算超配/低配金额
                  </div>
                )}
              </div>
            );
          })()}

          {calcTab === 'breakeven' && (
            <div className="space-y-3">
              <div className="flex items-center gap-3 px-1">
                <input
                  type="range"
                  min="1"
                  max="80"
                  value={lossPctInput}
                  onChange={(e) => setLossPctInput(e.target.value)}
                  className="flex-1 accent-[#111111]"
                />
                <span className="px-3 py-1 rounded-full bg-[#111111] text-white text-xs font-bold tabular">
                  -{lossPctInput}%
                </span>
              </div>
              <div className="rounded-[24px] bg-[#111111] text-white p-5 text-center">
                <div className="text-[11px] text-white/60">回本所需上涨幅度</div>
                <div className="text-[36px] font-extrabold text-[#C7E96E] tabular my-1 leading-none">
                  {breakEvenGain !== null ? `+${breakEvenGain.toFixed(1)}%` : '∞'}
                </div>
                <div className="text-[10px] text-white/50">亏损越深，反弹难度非线性放大</div>
              </div>
              <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
                {[10, 20, 30, 50].map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setLossPctInput(String(lv))}
                    className="rounded-[14px] bg-[#F4F4F2] py-2 font-semibold"
                  >
                    <div className="text-[#8A8A86] tabular">亏 {lv}%</div>
                    <div className="text-[#111111] font-bold tabular mt-0.5">
                      +{calculateBreakEvenGain(lv)?.toFixed(0)}%
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {calcTab === 'compound' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2 block">
                  <span className="text-[10px] text-[#8A8A86] block">每期定投 (元)</span>
                  <input
                    type="number"
                    value={sipAmount}
                    onChange={(e) => setSipAmount(e.target.value)}
                    className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
                  />
                </label>
                <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2 block">
                  <span className="text-[10px] text-[#8A8A86] block">频率</span>
                  <select
                    value={sipPeriodsPerYear}
                    onChange={(e) => setSipPeriodsPerYear(e.target.value)}
                    className="w-full bg-transparent text-xs font-bold text-[#111111] mt-1 focus:outline-none"
                  >
                    <option value="250">每日</option>
                    <option value="52">每周</option>
                    <option value="26">每两周</option>
                    <option value="12">每月</option>
                  </select>
                </label>
                <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2 block">
                  <span className="text-[10px] text-[#8A8A86] block">预期年化 (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={sipReturnPct}
                    onChange={(e) => setSipReturnPct(e.target.value)}
                    className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
                  />
                </label>
                <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2 block">
                  <span className="text-[10px] text-[#8A8A86] block">定投年限 (年)</span>
                  <input
                    type="number"
                    min="1"
                    max="40"
                    value={sipYears}
                    onChange={(e) => setSipYears(e.target.value)}
                    className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
                  />
                </label>
              </div>
              <div className="rounded-[20px] bg-[#EAF6C9] p-3 grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-[10px] text-[#1D3B0A]/70">本金</div>
                  <div className="text-xs font-extrabold text-[#1D3B0A] tabular mt-0.5">
                    {(compoundResult.totalPrincipal / 10000).toFixed(1)}w
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#1D3B0A]/70">预估总值</div>
                  <div className="text-xs font-extrabold text-[#1D3B0A] tabular mt-0.5">
                    {(compoundResult.futureValue / 10000).toFixed(1)}w
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#1D3B0A]/70">倍数</div>
                  <div className="text-xs font-extrabold text-[#1D3B0A] tabular mt-0.5">
                    {compoundResult.multiple.toFixed(2)}×
                  </div>
                </div>
              </div>
              <div className="h-[130px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={compoundResult.series} margin={{ top: 6, right: 6, left: -14, bottom: 0 }}>
                    <XAxis
                      dataKey="year"
                      tick={{ fontSize: 10, fill: '#8A8A86' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `${v}y`}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: '#8A8A86' }}
                      axisLine={false}
                      tickLine={false}
                      width={42}
                      tickFormatter={(v: number) => `${(v / 10000).toFixed(0)}w`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#EAEAE6',
                        borderRadius: '14px',
                        fontSize: '12px',
                      }}
                    />
                    <Area name="总资产" type="monotone" dataKey="value" stroke="#111111" fill="#C7E96E" fillOpacity={0.45} strokeWidth={2} />
                    <Area name="本金" type="monotone" dataKey="principal" stroke="#8A8A86" fill="#ECECE9" fillOpacity={0.6} strokeWidth={1.5} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </section>

        {/* Settings & Data Backup Card */}
        <section className="soft-card rounded-[28px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#111111]">偏好与数据备份</h2>
            {settings.lastBackupAt && (
              <span className="text-[10px] text-[#8A8A86] tabular">
                上次备份 {settings.lastBackupAt}
              </span>
            )}
          </div>

          <div className="rounded-[20px] bg-[#F4F4F2] px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-[#111111]" />
              <div>
                <div className="text-xs font-bold text-[#111111]">
                  {settings.colorScheme === 'us' ? '海外牛油果绿涨' : '国内珊瑚红涨'}
                </div>
                <div className="text-[10px] text-[#8A8A86]">一键切换涨跌色系</div>
              </div>
            </div>
            <ObsidianToggle
              checked={settings.colorScheme === 'us'}
              onChange={toggleColorScheme}
              ariaLabel="切换涨跌配色"
            />
          </div>

          <div className="rounded-[20px] bg-[#F4F4F2] px-4 py-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-[#111111]">默认记账账户</div>
              <div className="text-[10px] text-[#8A8A86]">新增定投或截图导入默认归属</div>
            </div>
            <select
              value={settings.defaultAccountId || accounts[0]?.id || 'alipay'}
              onChange={(e) => updateSettings({ defaultAccountId: e.target.value })}
              className="px-3 py-1.5 rounded-full bg-white text-xs font-bold text-[#111111] focus:outline-none"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>

          {/* Batch calibrate official fund names & DWJZ NAVs */}
          <button
            type="button"
            disabled={calibratingAll}
            onClick={async () => {
              setCalibratingAll(true);
              try {
                await calibrateAllHoldingsNamesAndNavs();
              } finally {
                setCalibratingAll(false);
              }
            }}
            className="w-full py-3 rounded-full bg-[#111111] text-[#C7E96E] text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-55"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${calibratingAll ? 'animate-spin' : ''}`} />
            {calibratingAll ? '正在校准全部基金名称与净值...' : '一键校准全量基金名称与净值'}
          </button>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="py-2.5 rounded-[18px] bg-[#F4F4F2] text-[#111111] text-[11px] font-bold flex flex-col items-center gap-1"
            >
              <Download className="w-4 h-4" /> JSON备份
            </button>
            <button
              type="button"
              onClick={() => fileImportRef.current?.click()}
              className="py-2.5 rounded-[18px] bg-[#F4F4F2] text-[#111111] text-[11px] font-bold flex flex-col items-center gap-1"
            >
              <Upload className="w-4 h-4" /> 恢复备份
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="py-2.5 rounded-[18px] bg-[#F4F4F2] text-[#111111] text-[11px] font-bold flex flex-col items-center gap-1"
            >
              <FileSpreadsheet className="w-4 h-4" /> 导出CSV
            </button>
            <input ref={fileImportRef} type="file" accept="application/json" onChange={handleImportJson} className="hidden" />
          </div>

          <button
            type="button"
            onClick={() => {
              setClearAlsoSettings(false);
              setClearModalOpen(true);
            }}
            className="w-full py-3 rounded-full bg-[#FCE8E8] text-[#B32626] text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
          >
            <Trash2 className="w-3.5 h-3.5" /> 清空全部本地数据
          </button>
        </section>

        {/* Collapsed Advanced Settings (hidden by default so ToolsTab stays ultra-clean) */}
        <section className="soft-card rounded-[24px] overflow-hidden">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between text-left"
          >
            <div>
              <div className="text-xs font-bold text-[#111111]">高级设置</div>
              <div className="text-[10px] text-[#8A8A86]">可选云端纯文本解析接口（默认离线无需配置）</div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[#8A8A86] transition-transform ${
                advancedOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {advancedOpen && (
            <div className="px-4 pb-4 pt-1 border-t border-[#EAEAE6]">
              <div className="rounded-[20px] bg-[#F4F4F2] p-3.5 space-y-2.5 mt-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold text-[#111111] block">
                      纯文本模型解析配置（可选）
                    </span>
                    <span className="text-[9.5px] text-[#8A8A86]">
                      仅上传 ML Kit 提取的坐标文本，不上传任何图片
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={llmTesting}
                    onClick={async () => {
                      setLlmTesting(true);
                      setLlmTestResult(null);
                      try {
                        const res = await testTextLlmConnectivity({
                          baseUrl: settings.textLlmBaseUrl || '',
                          apiKey: settings.textLlmApiKey || '',
                          model: settings.textLlmModel || '',
                        });
                        setLlmTestResult({
                          ok: true,
                          msg: `连通成功 (${res.latencyMs}ms) · 回复: ${res.reply}`,
                        });
                      } catch (err) {
                        setLlmTestResult({
                          ok: false,
                          msg: err instanceof Error ? err.message : '测试失败',
                        });
                      } finally {
                        setLlmTesting(false);
                      }
                    }}
                    className="shrink-0 px-2.5 py-1.5 rounded-full bg-[#111111] text-[#C7E96E] text-[10px] font-bold flex items-center gap-1 disabled:opacity-50"
                  >
                    <Wifi className="w-3 h-3" />
                    {llmTesting ? '测试中...' : '测试连通性'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {TEXT_LLM_PRESETS.map((preset) => {
                    const active = (settings.textLlmPreset || 'zhipu') === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setLlmTestResult(null);
                          const patch: {
                            textLlmPreset: TextLlmPresetId;
                            textLlmBaseUrl?: string;
                            textLlmModel?: string;
                          } = { textLlmPreset: preset.id };
                          if (preset.id !== 'custom') {
                            patch.textLlmBaseUrl = preset.baseUrl;
                            patch.textLlmModel = preset.defaultModel;
                          }
                          updateSettings(patch);
                        }}
                        className={`rounded-[14px] py-2 px-2 text-center transition-colors border ${
                          active
                            ? 'bg-[#111111] text-white border-[#111111]'
                            : 'bg-white text-[#111111] border-black/[0.05]'
                        }`}
                      >
                        <div className="text-[10.5px] font-bold leading-tight">
                          {preset.label}
                          {preset.badge && (
                            <span
                              className={`ml-1 text-[8.5px] px-1 py-[0.5px] rounded-full ${
                                active ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-[#EAF6C9] text-[#1D3B0A]'
                              }`}
                            >
                              {preset.badge}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <label className="rounded-[14px] bg-white px-3 py-2 block">
                  <span className="text-[9.5px] font-semibold text-[#8A8A86] block mb-0.5">
                    API Base URL
                  </span>
                  <input
                    type="url"
                    value={settings.textLlmBaseUrl || ''}
                    onChange={(e) => updateSettings({ textLlmBaseUrl: e.target.value })}
                    placeholder="https://open.bigmodel.cn/api/paas/v4"
                    className="w-full bg-transparent text-[11px] text-[#111111] placeholder:text-[#B0B0AA] focus:outline-none font-mono"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="rounded-[14px] bg-white px-3 py-2 block">
                    <span className="text-[9.5px] font-semibold text-[#8A8A86] block mb-0.5">
                      API Key
                    </span>
                    <input
                      type="password"
                      value={settings.textLlmApiKey || ''}
                      onChange={(e) => updateSettings({ textLlmApiKey: e.target.value })}
                      placeholder="粘贴你的 Key"
                      autoComplete="off"
                      className="w-full bg-transparent text-[11px] text-[#111111] placeholder:text-[#B0B0AA] focus:outline-none font-mono"
                    />
                  </label>

                  <label className="rounded-[14px] bg-white px-3 py-2 block">
                    <span className="text-[9.5px] font-semibold text-[#8A8A86] block mb-0.5">
                      模型名 (Model)
                    </span>
                    <input
                      type="text"
                      value={settings.textLlmModel || ''}
                      onChange={(e) => updateSettings({ textLlmModel: e.target.value })}
                      placeholder="glm-4.5-flash"
                      className="w-full bg-transparent text-[11px] text-[#111111] placeholder:text-[#B0B0AA] focus:outline-none font-mono"
                    />
                  </label>
                </div>

                {llmTestResult && (
                  <div
                    className={`rounded-[12px] px-3 py-2 text-[10.5px] font-semibold leading-snug ${
                      llmTestResult.ok
                        ? 'bg-[#EAF6C9] text-[#1D3B0A]'
                        : 'bg-[#FCE8E8] text-[#9E2A2B]'
                    }`}
                  >
                    {llmTestResult.msg}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        <div className="pt-1 pb-1 text-center text-[10px] text-[#8A8A86] tabular select-text">
          基金宝 {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v12'} ·{' '}
          {typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : 'local'} · 构建{' '}
          {typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : ''}
        </div>
      </div>

      {/* Clear All Local Data Confirmation Drawer */}
      <BottomDrawer
        open={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        title="清空全部本地数据"
        subtitle="清空后刷新页面仍保持空白状态，不会自动写入示例数据"
      >
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setClearAlsoSettings(false)}
            className={`w-full text-left rounded-[20px] p-3.5 border transition ${
              !clearAlsoSettings
                ? 'bg-[#111111] text-white border-[#111111]'
                : 'bg-[#F4F4F2] text-[#111111] border-transparent'
            }`}
          >
            <div className="text-xs font-bold">只清账本数据（推荐）</div>
            <div className={`text-[10.5px] mt-1 leading-relaxed ${!clearAlsoSettings ? 'text-white/65' : 'text-[#8A8A86]'}`}>
              清空全部持仓、交易流水、自选列表、定投计划与行情缓存；保留你的 API Key、接口地址和配色偏好。
            </div>
          </button>

          <button
            type="button"
            onClick={() => setClearAlsoSettings(true)}
            className={`w-full text-left rounded-[20px] p-3.5 border transition ${
              clearAlsoSettings
                ? 'bg-[#B32626] text-white border-[#B32626]'
                : 'bg-[#F4F4F2] text-[#111111] border-transparent'
            }`}
          >
            <div className="text-xs font-bold">恢复出厂设置</div>
            <div className={`text-[10.5px] mt-1 leading-relaxed ${clearAlsoSettings ? 'text-white/75' : 'text-[#8A8A86]'}`}>
              清空上述全部账本与缓存，同时清除 API Key、接口地址及所有偏好设置（彻底删除 LocalStorage）。
            </div>
          </button>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => setClearModalOpen(false)}
              className="py-3 rounded-full bg-[#ECECE9] text-[#111111] text-xs font-bold"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                clearAllData({ resetSettings: clearAlsoSettings });
                setClearModalOpen(false);
              }}
              className="py-3 rounded-full bg-[#EF5B5B] text-white text-xs font-bold"
            >
              {clearAlsoSettings ? '确认恢复出厂设置' : '确认清空账本'}
            </button>
          </div>
        </div>
      </BottomDrawer>

      {/* Add / Edit Auto-Invest Plan Drawer */}
      <BottomDrawer
        open={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        title={editingPlanId ? '编辑自动定投计划' : '新建自动定投计划'}
        subtitle="按交易日自动生成待确认订单，净值公布后自动转正，无需手动打卡"
        fullHeight
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const amt = parseFloat(newPlanAmount);
            if (!newPlanCode.trim() || !newPlanName.trim() || !Number.isFinite(amt) || amt <= 0) {
              showToast('请先选择基金并输入有效定投金额', 'error');
              return;
            }
            const feeRate = (parseFloat(newPlanFeePct) || 0) / 100;
            if (editingPlanId) {
              updatePlan(editingPlanId, {
                accountId: newPlanAccount,
                frequency: newPlanFreq,
                dayOfWeek: newPlanFreq === 'weekly' || newPlanFreq === 'biweekly' ? newPlanDow : undefined,
                dayOfMonth: newPlanFreq === 'monthly' ? newPlanDom : undefined,
                amount: amt,
                feeRate,
                startDate: newPlanStartDate,
                active: newPlanActive,
              });
            } else {
              addPlan({
                fundCode: newPlanCode.trim(),
                fundName: newPlanName.trim(),
                accountId: newPlanAccount,
                marketType: newPlanMarketType,
                frequency: newPlanFreq,
                dayOfWeek: newPlanFreq === 'weekly' || newPlanFreq === 'biweekly' ? newPlanDow : undefined,
                dayOfMonth: newPlanFreq === 'monthly' ? newPlanDom : undefined,
                amount: amt,
                feeRate,
                startDate: newPlanStartDate,
                active: newPlanActive,
              });
            }
            setPlanModalOpen(false);
          }}
          className="space-y-3"
        >
          {!editingPlanId && (
            <FundPicker
              selectedCode={newPlanCode}
              title="选择定投基金"
              onSelect={(info) => {
                setNewPlanCode(info.fundCode);
                setNewPlanName(info.fundName);
                setNewPlanMarketType(info.marketType);
                if (info.accountId) setNewPlanAccount(info.accountId);
                if (info.defaultFeeRate !== undefined) {
                  setNewPlanFeePct((info.defaultFeeRate * 100).toFixed(2));
                }
              }}
            />
          )}

          {newPlanName && (
            <div className="rounded-[14px] bg-[#111111] text-white px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold truncate">{newPlanName}</div>
                <div className="text-[9.5px] text-white/60 tabular">
                  {newPlanCode} · {(MARKET_META[newPlanMarketType] || MARKET_META.a_share).shortLabel}
                </div>
              </div>
              <Check className="w-4 h-4 text-[#C7E96E] shrink-0" />
            </div>
          )}

          {/* Frequency selector */}
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-bold text-[#8A8A86]">定投频率（自动跳过周末与节假日）</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'daily', label: '每交易日' },
                  { id: 'weekly', label: '每周' },
                  { id: 'biweekly', label: '每两周' },
                  { id: 'monthly', label: '每月' },
                ] as Array<{ id: PlanFrequency; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setNewPlanFreq(opt.id)}
                  className={`py-2 rounded-full text-[11px] font-bold transition-colors ${
                    newPlanFreq === opt.id ? 'bg-[#111111] text-[#C7E96E]' : 'bg-[#F4F4F2] text-[#8A8A86]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {(newPlanFreq === 'weekly' || newPlanFreq === 'biweekly') && (
              <div className="flex gap-1 overflow-x-auto no-scrollbar pt-1">
                {[1, 2, 3, 4, 5].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setNewPlanDow(d)}
                    className={`px-3 py-1 rounded-full text-[10.5px] font-semibold shrink-0 ${
                      newPlanDow === d ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-[#ECECE9] text-[#555550]'
                    }`}
                  >
                    {WEEKDAY_NAMES[d]}
                  </button>
                ))}
              </div>
            )}
            {newPlanFreq === 'monthly' && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[11px] text-[#8A8A86]">每月</span>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={newPlanDom}
                  onChange={(e) => setNewPlanDom(Math.min(28, Math.max(1, parseInt(e.target.value, 10) || 1)))}
                  className="w-16 rounded-full bg-[#F4F4F2] px-3 py-1 text-xs font-bold text-center tabular focus:outline-none"
                />
                <span className="text-[11px] text-[#8A8A86]">日（遇休市顺延）</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="rounded-[16px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[9.5px] text-[#8A8A86] block">单期金额（元）</span>
              <input
                type="number"
                inputMode="decimal"
                value={newPlanAmount}
                onChange={(e) => setNewPlanAmount(e.target.value)}
                placeholder="如 10 / 50 / 100"
                className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
            <label className="rounded-[16px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[9.5px] text-[#8A8A86] block">生效日期</span>
              <input
                type="date"
                value={newPlanStartDate}
                onChange={(e) => setNewPlanStartDate(e.target.value)}
                className="w-full bg-transparent text-xs font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex gap-1.5 flex-wrap">
            {['10', '50', '100', '200', '500'].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setNewPlanAmount(v)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold tabular ${
                  newPlanAmount === v ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-[#F4F4F2] text-[#111111]'
                }`}
              >
                ¥{v}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="rounded-[16px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[9.5px] text-[#8A8A86] block">扣款账户</span>
              <select
                value={newPlanAccount}
                onChange={(e) => setNewPlanAccount(e.target.value)}
                className="w-full bg-transparent text-xs font-bold text-[#111111] mt-0.5 focus:outline-none"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="rounded-[16px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[9.5px] text-[#8A8A86] block">申购费率（%）</span>
              <div className="flex items-center gap-1 mt-0.5">
                <input
                  type="number"
                  step="0.01"
                  value={newPlanFeePct}
                  onChange={(e) => setNewPlanFeePct(e.target.value)}
                  className="w-full bg-transparent text-xs font-bold text-[#111111] tabular focus:outline-none"
                />
                <span className="text-[10px] text-[#8A8A86]">%</span>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {['0', '0.12', '0.15'].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setNewPlanFeePct(v)}
                className={`py-1 rounded-full text-[10px] font-bold ${
                  Number(newPlanFeePct) === Number(v)
                    ? 'bg-[#111111] text-[#C7E96E]'
                    : 'bg-[#F4F4F2] text-[#555550]'
                }`}
              >
                {v}%
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between rounded-[16px] bg-[#F4F4F2] px-3 py-2">
            <span className="text-[11px] font-semibold text-[#111111]">扣款状态</span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setNewPlanActive(true)}
                className={`px-3 py-1 rounded-full text-[10.5px] font-bold ${
                  newPlanActive ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-white text-[#8A8A86]'
                }`}
              >
                运行中
              </button>
              <button
                type="button"
                onClick={() => setNewPlanActive(false)}
                className={`px-3 py-1 rounded-full text-[10.5px] font-bold ${
                  !newPlanActive ? 'bg-[#111111] text-white' : 'bg-white text-[#8A8A86]'
                }`}
              >
                已暂停
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={!newPlanCode.trim() || !newPlanName.trim() || (parseFloat(newPlanAmount) || 0) <= 0}
            className="w-full py-3.5 rounded-full bg-[#111111] text-[#C7E96E] text-sm font-bold disabled:opacity-40"
          >
            {editingPlanId ? '保存修改' : '创建自动定投计划'}
          </button>
        </form>
      </BottomDrawer>
    </div>
  );
};
