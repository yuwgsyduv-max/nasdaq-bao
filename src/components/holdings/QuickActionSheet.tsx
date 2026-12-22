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
} from 'lucide-react';
import { BottomDrawer } from '../common/Modal';
import { SPRING_TACTILE, SwipeConfirmSlider, TactileStepper } from '../common/TactileUI';
import { useFundStore } from '../../store/useFundStore';
import { FUND_PRESETS } from '../../utils/demoData';
import { calculateBuyOrder, calculateSellOrder, formatDateISO } from '../../utils/finance';
import { recognizeHoldingsScreenshot } from '../../services/ocrService';
import type { OcrParsedItem } from '../../types';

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
  const activeAccountId = useFundStore((s) => s.activeAccountId);
  const ocrApiEndpoint = useFundStore((s) => s.settings.ocrApiEndpoint);

  const addHoldingOrBuy = useFundStore((s) => s.addHoldingOrBuy);
  const sellHolding = useFundStore((s) => s.sellHolding);
  const importOcrItems = useFundStore((s) => s.importOcrItems);

  const [mode, setMode] = useState<QuickActionMode>(initialMode);

  // Buy / DCA state
  const [search, setSearch] = useState('');
  const [fundCode, setFundCode] = useState(defaultFundCode || FUND_PRESETS[0].code);
  const [fundName, setFundName] = useState(FUND_PRESETS[0].name);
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
      const preset = FUND_PRESETS.find((f) => f.code === defaultFundCode);
      setFundCode(defaultFundCode);
      setFundName(existing?.fundName || preset?.name || '');
      setNav((existing?.latestNav || preset?.referenceNav || 1).toFixed(4));
      setFeeRatePct(((existing?.defaultFeeRate ?? preset?.defaultFeeRate ?? 0.0012) * 100).toFixed(2));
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
      setNav(first.referenceNav.toFixed(4));
      setFeeRatePct((first.defaultFeeRate * 100).toFixed(2));
    }
  }, [open, initialMode, defaultFundCode, defaultAccountId, activeAccountId, accounts, holdings]);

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
      amount,
      nav: parseFloat(nav) || 1,
      feeRate: (parseFloat(feeRatePct) || 0) / 100,
      date,
      type: 'dca',
      status: isPending ? 'pending' : 'confirmed',
      note: isPending ? '极速打卡（在途待确认）' : '极速打卡（已确认份额）',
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
    const fakeFile = new File(['demo'], '支付宝_纳指100持仓截图.png', { type: 'image/png' });
    const res = await recognizeHoldingsScreenshot(fakeFile, {
      apiEndpoint: ocrApiEndpoint,
      defaultAccountName: '支付宝',
    });
    setOcrItems(res.items);
    setOcrHint(res.rawHint);
    setOcrStep('review');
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
      title="极速记一笔"
      subtitle="选择操作模式，右滑确认即可完成入账"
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
                label={`右滑导入 ${selectedOcrCount} 只持仓`}
                doneLabel={`已导入 ${selectedOcrCount} 只`}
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
      {/* Signature Bento Inversion Mode Switcher */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        {[
          { id: 'buy' as const, label: '定投 / 加仓', sub: '积累份额', icon: TrendingUp },
          { id: 'sell' as const, label: '止盈减仓', sub: '落袋盈亏', icon: TrendingDown },
          { id: 'ocr' as const, label: '截图导入', sub: 'OCR识别', icon: ScanLine },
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
        <div className="space-y-4 pb-1">
          {/* Fund Search & Pill Carousel */}
          <div>
            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 text-[#8A8A86] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索纳指基金代码或简称（270042 / 博时 / 000834）"
                className="w-full pl-9 pr-3 py-2 rounded-full bg-[#ECECE9] text-xs text-[#111111] placeholder:text-[#8A8A86] focus:outline-none"
              />
            </div>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {filteredFunds.map((f) => {
                const selected = fundCode === f.code;
                return (
                  <button
                    key={f.code}
                    type="button"
                    onClick={() => {
                      setFundCode(f.code);
                      setFundName(f.name);
                      setNav(f.referenceNav.toFixed(4));
                      setFeeRatePct((f.defaultFeeRate * 100).toFixed(2));
                    }}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-left transition-colors ${
                      selected
                        ? 'bg-[#111111] text-white'
                        : 'bg-[#F4F4F2] text-[#111111]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap">
                      {f.shortName}
                      {selected && <Check className="w-3 h-3 text-[#C7E96E]" />}
                    </div>
                    <div className={`text-[9.5px] tabular ${selected ? 'text-white/60' : 'text-[#8A8A86]'}`}>
                      {f.code} · {f.purchaseLimitText}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Account Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[11px] text-[#8A8A86] shrink-0 mr-1">账户</span>
            {accounts.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAccountId(a.id)}
                className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                  accountId === a.id
                    ? 'bg-[#111111] text-white'
                    : 'bg-[#ECECE9] text-[#8A8A86]'
                }`}
              >
                {a.name}
              </button>
            ))}
          </div>

          {/* Tactile Amount Stepper + Quick Chips */}
          <div className="space-y-2.5">
            <TactileStepper value={amount} step={100} min={0} onChange={setAmount} />
            <div className="grid grid-cols-4 gap-1.5">
              {[100, 200, 500, 1000].map((v) => (
                <motion.button
                  key={v}
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={() => setAmount(v)}
                  className={`py-1.5 rounded-full text-xs font-semibold tabular transition-colors ${
                    amount === v
                      ? 'bg-[#C7E96E] text-[#1D3B0A]'
                      : 'bg-[#F4F4F2] text-[#111111]'
                  }`}
                >
                  +¥{v}
                </motion.button>
              ))}
            </div>
          </div>

          {/* Compact NAV, Fee, Date */}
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
              <span className="text-[10px] text-[#8A8A86] block">日期</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-transparent text-[11px] font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
          </div>

          {/* Pending vs Confirmed + Fee Summary */}
          <div className="flex items-center justify-between gap-2 rounded-[20px] bg-[#F4F4F2] px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setIsPending((v) => !v)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                isPending
                  ? 'bg-[#FCE89C] text-[#5C4406]'
                  : 'bg-[#EAF6C9] text-[#1D3B0A]'
              }`}
            >
              {isPending ? '● 在途（T+1/T+2待确认）' : '✓ 已确认份额'}
            </button>
            <div className="text-right text-[11px] text-[#8A8A86] tabular">
              费 <strong className="text-[#111111]">¥{buyPreview.fee.toFixed(2)}</strong> · 约{' '}
              <strong className="text-[#111111]">{buyPreview.confirmedShares.toFixed(2)} 份</strong>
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
                          {h.fundCode} · 持仓 {h.shares.toFixed(2)} 份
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

      {/* MODE 3: OCR IMPORT */}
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
                className="w-full py-9 px-4 rounded-[24px] bg-[#F4F4F2] border-2 border-dashed border-[#111111]/15 hover:border-[#111111]/35 transition flex flex-col items-center gap-2"
              >
                <div className="w-12 h-12 rounded-full bg-[#111111] text-[#C7E96E] flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="text-sm font-bold text-[#111111]">上传持仓截图识别</div>
                <div className="text-xs text-[#8A8A86]">支持支付宝 / 天天基金 / 理财通截图</div>
              </button>
              <button
                type="button"
                onClick={handleDemoOcr}
                className="w-full py-2.5 rounded-full bg-[#ECECE9] text-[#111111] text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                一键体验 OCR 演示识别流程
              </button>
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
                正在识别持仓名称、代码与收益...
              </div>
            </div>
          )}

          {ocrStep === 'review' && (
            <div className="space-y-2.5">
              <div className="rounded-[16px] bg-[#FCE89C] text-[#5C4406] px-3 py-2 text-[11px] leading-relaxed">
                {ocrHint}
              </div>
              {ocrItems.map((it) => (
                <div
                  key={it.id}
                  className={`rounded-[20px] p-3 border transition ${
                    it.selected ? 'bg-[#FFFFFF] border-[#111111]/15' : 'bg-[#F4F4F2] border-transparent opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <button
                      type="button"
                      onClick={() =>
                        setOcrItems((prev) =>
                          prev.map((p) => (p.id === it.id ? { ...p, selected: !p.selected } : p))
                        )
                      }
                      className="flex items-center gap-1.5 text-xs font-bold text-[#111111]"
                    >
                      {it.selected ? (
                        <CheckSquare className="w-4 h-4 text-[#111111]" />
                      ) : (
                        <Square className="w-4 h-4 text-[#8A8A86]" />
                      )}
                      {it.fundName}
                    </button>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#EAF6C9] text-[#1D3B0A] font-semibold tabular">
                      {(it.confidence * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-xs">
                    <input
                      value={it.accountName}
                      onChange={(e) =>
                        setOcrItems((prev) =>
                          prev.map((p) => (p.id === it.id ? { ...p, accountName: e.target.value } : p))
                        )
                      }
                      className="px-2 py-1.5 rounded-xl bg-[#F4F4F2] text-[#111111]"
                    />
                    <input
                      type="number"
                      value={it.marketValue}
                      onChange={(e) =>
                        setOcrItems((prev) =>
                          prev.map((p) =>
                            p.id === it.id ? { ...p, marketValue: parseFloat(e.target.value) || 0 } : p
                          )
                        )
                      }
                      className="px-2 py-1.5 rounded-xl bg-[#F4F4F2] text-[#111111] font-bold tabular"
                    />
                    <input
                      type="number"
                      value={it.holdingProfit}
                      onChange={(e) =>
                        setOcrItems((prev) =>
                          prev.map((p) =>
                            p.id === it.id ? { ...p, holdingProfit: parseFloat(e.target.value) || 0 } : p
                          )
                        )
                      }
                      className="px-2 py-1.5 rounded-xl bg-[#F4F4F2] text-[#111111] font-bold tabular"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </BottomDrawer>
  );
};
