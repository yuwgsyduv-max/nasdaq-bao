import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  TrendingUp,
  TrendingDown,
  ScanLine,
  Search,
  Check,
  Upload,
  Sparkles,
  CheckSquare,
  Square,
  Image as ImageIcon,
  Code2,
} from 'lucide-react';
import { BottomDrawer } from '../common/Modal';
import { SPRING_TACTILE, SwipeConfirmSlider, TactileStepper } from '../common/TactileUI';
import { useFundStore } from '../../store/useFundStore';
import { FUND_PRESETS } from '../../utils/demoData';
import { calculateBuyOrder, calculateSellOrder, formatDateISO } from '../../utils/finance';
import {
  OCR_EXTRACTION_PROMPT,
  parseOcrJsonResponse,
  recognizeHoldingsScreenshot,
} from '../../services/ocrService';
import { getExpectedConfirmDate, inferMarketType, MARKET_META } from '../../utils/marketRules';
import type { MarketType, OcrParsedItem } from '../../types';

export type QuickActionMode = 'buy' | 'sell' | 'ocr';

interface QuickActionSheetProps {
  open: boolean;
  onClose: () => void;
  initialMode?: QuickActionMode;
  defaultFundCode?: string;
  defaultAccountId?: string;
}

export const QuickActionSheet: React.FC<QuickActionSheetProps> = ({
  open,
  onClose,
  initialMode = 'buy',
  defaultFundCode,
  defaultAccountId,
}) => {
  const accounts = useFundStore((s) => s.accounts);
  const holdings = useFundStore((s) => s.holdings);
  const watchlist = useFundStore((s) => s.watchlist);
  const activeAccountId = useFundStore((s) => s.activeAccountId);
  const ocrApiEndpoint = useFundStore((s) => s.settings.ocrApiEndpoint);

  const addHoldingOrBuy = useFundStore((s) => s.addHoldingOrBuy);
  const sellHolding = useFundStore((s) => s.sellHolding);
  const importOcrItems = useFundStore((s) => s.importOcrItems);
  const showToast = useFundStore((s) => s.showToast);

  const [mode, setMode] = useState<QuickActionMode>(initialMode);

  // Buy / DCA state
  const [search, setSearch] = useState('');
  const [fundCode, setFundCode] = useState(defaultFundCode || FUND_PRESETS[0].code);
  const [fundName, setFundName] = useState(FUND_PRESETS[0].name);
  const [marketType, setMarketType] = useState<MarketType>(FUND_PRESETS[0].marketType);
  const [accountId, setAccountId] = useState(accounts[0]?.id || 'alipay');
  const [amount, setAmount] = useState(500);
  const [nav, setNav] = useState(FUND_PRESETS[0].referenceNav.toFixed(4));
  const [feeRatePct, setFeeRatePct] = useState('0.12');
  const [isPending, setIsPending] = useState(true);
  const [date, setDate] = useState(formatDateISO(new Date()));

  // Sell state
  const [sellHoldingId, setSellHoldingId] = useState('');
  const [sellRatio, setSellRatio] = useState(0.25);
  const [sellNav, setSellNav] = useState('');
  const [sellFeePct, setSellFeePct] = useState('0.10');

  // OCR state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ocrStep, setOcrStep] = useState<'upload' | 'scanning' | 'review'>('upload');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [ocrHint, setOcrHint] = useState('');
  const [ocrItems, setOcrItems] = useState<OcrParsedItem[]>([]);
  const [showPromptJson, setShowPromptJson] = useState(false);
  const [rawJsonInput, setRawJsonInput] = useState('');

  React.useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setDate(formatDateISO(new Date()));
    setSearch('');
    setAccountId(
      defaultAccountId || (activeAccountId !== 'all' ? activeAccountId : accounts[0]?.id || 'alipay')
    );

    if (defaultFundCode) {
      const existing = holdings.find((h) => h.fundCode === defaultFundCode);
      const watch = watchlist.find((w) => w.code === defaultFundCode);
      const preset = FUND_PRESETS.find((f) => f.code === defaultFundCode);
      const mt = existing?.marketType || watch?.marketType || preset?.marketType || 'a_share';
      setFundCode(defaultFundCode);
      setFundName(existing?.fundName || watch?.name || preset?.name || '');
      setMarketType(mt);
      setNav((existing?.latestNav || watch?.unitNav || preset?.referenceNav || 1).toFixed(4));
      setFeeRatePct(((existing?.defaultFeeRate ?? preset?.defaultFeeRate ?? MARKET_META[mt].defaultFeeRate) * 100).toFixed(2));
      setIsPending(MARKET_META[mt].confirmLagDays > 0);
      if (existing) {
        setSellHoldingId(existing.id);
        setSellNav(existing.latestNav.toFixed(4));
      }
    } else if (holdings.length > 0) {
      setSellHoldingId(holdings[0].id);
      setSellNav(holdings[0].latestNav.toFixed(4));
      const first = FUND_PRESETS[0];
      setFundCode(first.code);
      setFundName(first.name);
      setMarketType(first.marketType);
      setNav(first.referenceNav.toFixed(4));
      setFeeRatePct((first.defaultFeeRate * 100).toFixed(2));
      setIsPending(MARKET_META[first.marketType].confirmLagDays > 0);
    }
  }, [open, initialMode, defaultFundCode, defaultAccountId, activeAccountId, accounts, holdings, watchlist]);

  const filteredFunds = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return FUND_PRESETS;
    return FUND_PRESETS.filter(
      (f) =>
        f.code.includes(q) ||
        f.name.toLowerCase().includes(q) ||
        f.shortName.toLowerCase().includes(q) ||
        f.company.toLowerCase().includes(q)
    );
  }, [search]);

  const buyPreview = calculateBuyOrder(
    amount,
    parseFloat(nav) || 1,
    (parseFloat(feeRatePct) || 0) / 100
  );

  const expectedConfirmDate = getExpectedConfirmDate(date, marketType);
  const marketMeta = MARKET_META[marketType];

  const selectedSellHolding = holdings.find((h) => h.id === sellHoldingId) || holdings[0];
  const sellPreview = selectedSellHolding
    ? calculateSellOrder(
        selectedSellHolding.shares,
        selectedSellHolding.costBasis,
        selectedSellHolding.shares * sellRatio,
        parseFloat(sellNav) || selectedSellHolding.latestNav,
        (parseFloat(sellFeePct) || 0) / 100
      )
    : null;

  const handleConfirmBuy = () => {
    if (!fundCode.trim() || !fundName.trim() || amount <= 0) return;
    addHoldingOrBuy({
      fundCode: fundCode.trim(),
      fundName: fundName.trim(),
      accountId,
      marketType,
      amount,
      nav: parseFloat(nav) || 1,
      feeRate: (parseFloat(feeRatePct) || 0) / 100,
      date,
      type: 'dca',
      status: isPending ? 'pending' : 'confirmed',
      note: isPending
        ? `定投打卡（${marketMeta.confirmRuleText}，预计 ${expectedConfirmDate}）`
        : '定投打卡（已确认份额）',
    });
    onClose();
  };

  const handleConfirmSell = () => {
    if (!selectedSellHolding || !sellPreview || sellPreview.sellShares <= 0) return;
    sellHolding({
      holdingId: selectedSellHolding.id,
      shares: sellPreview.sellShares,
      nav: parseFloat(sellNav) || selectedSellHolding.latestNav,
      feeRate: (parseFloat(sellFeePct) || 0) / 100,
      date,
      note: `止盈减仓 ${Math.round(sellRatio * 100)}%`,
    });
    onClose();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setOcrStep('scanning');
    const res = await recognizeHoldingsScreenshot(file, {
      apiEndpoint: ocrApiEndpoint,
      defaultAccountName: accounts[0]?.name || '支付宝',
    });
    setOcrItems(res.items);
    setOcrHint(res.rawHint);
    setOcrStep('review');
  };

  const handleDemoOcr = async () => {
    setPreviewUrl(null);
    setOcrStep('scanning');
    const fakeFile = new File(['demo'], '多资产基金持仓截图.png', { type: 'image/png' });
    const res = await recognizeHoldingsScreenshot(fakeFile, {
      apiEndpoint: ocrApiEndpoint,
      defaultAccountName: '支付宝',
    });
    setOcrItems(res.items);
    setOcrHint(res.rawHint);
    setOcrStep('review');
  };

  const handleParseManualJson = () => {
    try {
      const parsed = parseOcrJsonResponse(rawJsonInput, accounts[0]?.name || '支付宝');
      if (parsed.length === 0) {
        showToast('未解析到有效基金 JSON 数组', 'error');
        return;
      }
      setOcrItems(parsed);
      setOcrHint(`已从粘贴 JSON 解析出 ${parsed.length} 只基金并自动匹配市场类型，请核对后批量入库。`);
      setOcrStep('review');
    } catch {
      showToast('JSON 格式有误，请检查括号与字段名', 'error');
    }
  };

  const handleResetOcr = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setOcrStep('upload');
    setOcrItems([]);
    setOcrHint('');
  };

  const selectedOcrCount = ocrItems.filter((i) => i.selected).length;

  return (
    <BottomDrawer
      open={open}
      onClose={() => {
        handleResetOcr();
        onClose();
      }}
      title="极速记一笔 / 批量识别"
      subtitle="支持全市场 T日 / T+1 规则与多资产 JSON 截图导入"
      fullHeight
      footer={
        mode === 'buy' ? (
          <SwipeConfirmSlider
            label={`右滑确认定投 · ¥${amount.toLocaleString('zh-CN')}`}
            doneLabel={`已入账 · ¥${amount.toLocaleString('zh-CN')}`}
            disabled={amount <= 0 || !fundCode.trim()}
            onConfirm={handleConfirmBuy}
          />
        ) : mode === 'sell' ? (
          <SwipeConfirmSlider
            label={
              sellPreview
                ? `右滑确认减仓 · ¥${sellPreview.netProceeds.toFixed(0)}`
                : '请选择持仓基金'
            }
            doneLabel="已落袋结转"
            disabled={!sellPreview || sellPreview.sellShares <= 0}
            onConfirm={handleConfirmSell}
          />
        ) : ocrStep === 'review' ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleResetOcr}
              className="px-4 py-3 rounded-full bg-[#ECECE9] text-[#111111] text-xs font-semibold"
            >
              重传
            </button>
            <div className="flex-1">
              <SwipeConfirmSlider
                label={`右滑批量入库 ${selectedOcrCount} 只基金`}
                doneLabel={`已入库 ${selectedOcrCount} 只`}
                disabled={selectedOcrCount === 0}
                onConfirm={() => {
                  importOcrItems(ocrItems);
                  handleResetOcr();
                  onClose();
                }}
              />
            </div>
          </div>
        ) : undefined
      }
    >
      {/* Bento Inversion Mode Switcher */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        {[
          { id: 'buy' as const, label: '定投 / 加仓', sub: '全市场基金', icon: TrendingUp },
          { id: 'sell' as const, label: '止盈减仓', sub: '加权结转', icon: TrendingDown },
          { id: 'ocr' as const, label: '截图识别', sub: 'JSON批量', icon: ScanLine },
        ].map(({ id, label, sub, icon: Icon }) => {
          const active = mode === id;
          return (
            <motion.button
              key={id}
              type="button"
              whileTap={{ scale: 0.95 }}
              transition={SPRING_TACTILE}
              onClick={() => setMode(id)}
              className={`rounded-[20px] p-3 text-left transition-colors duration-200 border ${
                active
                  ? 'bg-[#111111] text-white border-[#111111]'
                  : 'bg-[#F4F4F2] text-[#111111] border-transparent'
              }`}
            >
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center mb-2 ${
                  active ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-white text-[#111111]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 stroke-[2.4]" />
              </div>
              <div className="text-xs font-bold leading-tight">{label}</div>
              <div className={`text-[10px] mt-0.5 ${active ? 'text-white/60' : 'text-[#8A8A86]'}`}>
                {sub}
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* MODE 1: BUY / DCA */}
      {mode === 'buy' && (
        <div className="space-y-3.5 pb-1">
          <div>
            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 text-[#8A8A86] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索美股 / A股 / 港股 / 黄金 / 债券基金"
                className="w-full pl-9 pr-3 py-2 rounded-full bg-[#ECECE9] text-xs text-[#111111] placeholder:text-[#8A8A86] focus:outline-none"
              />
            </div>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {filteredFunds.map((f) => {
                const selected = fundCode === f.code;
                const mt = MARKET_META[f.marketType];
                return (
                  <button
                    key={f.code}
                    type="button"
                    onClick={() => {
                      setFundCode(f.code);
                      setFundName(f.name);
                      setMarketType(f.marketType);
                      setNav(f.referenceNav.toFixed(4));
                      setFeeRatePct((f.defaultFeeRate * 100).toFixed(2));
                      setIsPending(mt.confirmLagDays > 0);
                    }}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-left transition-colors ${
                      selected ? 'bg-[#111111] text-white' : 'bg-[#F4F4F2] text-[#111111]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap">
                      {f.shortName}
                      {selected && <Check className="w-3 h-3 text-[#C7E96E]" />}
                    </div>
                    <div className={`text-[9.5px] tabular ${selected ? 'text-white/60' : 'text-[#8A8A86]'}`}>
                      {mt.shortLabel} · {f.code}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Account & MarketType pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[11px] text-[#8A8A86] shrink-0 mr-1">账户</span>
            {accounts.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAccountId(a.id)}
                className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                  accountId === a.id ? 'bg-[#111111] text-white' : 'bg-[#ECECE9] text-[#8A8A86]'
                }`}
              >
                {a.name}
              </button>
            ))}
          </div>

          <TactileStepper value={amount} step={100} min={0} onChange={setAmount} />
          <div className="grid grid-cols-4 gap-1.5">
            {[100, 200, 500, 1000].map((v) => (
              <motion.button
                key={v}
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => setAmount(v)}
                className={`py-1.5 rounded-full text-xs font-semibold tabular transition-colors ${
                  amount === v ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-[#F4F4F2] text-[#111111]'
                }`}
              >
                +¥{v}
              </motion.button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="rounded-[18px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[10px] text-[#8A8A86] block">参考净值</span>
              <input
                type="number"
                step="0.0001"
                value={nav}
                onChange={(e) => setNav(e.target.value)}
                className="w-full bg-transparent text-xs font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
            <label className="rounded-[18px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[10px] text-[#8A8A86] block">费率(%)</span>
              <input
                type="number"
                step="0.01"
                value={feeRatePct}
                onChange={(e) => setFeeRatePct(e.target.value)}
                className="w-full bg-transparent text-xs font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
            <label className="rounded-[18px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[10px] text-[#8A8A86] block">交易日期</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-transparent text-[11px] font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
          </div>

          {/* Market-specific confirmation rule + pending toggle */}
          <div className="rounded-[20px] bg-[#F4F4F2] px-3.5 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsPending((v) => !v)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                  isPending ? 'bg-[#FCE89C] text-[#5C4406]' : 'bg-[#EAF6C9] text-[#1D3B0A]'
                }`}
              >
                {isPending ? `● 在途（预计${expectedConfirmDate.slice(5)}确认）` : '✓ 已确认份额'}
              </button>
              <div className="text-right text-[11px] text-[#8A8A86] tabular">
                费 <strong className="text-[#111111]">¥{buyPreview.fee.toFixed(2)}</strong> · 约{' '}
                <strong className="text-[#111111]">{buyPreview.confirmedShares.toFixed(2)} 份</strong>
              </div>
            </div>
            <div className="text-[10px] text-[#8A8A86]">
              规则：<strong className="text-[#111111]">{marketMeta.label}</strong> 默认按{' '}
              <strong className="text-[#111111]">{marketMeta.confirmRuleText}</strong>
            </div>
          </div>
        </div>
      )}

      {/* MODE 2: SELL */}
      {mode === 'sell' && (
        <div className="space-y-4 pb-1">
          {holdings.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8A8A86]">暂无可减仓的持仓基金</div>
          ) : (
            <>
              <div className="space-y-1.5">
                {holdings.map((h) => {
                  const selected = selectedSellHolding?.id === h.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setSellHoldingId(h.id);
                        setSellNav(h.latestNav.toFixed(4));
                      }}
                      className={`w-full rounded-[20px] px-3.5 py-2.5 flex items-center justify-between text-left transition-colors ${
                        selected ? 'bg-[#111111] text-white' : 'bg-[#F4F4F2] text-[#111111]'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="text-xs font-bold truncate">{h.fundName}</div>
                        <div className={`text-[10px] tabular ${selected ? 'text-white/60' : 'text-[#8A8A86]'}`}>
                          {MARKET_META[h.marketType].shortLabel} · {h.fundCode} · 持仓 {h.shares.toFixed(2)} 份
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular text-xs font-bold">
                        ¥{(h.shares * h.latestNav).toFixed(0)}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { v: 0.25, label: '25%' },
                  { v: 0.3333, label: '1/3' },
                  { v: 0.5, label: '50%' },
                  { v: 1, label: '全部' },
                ].map((opt) => (
                  <motion.button
                    key={opt.label}
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={() => setSellRatio(opt.v)}
                    className={`py-2 rounded-full text-xs font-semibold transition-colors ${
                      Math.abs(sellRatio - opt.v) < 0.01
                        ? 'bg-[#111111] text-[#C7E96E]'
                        : 'bg-[#ECECE9] text-[#111111]'
                    }`}
                  >
                    {opt.label}
                  </motion.button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 block">
                  <span className="text-[10px] text-[#8A8A86] block">确认净值</span>
                  <input
                    type="number"
                    step="0.0001"
                    value={sellNav}
                    onChange={(e) => setSellNav(e.target.value)}
                    className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
                  />
                </label>
                <label className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2.5 block">
                  <span className="text-[10px] text-[#8A8A86] block">赎回费率(%)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={sellFeePct}
                    onChange={(e) => setSellFeePct(e.target.value)}
                    className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
                  />
                </label>
              </div>

              {sellPreview && (
                <div className="rounded-[20px] bg-[#EAF6C9] px-4 py-3 flex items-center justify-between text-xs text-[#1D3B0A]">
                  <span>卖出 {sellPreview.sellShares.toFixed(2)} 份</span>
                  <span className="font-bold tabular">
                    预估落袋 {sellPreview.realizedProfit >= 0 ? '+' : ''}¥{sellPreview.realizedProfit.toFixed(2)}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* MODE 3: UPGRADED MULTI-ASSET OCR JSON ARRAY */}
      {mode === 'ocr' && (
        <div className="space-y-3 pb-1">
          {ocrStep === 'upload' && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-7 px-4 rounded-[24px] bg-[#F4F4F2] border-2 border-dashed border-[#111111]/15 hover:border-[#111111]/35 transition flex flex-col items-center gap-2"
              >
                <div className="w-12 h-12 rounded-full bg-[#111111] text-[#C7E96E] flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="text-sm font-bold text-[#111111]">上传持仓截图（识别全部基金）</div>
                <div className="text-[11px] text-[#8A8A86]">
                  输出 JSON 数组：fund_code · fund_name · hold_amount · hold_profit
                </div>
              </button>

              <button
                type="button"
                onClick={handleDemoOcr}
                className="w-full py-2.5 rounded-full bg-[#ECECE9] text-[#111111] text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                一键模拟识别 5 只跨市场基金截图
              </button>

              <button
                type="button"
                onClick={() => setShowPromptJson((v) => !v)}
                className="w-full py-2 rounded-full bg-white border border-black/[0.06] text-[#8A8A86] text-[11px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Code2 className="w-3.5 h-3.5" />
                {showPromptJson ? '收起 Prompt 与 JSON 导入' : '查看识别 Prompt / 直接粘贴 JSON 数组'}
              </button>

              {showPromptJson && (
                <div className="space-y-2 rounded-[20px] bg-[#F4F4F2] p-3">
                  <div className="text-[10px] font-bold text-[#111111]">
                    内置 Vision LLM Prompt（`src/services/ocrService.ts`）
                  </div>
                  <pre className="text-[9.5px] text-[#8A8A86] bg-white rounded-xl p-2.5 max-h-28 overflow-auto whitespace-pre-wrap leading-relaxed">
                    {OCR_EXTRACTION_PROMPT}
                  </pre>
                  <textarea
                    rows={4}
                    value={rawJsonInput}
                    onChange={(e) => setRawJsonInput(e.target.value)}
                    placeholder='可直接粘贴 JSON 数组，如: [{"fund_code":"270042","fund_name":"广发纳指100","hold_amount":10000,"hold_profit":800}]'
                    className="w-full rounded-xl bg-white p-2.5 text-[11px] text-[#111111] tabular focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleParseManualJson}
                    className="w-full py-2 rounded-full bg-[#111111] text-[#C7E96E] text-xs font-bold"
                  >
                    解析 JSON 并进入核对列表
                  </button>
                </div>
              )}
            </>
          )}

          {ocrStep === 'scanning' && (
            <div className="py-6 flex flex-col items-center gap-3">
              <div className="relative w-44 h-52 rounded-[24px] overflow-hidden bg-[#F4F4F2] border border-black/5 flex items-center justify-center">
                {previewUrl ? (
                  <img src={previewUrl} alt="截图预览" className="w-full h-full object-cover opacity-80" />
                ) : (
                  <ImageIcon className="w-10 h-10 text-[#8A8A86]" />
                )}
                <div className="absolute inset-x-0 top-0 h-full pointer-events-none">
                  <div className="w-full h-1 bg-[#C7E96E] shadow-[0_0_18px_5px_rgba(199,233,110,0.9)] animate-scan" />
                </div>
              </div>
              <div className="text-xs font-bold text-[#111111] flex items-center gap-1.5">
                <ScanLine className="w-4 h-4 animate-pulse" />
                正在提取截图内全部基金并匹配类型...
              </div>
            </div>
          )}

          {ocrStep === 'review' && (
            <div className="space-y-2.5">
              <div className="rounded-[16px] bg-[#FCE89C] text-[#5C4406] px-3 py-2 text-[11px] leading-relaxed">
                {ocrHint}
              </div>
              {ocrItems.map((it) => {
                const mt = MARKET_META[it.marketType];
                return (
                  <div
                    key={it.id}
                    className={`rounded-[20px] p-3 border transition ${
                      it.selected
                        ? 'bg-[#FFFFFF] border-[#111111]/15'
                        : 'bg-[#F4F4F2] border-transparent opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOcrItems((prev) =>
                            prev.map((p) => (p.id === it.id ? { ...p, selected: !p.selected } : p))
                          )
                        }
                        className="flex items-center gap-1.5 text-xs font-bold text-[#111111] min-w-0"
                      >
                        {it.selected ? (
                          <CheckSquare className="w-4 h-4 text-[#111111] shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-[#8A8A86] shrink-0" />
                        )}
                        <span className="truncate">{it.fundName}</span>
                      </button>
                      <span
                        className="shrink-0 text-[9.5px] px-2 py-0.5 rounded-full font-bold"
                        style={{ backgroundColor: mt.softBg, color: mt.inkColor }}
                      >
                        {mt.shortLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-[11px] mb-1.5">
                      <input
                        value={it.fundCode}
                        placeholder="基金代码"
                        onChange={(e) => {
                          const code = e.target.value;
                          const nextMt = inferMarketType(it.fundName, code);
                          setOcrItems((prev) =>
                            prev.map((p) =>
                              p.id === it.id ? { ...p, fundCode: code, marketType: nextMt } : p
                            )
                          );
                        }}
                        className="px-2 py-1.5 rounded-xl bg-[#F4F4F2] text-[#111111] tabular font-semibold"
                      />
                      <select
                        value={it.marketType}
                        onChange={(e) =>
                          setOcrItems((prev) =>
                            prev.map((p) =>
                              p.id === it.id ? { ...p, marketType: e.target.value as MarketType } : p
                            )
                          )
                        }
                        className="px-2 py-1.5 rounded-xl bg-[#F4F4F2] text-[#111111] font-semibold"
                      >
                        <option value="qdii_us">美股/QDII</option>
                        <option value="a_share">A股</option>
                        <option value="hk">港股</option>
                        <option value="gold">黄金</option>
                        <option value="bond">债券</option>
                      </select>
                      <input
                        value={it.accountName}
                        onChange={(e) =>
                          setOcrItems((prev) =>
                            prev.map((p) => (p.id === it.id ? { ...p, accountName: e.target.value } : p))
                          )
                        }
                        className="px-2 py-1.5 rounded-xl bg-[#F4F4F2] text-[#111111]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      <label className="flex items-center gap-1 bg-[#F4F4F2] rounded-xl px-2 py-1">
                        <span className="text-[10px] text-[#8A8A86] shrink-0">金额</span>
                        <input
                          type="number"
                          step="0.01"
                          value={it.marketValue}
                          onChange={(e) =>
                            setOcrItems((prev) =>
                              prev.map((p) =>
                                p.id === it.id ? { ...p, marketValue: parseFloat(e.target.value) || 0 } : p
                              )
                            )
                          }
                          className="w-full bg-transparent text-[#111111] font-bold tabular text-right focus:outline-none"
                        />
                      </label>
                      <label className="flex items-center gap-1 bg-[#F4F4F2] rounded-xl px-2 py-1">
                        <span className="text-[10px] text-[#8A8A86] shrink-0">收益</span>
                        <input
                          type="number"
                          step="0.01"
                          value={it.holdingProfit}
                          onChange={(e) =>
                            setOcrItems((prev) =>
                              prev.map((p) =>
                                p.id === it.id ? { ...p, holdingProfit: parseFloat(e.target.value) || 0 } : p
                              )
                            )
                          }
                          className="w-full bg-transparent text-[#111111] font-bold tabular text-right focus:outline-none"
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </BottomDrawer>
  );
};
