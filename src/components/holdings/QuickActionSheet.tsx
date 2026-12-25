import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  TrendingUp,
  TrendingDown,
  ScanLine,
  Search,
  Check,
  Upload,
  CheckSquare,
  Square,
  Image as ImageIcon,
  Code2,
  AlertTriangle,
  Cpu,
  Copy,
  Loader2,
  CalendarClock,
  Pause,
  Play,
  Trash2,
} from 'lucide-react';
import { BottomDrawer } from '../common/Modal';
import { FundPicker } from '../common/FundPicker';
import { SlidingSegmentedControl } from '../common/SlidingSegmentedControl';
import { ObsidianToggle, SPRING_TACTILE, SwipeConfirmSlider, TactileStepper } from '../common/TactileUI';
import { useFundStore } from '../../store/useFundStore';
import { FUND_PRESETS } from '../../utils/fundCatalog';
import { calculateBuyOrder, calculateSellOrder, formatDateISO } from '../../utils/finance';
import { getNextAutoDcaDate } from '../../utils/autoDca';
import {
  OCR_EXTRACTION_PROMPT,
  OfflineOcrBatchError,
  recognizeHoldingsOfflineBatch,
} from '../../services/ocrService';
import { fetchOfficialFundNav, searchFundsEastmoney } from '../../services/marketApi';
import { cleanAndParseLlmJson } from '../../services/ocrTextLlmService';
import {
  computeOrderSchedule,
  inferMarketType,
  MARKET_META,
} from '../../utils/marketRules';
import type { MarketType, OcrParsedItem, PlanFrequency } from '../../types';

export type QuickActionMode = 'buy' | 'auto_dca' | 'sell' | 'ocr';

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
  const plans = useFundStore((s) => s.plans);
  const activeAccountId = useFundStore((s) => s.activeAccountId);

  const addHoldingOrBuy = useFundStore((s) => s.addHoldingOrBuy);
  const sellHolding = useFundStore((s) => s.sellHolding);
  const addPlan = useFundStore((s) => s.addPlan);
  const togglePlanActive = useFundStore((s) => s.togglePlanActive);
  const deletePlan = useFundStore((s) => s.deletePlan);
  const importOcrItems = useFundStore((s) => s.importOcrItems);
  const showToast = useFundStore((s) => s.showToast);

  const [mode, setMode] = useState<QuickActionMode>(initialMode);

  // Manual Buy state
  const [search, setSearch] = useState('');
  const [fundCode, setFundCode] = useState(defaultFundCode || '');
  const [fundName, setFundName] = useState('');
  const [marketType, setMarketType] = useState<MarketType>('a_share');
  const [accountId, setAccountId] = useState(accounts[0]?.id || 'alipay');
  const [amount, setAmount] = useState(500);
  const [nav, setNav] = useState('');
  const [feeRatePct, setFeeRatePct] = useState('0.12');
  const [isPending, setIsPending] = useState(true);
  const [autoConfirm, setAutoConfirm] = useState(true);
  const [date, setDate] = useState(formatDateISO(new Date()));

  // Auto-DCA creator state
  const [dcaCode, setDcaCode] = useState(defaultFundCode || '');
  const [dcaName, setDcaName] = useState('');
  const [dcaMarketType, setDcaMarketType] = useState<MarketType>('qdii_us');
  const [dcaAccountId, setDcaAccountId] = useState(accounts[0]?.id || 'alipay');
  const [dcaFrequency, setDcaFrequency] = useState<PlanFrequency>('daily');
  const [dcaDow, setDcaDow] = useState(4);
  const [dcaDom, setDcaDom] = useState(15);
  const [dcaAmount, setDcaAmount] = useState('100');
  const [dcaFeePct, setDcaFeePct] = useState('0.12');
  const [dcaStartDate, setDcaStartDate] = useState(formatDateISO(new Date()));
  const [dcaActive, setDcaActive] = useState(true);

  // Sell state
  const [sellHoldingId, setSellHoldingId] = useState('');
  const [sellRatio, setSellRatio] = useState(0.25);
  const [sellNav, setSellNav] = useState('');
  const [sellFeePct, setSellFeePct] = useState('0.10');

  // OCR state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ocrStep, setOcrStep] = useState<'upload' | 'scanning' | 'review'>('upload');
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [thumbExpanded, setThumbExpanded] = useState(false);
  const [ocrSourceLabel, setOcrSourceLabel] = useState('');
  const [ocrHint, setOcrHint] = useState('');
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrItems, setOcrItems] = useState<OcrParsedItem[]>([]);
  const [overwriteExisting, setOverwriteExisting] = useState(true);
  const [lastCoordText, setLastCoordText] = useState('');
  const [showDebugTexts, setShowDebugTexts] = useState(false);
  const [showPromptJson, setShowPromptJson] = useState(false);
  const [rawJsonInput, setRawJsonInput] = useState('');

  // Buy-mode 6-digit fund code lookup state
  const [buyLookupLoading, setBuyLookupLoading] = useState(false);
  const [buyLookupMsg, setBuyLookupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [orderTime, setOrderTime] = useState(() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  });
  const lastBuyCodeRef = useRef('');

  const lookupBuyFundByCode = React.useCallback(async (rawCode: string) => {
    const code = rawCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setBuyLookupMsg({ ok: false, text: '请输入 6 位数字基金代码' });
      return;
    }
    setBuyLookupLoading(true);
    setBuyLookupMsg(null);
    lastBuyCodeRef.current = code;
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
      if (foundName) setFundName(foundName);
      if (foundMarket) {
        setMarketType(foundMarket);
        setIsPending((MARKET_META[foundMarket] || MARKET_META.a_share).confirmLagDays > 0);
      }
      if (navRes.status === 'fulfilled' && navRes.value.unitNav > 0) {
        setNav(navRes.value.unitNav.toFixed(4));
      }
      if (foundName) {
        setBuyLookupMsg({ ok: true, text: `已识别：${foundName}` });
      } else if (navRes.status === 'fulfilled') {
        setBuyLookupMsg({ ok: true, text: `已同步净值 ${navRes.value.unitNav.toFixed(4)}` });
      } else {
        setBuyLookupMsg({ ok: false, text: `未查到 ${code}，可手动填写名称` });
      }
    } catch (err) {
      setBuyLookupMsg({ ok: false, text: err instanceof Error ? err.message : '查询失败' });
    } finally {
      setBuyLookupLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!open || mode !== 'buy') return;
    const code = fundCode.trim();
    if (!/^\d{6}$/.test(code) || code === lastBuyCodeRef.current) return;
    const t = window.setTimeout(() => {
      void lookupBuyFundByCode(code);
    }, 400);
    return () => window.clearTimeout(t);
  }, [open, mode, fundCode, lookupBuyFundByCode]);

  React.useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setBuyLookupMsg(null);
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    setOrderTime(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`);
    lastBuyCodeRef.current = defaultFundCode || '';
    const nowStr = formatDateISO(now);
    setDate(nowStr);
    setDcaStartDate(nowStr);
    setSearch('');
    const resolvedAcc =
      defaultAccountId || (activeAccountId !== 'all' ? activeAccountId : accounts[0]?.id || 'alipay');
    setAccountId(resolvedAcc);
    setDcaAccountId(resolvedAcc);
    setDcaFrequency('daily');
    setDcaActive(true);

    if (defaultFundCode) {
      const existing = holdings.find((h) => h.fundCode === defaultFundCode);
      const watch = watchlist.find((w) => w.code === defaultFundCode);
      const preset = FUND_PRESETS.find((f) => f.code === defaultFundCode);
      const mt: MarketType = existing?.marketType || watch?.marketType || preset?.marketType || 'a_share';
      const meta = MARKET_META[mt] || MARKET_META.a_share;
      const resolvedName = existing?.fundName || watch?.name || preset?.name || '';
      const resolvedFee = ((existing?.defaultFeeRate ?? preset?.defaultFeeRate ?? meta.defaultFeeRate) * 100).toFixed(2);
      setFundCode(defaultFundCode);
      setFundName(resolvedName);
      setMarketType(mt);
      setDcaCode(defaultFundCode);
      setDcaName(resolvedName);
      setDcaMarketType(mt);
      setDcaFeePct(resolvedFee);
      const initNav = existing?.latestNav || watch?.unitNav || preset?.referenceNav || 0;
      setNav(initNav > 0 ? initNav.toFixed(4) : '');
      setFeeRatePct(resolvedFee);
      setIsPending(true);
      if (existing) {
        setSellHoldingId(existing.id);
        setSellNav(existing.latestNav > 0 ? existing.latestNav.toFixed(4) : '');
      }
      if (initNav <= 0 && /^\d{6}$/.test(defaultFundCode)) {
        void lookupBuyFundByCode(defaultFundCode);
      }
    } else if (holdings.length > 0) {
      setSellHoldingId(holdings[0].id);
      setSellNav(holdings[0].latestNav > 0 ? holdings[0].latestNav.toFixed(4) : '');
      const first = holdings[0];
      const mt: MarketType = first.marketType || 'a_share';
      const meta = MARKET_META[mt] || MARKET_META.a_share;
      const resolvedFee = ((first.defaultFeeRate ?? meta.defaultFeeRate) * 100).toFixed(2);
      setFundCode(first.fundCode);
      setFundName(first.fundName);
      setMarketType(mt);
      setDcaCode(first.fundCode);
      setDcaName(first.fundName);
      setDcaMarketType(mt);
      setDcaFeePct(resolvedFee);
      setDcaAccountId(first.accountId);
      setNav(first.latestNav > 0 ? first.latestNav.toFixed(4) : '');
      setFeeRatePct(resolvedFee);
      setIsPending(true);
      lastBuyCodeRef.current = first.fundCode;
    } else if (FUND_PRESETS.length > 0) {
      const first = FUND_PRESETS[0];
      const meta = MARKET_META[first.marketType] || MARKET_META.a_share;
      const resolvedFee = ((first.defaultFeeRate ?? meta.defaultFeeRate) * 100).toFixed(2);
      setFundCode(first.code);
      setFundName(first.name);
      setMarketType(first.marketType);
      setDcaCode('');
      setDcaName('');
      setDcaFeePct(resolvedFee);
      setNav(first.referenceNav > 0 ? first.referenceNav.toFixed(4) : '');
      setFeeRatePct(resolvedFee);
      setIsPending(true);
      lastBuyCodeRef.current = '';
    }
  }, [open, initialMode, defaultFundCode, defaultAccountId, activeAccountId, accounts, holdings, watchlist, lookupBuyFundByCode]);

  const quickBuyChips = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (holdings.length > 0 && !q) {
      return holdings.slice(0, 8).map((h) => ({
        key: h.id,
        code: h.fundCode,
        name: h.fundName,
        shortLabel: h.fundName.length > 10 ? h.fundName.slice(0, 10) : h.fundName,
        marketType: h.marketType,
        nav: h.latestNav,
        feeRate: h.defaultFeeRate,
        accountId: h.accountId,
        isHolding: true,
      }));
    }
    const base = holdings.length > 0
      ? holdings.map((h) => ({
          key: h.id,
          code: h.fundCode,
          name: h.fundName,
          shortLabel: h.fundName.length > 10 ? h.fundName.slice(0, 10) : h.fundName,
          marketType: h.marketType,
          nav: h.latestNav,
          feeRate: h.defaultFeeRate,
          accountId: h.accountId,
          isHolding: true,
        }))
      : FUND_PRESETS.map((f) => ({
          key: f.code,
          code: f.code,
          name: f.name,
          shortLabel: f.shortName,
          marketType: f.marketType,
          nav: f.referenceNav,
          feeRate: f.defaultFeeRate,
          accountId: undefined as string | undefined,
          isHolding: false,
        }));
    if (!q) return base;
    const filtered = base.filter(
      (f) => f.code.includes(q) || f.name.toLowerCase().includes(q) || f.shortLabel.toLowerCase().includes(q)
    );
    if (filtered.length > 0) return filtered;
    return FUND_PRESETS.filter(
      (f) => f.code.includes(q) || f.name.toLowerCase().includes(q) || f.shortName.toLowerCase().includes(q)
    ).map((f) => ({
      key: f.code,
      code: f.code,
      name: f.name,
      shortLabel: f.shortName,
      marketType: f.marketType,
      nav: f.referenceNav,
      feeRate: f.defaultFeeRate,
      accountId: undefined as string | undefined,
      isHolding: false,
    }));
  }, [search, holdings]);

  const parsedNav = parseFloat(nav) || 0;
  const buyPreview = calculateBuyOrder(
    amount,
    parsedNav > 0 ? parsedNav : 1,
    (parseFloat(feeRatePct) || 0) / 100
  );

  const marketMeta = MARKET_META[marketType] || MARKET_META.a_share;
  const schedule = computeOrderSchedule(orderTime || date, marketType);
  const expectedConfirmDate = schedule.expectedConfirmDate;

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
      nav: parsedNav,
      feeRate: (parseFloat(feeRatePct) || 0) / 100,
      date: schedule.tradeDate,
      orderTime: orderTime.replace('T', ' '),
      targetNavDate: schedule.targetNavDate,
      expectedConfirmDate: schedule.expectedConfirmDate,
      type: 'buy',
      status: isPending ? 'pending' : 'confirmed',
      autoConfirm: isPending ? autoConfirm : undefined,
      source: 'manual',
      note: isPending
        ? `手动加仓待确认（${schedule.afterCutoff ? '15:00后顺延' : '当日15:00前'}，净值日 ${schedule.targetNavDate.slice(5)}，预计 ${schedule.expectedConfirmDate.slice(5)} 确认）`
        : '手动加仓（已确认持仓·外扣法）',
    });
    onClose();
  };

  const handleCreateAutoDca = () => {
    const amt = parseFloat(dcaAmount);
    if (!dcaCode.trim() || !dcaName.trim() || !Number.isFinite(amt) || amt <= 0) {
      showToast('请先选择基金并输入有效定投金额', 'error');
      return;
    }
    addPlan({
      fundCode: dcaCode.trim(),
      fundName: dcaName.trim(),
      accountId: dcaAccountId,
      marketType: dcaMarketType,
      frequency: dcaFrequency,
      dayOfWeek: dcaFrequency === 'weekly' || dcaFrequency === 'biweekly' ? dcaDow : undefined,
      dayOfMonth: dcaFrequency === 'monthly' ? dcaDom : undefined,
      amount: amt,
      feeRate: (parseFloat(dcaFeePct) || 0) / 100,
      startDate: dcaStartDate || formatDateISO(new Date()),
      active: dcaActive,
    });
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

  const copyTextSafe = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`已复制${label}`, 'success');
    } catch {
      showToast('复制失败，请手动长按选择文本', 'error');
    }
  };

  const handleOfflineBatchUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    previewUrls.forEach((u) => URL.revokeObjectURL(u));
    const urls = fileList.map((f) => URL.createObjectURL(f));
    setPreviewUrls(urls);
    setThumbExpanded(false);
    setOcrError(null);
    setLastCoordText('');
    setShowDebugTexts(false);
    setOcrSourceLabel('正在运行 100% 本地 ML Kit 离线 OCR + 4 列坐标解析...');
    setOcrStep('scanning');

    try {
      const res = await recognizeHoldingsOfflineBatch(
        fileList,
        accounts[0]?.name || '支付宝',
        (msg) => setOcrSourceLabel(msg)
      );
      setLastCoordText(res.rawBoxDebugText);
      setOcrItems(res.items);
      setOcrHint(res.rawHint);
      setOcrStep('review');
    } catch (err) {
      if (err instanceof OfflineOcrBatchError) {
        setLastCoordText(err.rawBoxDebugText);
        setShowDebugTexts(Boolean(err.rawBoxDebugText));
      }
      const msg = err instanceof Error ? err.message : '离线 OCR 解析失败，请查看原始识别框';
      setOcrError(msg);
      setOcrStep('upload');
      showToast('离线识别未解析出持仓，可展开原始识别框排查', 'error');
    }
  };

  const handleParseManualJson = () => {
    try {
      const parsed = cleanAndParseLlmJson(
        rawJsonInput,
        accounts[0]?.name || '支付宝',
        lastCoordText
      );
      if (parsed.length === 0) {
        showToast('未解析到有效基金 JSON 数组', 'error');
        return;
      }
      setOcrError(null);
      setOcrItems(parsed);
      const fundCount = parsed.filter((i) => i.assetType !== 'cash').length;
      const cashCount = parsed.filter((i) => i.assetType === 'cash').length;
      setOcrHint(
        `已清洗并解析出 ${fundCount} 只基金${
          cashCount > 0 ? ` + ${cashCount} 项现金（已默认取消勾选）` : ''
        }，请核对后批量入库。`
      );
      setOcrStep('review');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'JSON 格式有误，请检查括号与字段名', 'error');
    }
  };

  const handleResetOcr = () => {
    previewUrls.forEach((u) => URL.revokeObjectURL(u));
    setPreviewUrls([]);
    setThumbExpanded(false);
    setOcrSourceLabel('');
    setOcrStep('upload');
    setOcrItems([]);
    setOcrHint('');
    setOcrError(null);
    setLastCoordText('');
    setShowDebugTexts(false);
  };

  const selectedOcrCount = ocrItems.filter((i) => i.selected).length;

  return (
    <BottomDrawer
      open={open}
      zIndex={70}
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
            label={`右滑确认加仓 · ¥${amount.toLocaleString('zh-CN')}`}
            doneLabel={`已加仓 · ¥${amount.toLocaleString('zh-CN')}`}
            disabled={amount <= 0 || !fundCode.trim()}
            onConfirm={handleConfirmBuy}
          />
        ) : mode === 'auto_dca' ? (
          <button
            type="button"
            onClick={handleCreateAutoDca}
            disabled={!dcaCode.trim() || !dcaName.trim() || (parseFloat(dcaAmount) || 0) <= 0}
            className="w-full py-3.5 rounded-full bg-[#111111] text-[#C7E96E] text-sm font-bold disabled:opacity-40 transition-opacity"
          >
            创建自动定投计划 · ¥{parseFloat(dcaAmount) || 0}/期
          </button>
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
                onConfirm={async () => {
                  setOcrStep('scanning');
                  setOcrSourceLabel(`正在按官方净值(DWJZ)反推 ${selectedOcrCount} 只基金份额并入库...`);
                  try {
                    await importOcrItems(ocrItems, {
                      overwriteExisting,
                      onProgress: (msg) => setOcrSourceLabel(msg),
                    });
                    handleResetOcr();
                    onClose();
                  } catch (err) {
                    setOcrStep('review');
                    showToast(err instanceof Error ? err.message : '导入失败，请重试', 'error');
                  }
                }}
              />
            </div>
          </div>
        ) : undefined
      }
    >
      {/* Bento Inversion 2x2 Mode Switcher */}
      <div className="grid grid-cols-2 gap-2 mb-4">
        {[
          { id: 'buy' as const, label: '手动加仓', sub: '单笔买入·可选在途', icon: TrendingUp },
          { id: 'auto_dca' as const, label: '自动定投', sub: '每交易日自动补录转正', icon: CalendarClock },
          { id: 'sell' as const, label: '止盈减仓', sub: '移动加权平均结转', icon: TrendingDown },
          { id: 'ocr' as const, label: '截图识别', sub: '离线批量导入持仓', icon: ScanLine },
        ].map(({ id, label, sub, icon: Icon }) => {
          const active = mode === id;
          return (
            <motion.button
              key={id}
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={() => setMode(id)}
              className={`rounded-[20px] px-3 py-2.5 text-left transition-colors duration-200 border flex items-center gap-2.5 ${
                active
                  ? 'bg-[#111111] text-white border-[#111111]'
                  : 'bg-[#F4F4F2] text-[#111111] border-transparent'
              }`}
            >
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  active ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-white text-[#111111]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 stroke-[2.4]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold leading-tight">{label}</div>
                <div className={`text-[9.5px] mt-0.5 truncate ${active ? 'text-white/60' : 'text-[#8A8A86]'}`}>
                  {sub}
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* MODE 1: MANUAL BUY */}
      {mode === 'buy' && (
        <div className="space-y-3.5 pb-1">
          <div>
            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 text-[#8A8A86] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={holdings.length > 0 ? '筛选我的持仓或搜索代码' : '搜索美股 / A股 / 港股 / 黄金 / 债券基金'}
                className="w-full pl-9 pr-3 py-2 rounded-full bg-[#ECECE9] text-xs text-[#111111] placeholder:text-[#8A8A86] focus:outline-none"
              />
            </div>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {quickBuyChips.map((f) => {
                const selected = fundCode === f.code;
                const mt = MARKET_META[f.marketType] || MARKET_META.a_share;
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => {
                      setFundCode(f.code);
                      setFundName(f.name);
                      setMarketType(f.marketType);
                      if (f.accountId) setAccountId(f.accountId);
                      setNav(f.nav > 0 ? f.nav.toFixed(4) : '');
                      setFeeRatePct((f.feeRate * 100).toFixed(2));
                      setIsPending(mt.confirmLagDays > 0);
                      lastBuyCodeRef.current = f.code;
                    }}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-left transition-colors ${
                      selected ? 'bg-[#111111] text-white' : 'bg-[#F4F4F2] text-[#111111]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap">
                      {f.shortLabel}
                      {selected && <Check className="w-3 h-3 text-[#C7E96E]" />}
                    </div>
                    <div className={`text-[9.5px] tabular ${selected ? 'text-white/60' : 'text-[#8A8A86]'}`}>
                      {f.isHolding ? '持仓' : mt.shortLabel} · {f.code}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Editable 6-digit fund code + auto lookup + editable fund name */}
          <div className="space-y-2">
            <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
              <label className="rounded-[16px] bg-[#F4F4F2] px-3 py-1.5 block">
                <span className="text-[9.5px] text-[#8A8A86] block">基金代码（6位自动识名）</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={fundCode}
                  onChange={(e) => setFundCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="如 017641"
                  className="w-full bg-transparent text-xs font-bold text-[#111111] tabular focus:outline-none"
                />
              </label>
              <button
                type="button"
                disabled={buyLookupLoading}
                onClick={() => void lookupBuyFundByCode(fundCode)}
                className="h-[46px] px-3 rounded-[16px] bg-[#111111] text-[#C7E96E] text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
              >
                {buyLookupLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                查名称
              </button>
            </div>
            <label className="rounded-[16px] bg-[#F4F4F2] px-3 py-1.5 block">
              <span className="text-[9.5px] text-[#8A8A86] block">基金名称（可手动修改）</span>
              <input
                type="text"
                value={fundName}
                onChange={(e) => setFundName(e.target.value)}
                placeholder="输入或自动识别官方名称"
                className="w-full bg-transparent text-xs font-bold text-[#111111] focus:outline-none"
              />
            </label>
            {buyLookupMsg && (
              <div
                className={`rounded-[12px] px-3 py-1 text-[10px] font-semibold ${
                  buyLookupMsg.ok ? 'bg-[#EAF6C9] text-[#1D3B0A]' : 'bg-[#FCE8E8] text-[#9E2A2B]'
                }`}
              >
                {buyLookupMsg.text}
              </div>
            )}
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

          {/* Top Order Status Toggle: 买入待确认（在途） vs 已确认持仓 */}
          <SlidingSegmentedControl
            value={isPending ? 'pending' : 'confirmed'}
            onChange={(v) => setIsPending(v === 'pending')}
            variant="dark"
            ariaLabel="买入确认状态"
            options={[
              { value: 'pending', label: '● 买入待确认（在途）' },
              { value: 'confirmed', label: '✓ 已确认持仓' },
            ]}
          />

          {isPending && (
            <div className="space-y-2">
              <div className="rounded-[18px] bg-[#F4F4F2] px-3.5 py-2 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[#111111]">净值公布后自动确认</div>
                  <div className="text-[10px] text-[#8A8A86]">
                    拉取到 {schedule.targetNavDate.slice(5)} 官方 DWJZ 时自动按外扣法转正
                  </div>
                </div>
                <ObsidianToggle
                  checked={autoConfirm}
                  onChange={() => setAutoConfirm((v) => !v)}
                  ariaLabel="净值公布后自动确认"
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {[
                  {
                    label: '今日15:00前',
                    active:
                      orderTime.slice(0, 10) === formatDateISO(new Date()) &&
                      Number(orderTime.slice(11, 13)) < 15,
                    apply: () => {
                      const d = formatDateISO(new Date());
                      setOrderTime(`${d}T14:30`);
                      setDate(d);
                    },
                  },
                  {
                    label: '今日15:00后',
                    active:
                      orderTime.slice(0, 10) === formatDateISO(new Date()) &&
                      Number(orderTime.slice(11, 13)) >= 15,
                    apply: () => {
                      const d = formatDateISO(new Date());
                      setOrderTime(`${d}T15:30`);
                      setDate(d);
                    },
                  },
                  {
                    label: '昨日15:00前',
                    active: orderTime.slice(0, 10) !== formatDateISO(new Date()),
                    apply: () => {
                      const dt = new Date();
                      dt.setDate(dt.getDate() - 1);
                      const d = formatDateISO(dt);
                      setOrderTime(`${d}T14:30`);
                      setDate(d);
                    },
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={preset.apply}
                    className={`py-1.5 rounded-full text-[10.5px] font-bold transition-colors ${
                      preset.active ? 'bg-[#111111] text-[#C7E96E]' : 'bg-[#F4F4F2] text-[#8A8A86]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="rounded-[18px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[10px] text-[#8A8A86] block">
                {isPending ? '下单时间（15:00截单）' : '确认/交易时间'}
              </span>
              <input
                type="datetime-local"
                value={orderTime}
                onChange={(e) => {
                  setOrderTime(e.target.value);
                  if (e.target.value) setDate(e.target.value.slice(0, 10));
                }}
                className="w-full bg-transparent text-[10.5px] font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
            <label className="rounded-[18px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[10px] text-[#8A8A86] block">
                {isPending ? '参考净值（转正用DWJZ）' : '确认净值'}
              </span>
              <input
                type="number"
                step="0.0001"
                value={nav}
                onChange={(e) => setNav(e.target.value)}
                placeholder="自动同步"
                className="w-full bg-transparent text-xs font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
          </div>

          {/* Fee rate quick presets + custom */}
          <div className="rounded-[18px] bg-[#F4F4F2] px-3 py-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-[#8A8A86]">申购费率（公募外扣法）</span>
              <div className="inline-flex items-center gap-1">
                <input
                  type="number"
                  step="0.01"
                  value={feeRatePct}
                  onChange={(e) => setFeeRatePct(e.target.value)}
                  className="w-12 rounded-md bg-white px-1.5 py-0.5 text-right text-[11px] font-bold text-[#111111] tabular focus:outline-none"
                />
                <span className="text-[10px] text-[#8A8A86]">%</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { val: '0', label: '0% (C类)' },
                { val: '0.12', label: '0.12%' },
                { val: '0.15', label: '0.15% (A类1折)' },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setFeeRatePct(opt.val)}
                  className={`py-1 rounded-full text-[10px] font-bold transition-colors ${
                    Number(feeRatePct) === Number(opt.val)
                      ? 'bg-[#111111] text-[#C7E96E]'
                      : 'bg-white text-[#555550]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Schedule & outer-fee calculation preview */}
          <div className="rounded-[20px] bg-[#F4F4F2] px-3.5 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] tabular">
              <span className="text-[#8A8A86]">
                外扣费 <strong className="text-[#111111]">¥{buyPreview.fee.toFixed(2)}</strong>
              </span>
              <span className="text-[#8A8A86]">
                净额 <strong className="text-[#111111]">¥{buyPreview.netAmount.toFixed(2)}</strong> · 约{' '}
                <strong className="text-[#111111]">
                  {parsedNav > 0 ? buyPreview.confirmedShares.toFixed(4) : '--'} 份
                </strong>
              </span>
            </div>
            <div className="text-[10px] text-[#8A8A86] leading-snug">
              {isPending ? (
                <>
                  规则：<strong className="text-[#111111]">{marketMeta.label}</strong>（
                  {schedule.afterCutoff ? '15:00后/非交易日顺延' : '15:00前'}）→ 净值归属日{' '}
                  <strong className="text-[#111111] tabular">{schedule.targetNavDate.slice(5)}</strong>
                  ，预计 <strong className="text-[#5C4406] tabular">{expectedConfirmDate.slice(5)}</strong>{' '}
                  确认（同步到 DWJZ 后自动转正）
                </>
              ) : (
                <>
                  立即按外扣法计入已确认份额，总成本 = 原成本 + ¥{amount.toFixed(2)}（含申购费）
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODE 1.5: AUTO DCA */}
      {mode === 'auto_dca' && (
        <div className="space-y-3 pb-2">
          <div className="rounded-[16px] bg-[#EAF6C9] px-3 py-2 text-[10.5px] font-medium text-[#1D3B0A] leading-snug">
            按交易日自动生成待确认订单，净值公布后自动转正，无需手动打卡。
          </div>

          <FundPicker
            selectedCode={dcaCode}
            title="选择自动定投基金"
            onSelect={(info) => {
              setDcaCode(info.fundCode);
              setDcaName(info.fundName);
              setDcaMarketType(info.marketType);
              if (info.accountId) setDcaAccountId(info.accountId);
              if (info.defaultFeeRate !== undefined) {
                setDcaFeePct((info.defaultFeeRate * 100).toFixed(2));
              }
            }}
          />

          {dcaName && (
            <div className="rounded-[14px] bg-[#111111] text-white px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold truncate">{dcaName}</div>
                <div className="text-[9.5px] text-white/60 tabular">
                  {dcaCode} · {(MARKET_META[dcaMarketType] || MARKET_META.a_share).shortLabel}
                </div>
              </div>
              <Check className="w-4 h-4 text-[#C7E96E] shrink-0" />
            </div>
          )}

          {/* Frequency pills */}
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
                  onClick={() => setDcaFrequency(opt.id)}
                  className={`py-2 rounded-full text-[11px] font-bold transition-colors ${
                    dcaFrequency === opt.id
                      ? 'bg-[#111111] text-[#C7E96E]'
                      : 'bg-[#F4F4F2] text-[#8A8A86]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {(dcaFrequency === 'weekly' || dcaFrequency === 'biweekly') && (
              <div className="flex gap-1 overflow-x-auto no-scrollbar pt-1">
                {[
                  { v: 1, l: '周一' },
                  { v: 2, l: '周二' },
                  { v: 3, l: '周三' },
                  { v: 4, l: '周四' },
                  { v: 5, l: '周五' },
                ].map((d) => (
                  <button
                    key={d.v}
                    type="button"
                    onClick={() => setDcaDow(d.v)}
                    className={`px-3 py-1 rounded-full text-[10.5px] font-semibold shrink-0 ${
                      dcaDow === d.v ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-[#ECECE9] text-[#555550]'
                    }`}
                  >
                    {d.l}
                  </button>
                ))}
              </div>
            )}
            {dcaFrequency === 'monthly' && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[11px] text-[#8A8A86]">每月</span>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={dcaDom}
                  onChange={(e) => setDcaDom(Math.min(28, Math.max(1, parseInt(e.target.value, 10) || 1)))}
                  className="w-16 rounded-full bg-[#F4F4F2] px-3 py-1 text-xs font-bold text-center tabular focus:outline-none"
                />
                <span className="text-[11px] text-[#8A8A86]">日（遇休市顺延）</span>
              </div>
            )}
          </div>

          {/* Amount + Account + Fee */}
          <div className="grid grid-cols-2 gap-2">
            <label className="rounded-[16px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[9.5px] text-[#8A8A86] block">单期金额（元）</span>
              <input
                type="number"
                inputMode="decimal"
                value={dcaAmount}
                onChange={(e) => setDcaAmount(e.target.value)}
                placeholder="如 10 / 50 / 100"
                className="w-full bg-transparent text-sm font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
            <label className="rounded-[16px] bg-[#F4F4F2] px-3 py-2 block">
              <span className="text-[9.5px] text-[#8A8A86] block">生效日期</span>
              <input
                type="date"
                value={dcaStartDate}
                onChange={(e) => setDcaStartDate(e.target.value)}
                className="w-full bg-transparent text-xs font-bold text-[#111111] tabular mt-0.5 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex gap-1.5 flex-wrap">
            {['10', '50', '100', '200', '500'].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setDcaAmount(v)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold tabular ${
                  dcaAmount === v ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-[#F4F4F2] text-[#111111]'
                }`}
              >
                ¥{v}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[11px] text-[#8A8A86] shrink-0 mr-1">扣款账户</span>
            {accounts.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setDcaAccountId(a.id)}
                className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                  dcaAccountId === a.id ? 'bg-[#111111] text-white' : 'bg-[#ECECE9] text-[#8A8A86]'
                }`}
              >
                {a.name}
              </button>
            ))}
          </div>

          <div className="rounded-[16px] bg-[#F4F4F2] px-3 py-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-[#8A8A86]">申购费率</span>
              <div className="inline-flex items-center gap-1">
                <input
                  type="number"
                  step="0.01"
                  value={dcaFeePct}
                  onChange={(e) => setDcaFeePct(e.target.value)}
                  className="w-12 rounded-md bg-white px-1.5 py-0.5 text-right text-[11px] font-bold text-[#111111] tabular focus:outline-none"
                />
                <span className="text-[10px] text-[#8A8A86]">%</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {['0', '0.12', '0.15'].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setDcaFeePct(v)}
                  className={`py-1 rounded-full text-[10px] font-bold ${
                    Number(dcaFeePct) === Number(v)
                      ? 'bg-[#111111] text-[#C7E96E]'
                      : 'bg-white text-[#555550]'
                  }`}
                >
                  {v}%
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-[16px] bg-[#F4F4F2] px-3 py-2">
            <span className="text-[11px] font-semibold text-[#111111]">扣款状态</span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setDcaActive(true)}
                className={`px-3 py-1 rounded-full text-[10.5px] font-bold ${
                  dcaActive ? 'bg-[#C7E96E] text-[#1D3B0A]' : 'bg-white text-[#8A8A86]'
                }`}
              >
                运行中
              </button>
              <button
                type="button"
                onClick={() => setDcaActive(false)}
                className={`px-3 py-1 rounded-full text-[10.5px] font-bold ${
                  !dcaActive ? 'bg-[#111111] text-white' : 'bg-white text-[#8A8A86]'
                }`}
              >
                已暂停
              </button>
            </div>
          </div>

          {plans.length > 0 && (
            <div className="pt-2 space-y-1.5">
              <div className="text-[10.5px] font-bold text-[#8A8A86]">
                已有自动定投计划（{plans.length}）
              </div>
              {plans.map((p) => {
                const freqText =
                  p.frequency === 'daily'
                    ? '每交易日'
                    : p.frequency === 'weekly'
                      ? '每周'
                      : p.frequency === 'biweekly'
                        ? '每两周'
                        : `每月${p.dayOfMonth ?? 1}日`;
                const nextDate = getNextAutoDcaDate(p, formatDateISO(new Date()));
                const count = p.totalExecutedCount ?? p.totalCheckIns ?? 0;
                return (
                  <div
                    key={p.id}
                    className="rounded-[16px] bg-[#F4F4F2] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-[#111111] truncate">
                        {p.fundName}
                      </div>
                      <div className="text-[9.5px] text-[#8A8A86] tabular mt-0.5">
                        {freqText} ¥{p.amount} · {p.active ? '运行中' : '已暂停'}
                        {nextDate ? ` · 下次 ${nextDate.slice(5)}` : ''} · 累计 {count} 期
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => togglePlanActive(p.id)}
                        className="w-7 h-7 rounded-full bg-white flex items-center justify-center text-[#111111]"
                        aria-label={p.active ? '暂停计划' : '恢复计划'}
                      >
                        {p.active ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePlan(p.id)}
                        className="w-7 h-7 rounded-full bg-white flex items-center justify-center text-[#9E2A2B]"
                        aria-label="删除计划"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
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
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { val: '0', label: '0%' },
                  { val: '0.5', label: '0.5%' },
                  { val: '1.5', label: '1.5% (<7天)' },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setSellFeePct(opt.val)}
                    className={`py-1.5 rounded-full text-[10.5px] font-bold transition-colors ${
                      Number(sellFeePct) === Number(opt.val)
                        ? 'bg-[#111111] text-[#C7E96E]'
                        : 'bg-[#F4F4F2] text-[#555550]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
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
              {ocrError && (
                <div className="rounded-[20px] bg-[#FCE8E8] border border-[#EF5B5B]/25 p-3 space-y-2">
                  <div className="flex items-start gap-2 text-[11px] font-semibold text-[#9E2A2B] leading-snug">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{ocrError}</span>
                  </div>
                  {lastCoordText && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyTextSafe('原始识别框', lastCoordText)}
                        className="px-3 py-1.5 rounded-full bg-[#111111] text-[#C7E96E] text-[10.5px] font-bold flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" />
                        复制原始识别框
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDebugTexts((v) => !v)}
                        className="px-3 py-1.5 rounded-full bg-white text-[#555550] text-[10.5px] font-bold border border-black/10"
                      >
                        {showDebugTexts ? '收起原始识别框' : '查看原始识别框'}
                      </button>
                    </div>
                  )}

                  {showDebugTexts && lastCoordText && (
                    <div className="rounded-xl bg-white p-2 space-y-1">
                      <div className="flex items-center justify-between text-[9.5px] font-bold text-[#111111]">
                        <span>原始识别框（归一化 x, y, w, h）</span>
                        <button
                          type="button"
                          onClick={() => void copyTextSafe('原始识别框', lastCoordText)}
                          className="text-[#4A2FC7] font-semibold"
                        >
                          复制
                        </button>
                      </div>
                      <pre className="text-[9px] text-[#555550] max-h-36 overflow-auto whitespace-pre-wrap font-mono leading-relaxed">
                        {lastCoordText}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleOfflineBatchUpload}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-6 px-4 rounded-[24px] bg-[#F4F4F2] border-2 border-dashed border-[#111111]/15 hover:border-[#111111]/35 transition flex flex-col items-center gap-2"
              >
                <div className="w-12 h-12 rounded-full bg-[#111111] text-[#C7E96E] flex items-center justify-center">
                  <Cpu className="w-5 h-5" />
                </div>
                <div className="text-sm font-bold text-[#111111]">
                  选择「全部持有」截图（100% 离线 · 支持多图）
                </div>
                <div className="text-[11px] text-[#8A8A86] leading-relaxed text-center">
                  零 API Key · 不调用任何云端大模型 · 不上传图片
                  <br />
                  4 列固定 X 区间对齐 · 自动区分 A/C 份额 · 过滤余额宝
                </div>
              </button>

              <button
                type="button"
                onClick={() => setShowPromptJson((v) => !v)}
                className="w-full py-2 rounded-full bg-white border border-black/[0.06] text-[#8A8A86] text-[11px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Code2 className="w-3.5 h-3.5" />
                {showPromptJson ? '收起 Prompt 与 JSON 导入' : '粘贴 JSON 数组导入（自动剥离 <think>）/ 查看 Prompt'}
              </button>

              {showPromptJson && (
                <div className="space-y-2 rounded-[20px] bg-[#F4F4F2] p-3">
                  <div className="text-[10px] font-bold text-[#111111]">
                    内置解析 Prompt（可直接粘贴带 &lt;think&gt; 或 Markdown 围栏的 JSON 输出）
                  </div>
                  <pre className="text-[9.5px] text-[#8A8A86] bg-white rounded-xl p-2.5 max-h-28 overflow-auto whitespace-pre-wrap leading-relaxed">
                    {OCR_EXTRACTION_PROMPT}
                  </pre>
                  <textarea
                    rows={4}
                    value={rawJsonInput}
                    onChange={(e) => setRawJsonInput(e.target.value)}
                    placeholder='粘贴大模型返回的 JSON 数组（可含 <think>...</think> 或 ```json 围栏）'
                    className="w-full rounded-xl bg-white p-2.5 text-[11px] text-[#111111] tabular focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleParseManualJson}
                    className="w-full py-2 rounded-full bg-[#111111] text-[#C7E96E] text-xs font-bold"
                  >
                    清洗并解析 JSON 进入核对列表
                  </button>
                </div>
              )}
            </>
          )}

          {ocrStep === 'scanning' && (
            <div className="py-6 flex flex-col items-center gap-3">
              <div className="relative w-44 h-52 rounded-[24px] overflow-hidden bg-[#F4F4F2] border border-black/5 flex items-center justify-center">
                {previewUrls[0] ? (
                  <img src={previewUrls[0]} alt="截图预览" className="w-full h-full object-cover opacity-80" />
                ) : (
                  <ImageIcon className="w-10 h-10 text-[#8A8A86]" />
                )}
                {previewUrls.length > 1 && (
                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-[#111111]/80 text-[#C7E96E] text-[10px] font-bold">
                    共 {previewUrls.length} 张
                  </span>
                )}
                <div className="absolute inset-x-0 top-0 h-full pointer-events-none">
                  <div className="w-full h-1 bg-[#C7E96E] shadow-[0_0_18px_5px_rgba(199,233,110,0.9)] animate-scan" />
                </div>
              </div>
              <div className="text-xs font-bold text-[#111111] flex items-center gap-1.5 text-center px-3">
                <ScanLine className="w-4 h-4 animate-pulse shrink-0" />
                <span>{ocrSourceLabel || '正在识别截图内全部基金并匹配代码...'}</span>
              </div>
            </div>
          )}

          {ocrStep === 'review' && (
            <div className="space-y-2.5">
              {previewUrls.length > 0 && (
                <button
                  type="button"
                  onClick={() => setThumbExpanded((v) => !v)}
                  className="w-full rounded-[20px] bg-[#F4F4F2] border border-black/[0.06] p-2 flex flex-col gap-2 text-left"
                >
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                    {previewUrls.map((url, i) => (
                      <img
                        key={url}
                        src={url}
                        alt={`原始持仓截图 ${i + 1}`}
                        className={`rounded-xl object-cover shrink-0 border border-black/10 transition-all ${
                          thumbExpanded ? 'w-56 h-auto max-h-72 object-contain bg-white' : 'w-12 h-16'
                        }`}
                      />
                    ))}
                    {!thumbExpanded && (
                      <div className="min-w-0 flex-1 pl-1">
                        <div className="text-[11px] font-bold text-[#111111] flex items-center gap-1">
                          <Upload className="w-3 h-3 text-[#8A8A86]" />
                          对照 {previewUrls.length} 张原图（点击放大）
                        </div>
                        <div className="text-[10px] text-[#8A8A86] mt-0.5 leading-snug">
                          标黄项需重点核对；现金/货币项已默认取消勾选
                        </div>
                      </div>
                    )}
                  </div>
                </button>
              )}

              <label className="rounded-[16px] bg-white border border-black/[0.07] px-3 py-2 flex items-center justify-between gap-2 cursor-pointer">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-[#111111]">
                    覆盖更新已有持仓（按代码+账户合并）
                  </div>
                  <div className="text-[9.5px] text-[#8A8A86]">
                    防止重复导入叠加份额；A 类与 C 类独立共存不互相覆盖
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={overwriteExisting}
                  onChange={(e) => setOverwriteExisting(e.target.checked)}
                  className="w-4 h-4 accent-[#111111] shrink-0"
                />
              </label>

              <div className="rounded-[16px] bg-[#FCE89C] text-[#5C4406] px-3 py-2 text-[11px] leading-relaxed">
                {ocrHint}
              </div>

              {ocrItems.map((it) => {
                const mt = MARKET_META[it.marketType];
                const isLowConf = it.confidence < 0.78;
                const isCodeMissing = !it.fundCode.trim();
                const isAmountMissing = it.marketValue <= 0;
                const needsAttention =
                  isLowConf || isCodeMissing || isAmountMissing || Boolean(it.profitMissing);

                return (
                  <div
                    key={it.id}
                    className={`rounded-[20px] p-3 border transition ${
                      !it.selected
                        ? 'bg-[#F4F4F2] border-transparent opacity-60'
                        : needsAttention
                          ? 'bg-[#FFFBEF] border-[#E0A82E]/60'
                          : 'bg-[#FFFFFF] border-[#111111]/15'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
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
                      {it.assetType === 'cash' ? (
                        <span className="shrink-0 text-[9.5px] px-2 py-0.5 rounded-full font-bold bg-[#ECECE9] text-[#555550]">
                          现金/货币
                        </span>
                      ) : (
                        <span
                          className="shrink-0 text-[9.5px] px-2 py-0.5 rounded-full font-bold"
                          style={{ backgroundColor: mt.softBg, color: mt.inkColor }}
                        >
                          {mt.shortLabel}
                        </span>
                      )}
                    </div>

                    {(needsAttention || it.confidence > 0) && (
                      <div className="flex flex-wrap items-center gap-1 mb-2">
                        <span
                          className={`text-[9.5px] px-1.5 py-0.5 rounded-full font-semibold tabular ${
                            isLowConf
                              ? 'bg-[#FCE89C] text-[#5C4406]'
                              : 'bg-[#ECECE9] text-[#8A8A86]'
                          }`}
                        >
                          置信 {Math.round(it.confidence * 100)}%
                        </span>
                        {isCodeMissing && (
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded-full font-semibold bg-[#FCE89C] text-[#5C4406]">
                            缺代码
                          </span>
                        )}
                        {isAmountMissing && (
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded-full font-semibold bg-[#FCE89C] text-[#5C4406]">
                            缺金额
                          </span>
                        )}
                        {it.profitMissing && (
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded-full font-semibold bg-[#FCE89C] text-[#5C4406]">
                            补填持有收益
                          </span>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-1.5 text-[11px] mb-1.5">
                      <input
                        value={it.fundCode}
                        placeholder="补填代码"
                        onChange={(e) => {
                          const code = e.target.value;
                          const nextMt = inferMarketType(it.fundName, code);
                          setOcrItems((prev) =>
                            prev.map((p) =>
                              p.id === it.id ? { ...p, fundCode: code, marketType: nextMt } : p
                            )
                          );
                        }}
                        className={`px-2 py-1.5 rounded-xl text-[#111111] tabular font-semibold border ${
                          isCodeMissing
                            ? 'bg-[#FCE89C]/75 border-[#D49A18]/60 placeholder:text-[#5C4406]/70'
                            : 'bg-[#F4F4F2] border-transparent'
                        }`}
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
                        <option value="qdii_global">海外/全球QDII</option>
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
                      <label
                        className={`flex items-center gap-1 rounded-xl px-2 py-1 border ${
                          isAmountMissing
                            ? 'bg-[#FCE89C]/75 border-[#D49A18]/60'
                            : 'bg-[#F4F4F2] border-transparent'
                        }`}
                      >
                        <span
                          className={`text-[10px] shrink-0 ${
                            isAmountMissing ? 'text-[#5C4406] font-semibold' : 'text-[#8A8A86]'
                          }`}
                        >
                          金额
                        </span>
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
                      <label
                        className={`flex items-center gap-1 rounded-xl px-2 py-1 border ${
                          it.profitMissing
                            ? 'bg-[#FCE89C]/75 border-[#D49A18]/60'
                            : 'bg-[#F4F4F2] border-transparent'
                        }`}
                      >
                        <span
                          className={`text-[10px] shrink-0 font-semibold ${
                            it.profitMissing ? 'text-[#5C4406]' : 'text-[#8A8A86]'
                          }`}
                        >
                          {it.profitMissing ? '补填收益' : '持有收益'}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          value={it.holdingProfit}
                          onChange={(e) =>
                            setOcrItems((prev) =>
                              prev.map((p) =>
                                p.id === it.id
                                  ? {
                                      ...p,
                                      holdingProfit: parseFloat(e.target.value) || 0,
                                      profitMissing: false,
                                    }
                                  : p
                              )
                            )
                          }
                          className="w-full bg-transparent text-[#111111] font-bold tabular text-right focus:outline-none"
                        />
                      </label>
                    </div>

                    {it.profitMissing && (
                      <div className="mt-1.5 text-[10px] font-semibold text-[#8C5B00] bg-[#FCE89C]/45 rounded-lg px-2 py-1">
                        截图未展示累计「持有收益」，请手动补填（勿误填日收益
                        {it.dailyProfitHint !== null && it.dailyProfitHint !== undefined
                          ? `：参考日收益 ${it.dailyProfitHint >= 0 ? '+' : ''}${it.dailyProfitHint.toFixed(2)}`
                          : ''}
                        ）
                      </div>
                    )}
                    {!it.profitMissing &&
                      ((it.dailyProfitHint !== null && it.dailyProfitHint !== undefined) ||
                        (it.totalProfitHint !== null && it.totalProfitHint !== undefined)) && (
                        <div className="mt-1 text-[9.5px] text-[#8A8A86] tabular flex flex-wrap gap-x-2">
                          {it.dailyProfitHint !== null && it.dailyProfitHint !== undefined && (
                            <span>
                              日收益：{it.dailyProfitHint >= 0 ? '+' : ''}
                              {it.dailyProfitHint.toFixed(2)}
                            </span>
                          )}
                          {it.totalProfitHint !== null && it.totalProfitHint !== undefined && (
                            <span>
                              累计收益：{it.totalProfitHint >= 0 ? '+' : ''}
                              {it.totalProfitHint.toFixed(2)}
                            </span>
                          )}
                        </div>
                      )}
                  </div>
                );
              })}

              {lastCoordText && (
                <div className="rounded-[18px] bg-[#F4F4F2] border border-black/[0.06] overflow-hidden">
                  <div className="px-3 py-2 flex items-center justify-between text-[10.5px] font-bold text-[#555550]">
                    <button
                      type="button"
                      onClick={() => setShowDebugTexts((v) => !v)}
                      className="text-left flex-1"
                    >
                      {showDebugTexts ? '▾ 收起原始 ML Kit 切片调试日志' : '▸ 查看/复制原始 ML Kit 切片调试日志'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyTextSafe('切片调试日志', lastCoordText)}
                      className="shrink-0 px-2 py-0.5 rounded-full bg-white text-[#111111] border border-black/10 text-[9.5px] font-bold flex items-center gap-1"
                    >
                      <Copy className="w-2.5 h-2.5" />
                      复制
                    </button>
                  </div>
                  {showDebugTexts && (
                    <pre className="px-3 pb-3 text-[9px] text-[#555550] max-h-44 overflow-auto whitespace-pre-wrap font-mono leading-relaxed">
                      {lastCoordText}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </BottomDrawer>
  );
};
