import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  RefreshCw,
  SlidersHorizontal,
  Search,
  Plus,
  Check,
  Trash2,
  X,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Bug,
} from 'lucide-react';
import { useFundStore } from '../../store/useFundStore';
import {
  searchFundsEastmoney,
  type FundSearchResult,
} from '../../services/marketApi';
import { formatNav, formatPercent, getTrendBadgeStyle } from '../../utils/format';
import {
  formatShortNavDate,
  MARKET_META,
  MARKET_TAB_FILTERS,
  matchesMarketTabFilter,
} from '../../utils/marketRules';
import { ArcGauge, SPRING_TACTILE } from '../common/TactileUI';
import { SlidingSegmentedControl } from '../common/SlidingSegmentedControl';
import { MarketCalibrateModal } from './MarketCalibrateModal';
import { IndexDetailDrawer } from './IndexDetailDrawer';
import { FundDetailDrawer } from '../holdings/FundDetailDrawer';
import type { CoreIndexQuote, MarketTabFilter, WatchlistFund } from '../../types';
import type { QuickActionMode } from '../holdings/QuickActionSheet';

interface MarketTabProps {
  onOpenQuickAction: (opts: { mode: QuickActionMode; fundCode?: string }) => void;
}

const SOURCE_LABEL: Record<CoreIndexQuote['source'], string> = {
  eastmoney: '东财',
  tencent: '腾讯',
  sina: '新浪',
  unavailable: '离线',
};

function formatIndexPrice(idx: CoreIndexQuote): string {
  const dec = idx.id === 'usdcnh' ? 4 : idx.id === 'bond' ? 3 : 2;
  return idx.price.toLocaleString('en-US', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

function formatPrevClose(idx: CoreIndexQuote): string {
  if (!Number.isFinite(idx.prevClose) || idx.prevClose <= 0) return '--';
  const dec = idx.id === 'usdcnh' ? 4 : idx.id === 'bond' ? 3 : 2;
  return idx.prevClose.toLocaleString('en-US', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

export const MarketTab: React.FC<MarketTabProps> = ({ onOpenQuickAction }) => {
  const market = useFundStore((s) => s.market);
  const watchlist = useFundStore((s) => s.watchlist);
  const holdings = useFundStore((s) => s.holdings);
  const isRefreshing = useFundStore((s) => s.isRefreshing);
  const isNavRefreshing = useFundStore((s) => s.isNavRefreshing);
  const marketError = useFundStore((s) => s.marketError);
  const navError = useFundStore((s) => s.navError);
  const failedNavCodes = useFundStore((s) => s.failedNavCodes);
  const debugLogs = useFundStore((s) => s.debugLogs);

  const refreshValuation = useFundStore((s) => s.refreshValuation);
  const refreshOfficialNavs = useFundStore((s) => s.refreshOfficialNavs);
  const refreshWatchlistItem = useFundStore((s) => s.refreshWatchlistItem);
  const addToWatchlist = useFundStore((s) => s.addToWatchlist);
  const removeFromWatchlist = useFundStore((s) => s.removeFromWatchlist);

  const [activeMarket, setActiveMarket] = useState<MarketTabFilter>('all');
  const [calibrateOpen, setCalibrateOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);

  // Universal Eastmoney fund search (no silent mock fallback on failure)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FundSearchResult[]>([]);
  const [searchSource, setSearchSource] = useState<'eastmoney' | 'preset'>('preset');
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Dedicated index/FX/gold detail drawer (strictly separate from calibration modal)
  const [selectedQuote, setSelectedQuote] = useState<CoreIndexQuote | null>(null);

  // Fund detail sheet (supports both held and unheld watchlist funds!)
  const [inspectFund, setInspectFund] = useState<WatchlistFund | null>(null);

  const runSearch = async (query: string) => {
    setSearching(true);
    setSearchError(null);
    const res = await searchFundsEastmoney(query);
    setSearchResults(res.results);
    setSearchSource(res.source);
    setSearchError(res.error || null);
    setSearching(false);
  };

  useEffect(() => {
    if (!searchOpen && !searchQuery.trim()) return;
    let cancelled = false;
    setSearching(true);
    setSearchError(null);
    const timer = window.setTimeout(async () => {
      const res = await searchFundsEastmoney(searchQuery);
      if (!cancelled) {
        setSearchResults(res.results);
        setSearchSource(res.source);
        setSearchError(res.error || null);
        setSearching(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, searchOpen]);

  // Core index cards filtered by selected market tab
  const visibleIndices = useMemo(() => {
    const all = market.indices || [];
    if (activeMarket === 'all') {
      return all;
    }
    return all.filter((i) => matchesMarketTabFilter(i.marketType, activeMarket));
  }, [market.indices, activeMarket]);

  // Featured index for the ArcGauge drawdown thermometer
  const featuredIndex = useMemo(() => {
    const all = (market.indices || []).filter((i) => i.source !== 'unavailable' && i.price > 0 && !i.error && !i.mappingMismatch);
    if (all.length === 0) return undefined;
    if (activeMarket === 'a_share') return all.find((i) => i.id === 'csi300') || all.find((i) => i.id === 'sse') || all[0];
    if (activeMarket === 'hk') return all.find((i) => i.id === 'hstech') || all.find((i) => i.id === 'hsi') || all[0];
    if (activeMarket === 'gold_bond') return all.find((i) => i.id === 'au9999') || all.find((i) => i.id === 'xau') || all[0];
    return all.find((i) => i.id === 'ndx') || all[0];
  }, [market.indices, activeMarket]);

  const drawdownAbs = useMemo(() => {
    if (!featuredIndex || featuredIndex.allTimeHigh <= 0) return 0;
    const dd = Math.min(0, (featuredIndex.price - featuredIndex.allTimeHigh) / featuredIndex.allTimeHigh);
    return Math.abs(dd * 100);
  }, [featuredIndex]);

  const rhythmTip =
    drawdownAbs >= 15
      ? { label: '黄金击球区 · 可加大定投', bg: 'bg-[#C7E96E]', ink: 'text-[#1D3B0A]' }
      : drawdownAbs >= 8
        ? { label: '回调补仓区 · 分批加仓', bg: 'bg-[#FCE89C]', ink: 'text-[#5C4406]' }
        : { label: '常态震荡区 · 坚持定投', bg: 'bg-[#ECECE9]', ink: 'text-[#111111]' };

  const visibleWatchlist = useMemo(
    () => watchlist.filter((w) => matchesMarketTabFilter(w.marketType, activeMarket)),
    [watchlist, activeMarket]
  );

  const watchlistCodes = useMemo(() => new Set(watchlist.map((w) => w.code)), [watchlist]);
  const heldByCode = useMemo(() => {
    const map = new Map<string, (typeof holdings)[number]>();
    holdings.forEach((h) => {
      if (!map.has(h.fundCode) || h.shares > 0) map.set(h.fundCode, h);
    });
    return map;
  }, [holdings]);

  const activeHoldingForDrawer = inspectFund ? heldByCode.get(inspectFund.code) || null : null;

  const dataSourceBadge = useMemo(() => {
    if (isRefreshing) return '正在刷新行情...';
    if (market.dataSource === 'manual') return '已手动校准';
    const indices = market.indices || [];
    const totalCount = indices.length || 11;
    const liveQuotes = indices.filter(
      (i) => i.source !== 'unavailable' && !i.error && !i.mappingMismatch && i.price > 0
    );
    const okCount = liveQuotes.length;
    const failCount = totalCount - okCount;
    if (okCount === 0) return '行情拉取失败';

    const sourceNames: string[] = [];
    if (liveQuotes.some((q) => q.source === 'tencent')) sourceNames.push('腾讯');
    if (liveQuotes.some((q) => q.source === 'sina')) sourceNames.push('新浪');
    if (liveQuotes.some((q) => q.source === 'eastmoney')) sourceNames.push('东财');
    const sourceLabel = sourceNames.join('+') || '实时源';

    if (failCount === 0) {
      return `${sourceLabel} · ${okCount}/${totalCount} 正常`;
    }
    return `${sourceLabel}正常 · ${failCount}项异常`;
  }, [isRefreshing, market.dataSource, market.indices]);

  return (
    <div className="pb-[calc(9.5rem+env(safe-area-inset-bottom,0px))] space-y-4">
      <header className="px-4 pt-safe space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold text-[#8A8A86] mb-0.5 tabular">
              {market.lastUpdated} · {dataSourceBadge}
            </div>
            <h1 className="text-[24px] leading-tight tracking-tight">
              <span className="text-[#8A8A86] font-medium">全市场 </span>
              <span className="text-[#111111] font-extrabold">行情与自选</span>
            </h1>
          </div>
          <div className="flex items-center gap-1.5 pt-1">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => setCalibrateOpen(true)}
              className="px-3 py-2 rounded-full bg-[#111111] text-white text-xs font-bold flex items-center gap-1"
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
              <RefreshCw className={`w-4 h-4 ${isRefreshing || isNavRefreshing ? 'animate-spin' : ''}`} />
            </motion.button>
          </div>
        </div>

        {/* Switchable Market Tab Bar */}
        <SlidingSegmentedControl
          value={activeMarket}
          onChange={(v) => setActiveMarket(v as MarketTabFilter)}
          variant="dark"
          size="sm"
          scrollable
          ariaLabel="行情市场分类"
          options={MARKET_TAB_FILTERS.map((tab) => ({ value: tab.id, label: tab.label }))}
        />
      </header>

      <div className="px-4 space-y-3.5">
        {/* Explicit Error Banner for index snapshot failures */}
        {marketError && (
          <div className="rounded-[20px] bg-[#FCE8E8] border border-[#EF5B5B]/25 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[#9E2A2B] shrink-0 mt-0.5" />
              <div className="text-[11px] font-semibold text-[#9E2A2B] leading-snug">
                <div>{marketError}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void refreshValuation()}
              className="shrink-0 px-3 py-1.5 rounded-full bg-[#9E2A2B] text-white text-[10.5px] font-bold"
            >
              重试
            </button>
          </div>
        )}

        {/* Calm inline notice for delayed fund NAVs (incremental retry only!) */}
        {navError && (
          <div className="rounded-[18px] bg-[#FCE89C]/55 border border-[#D49A18]/25 px-3.5 py-2 flex items-center justify-between gap-2.5">
            <div className="text-[11px] font-medium text-[#5C4406] leading-snug">
              <div>{navError}</div>
            </div>
            <button
              type="button"
              disabled={isNavRefreshing}
              onClick={() =>
                void refreshOfficialNavs({
                  onlyCodes: failedNavCodes.length > 0 ? failedNavCodes : undefined,
                  force: true,
                })
              }
              className="shrink-0 px-3 py-1 rounded-full bg-[#111111] text-[#C7E96E] text-[10.5px] font-bold disabled:opacity-50"
            >
              {isNavRefreshing ? '补拉中…' : '单独补拉'}
            </button>
          </div>
        )}

        {/* Universal Fund Search (Eastmoney API, explicit error on failure) */}
        <section className="relative z-20">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[#8A8A86] absolute left-4 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder="搜索任意基金代码或名称（东方财富实时接口）"
              className="w-full pl-10 pr-9 py-2.5 rounded-full bg-white border border-black/[0.05] text-xs text-[#111111] placeholder:text-[#8A8A86] shadow-[0_2px_10px_rgba(17,17,17,0.03)] focus:outline-none focus:ring-2 focus:ring-[#111111]/10"
            />
            {(searchQuery || searchOpen) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSearchError(null);
                  setSearchOpen(false);
                }}
                className="w-6 h-6 rounded-full bg-[#ECECE9] text-[#8A8A86] flex items-center justify-center absolute right-2.5"
                aria-label="清空搜索"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {searchOpen && (
            <div className="mt-2 soft-card rounded-[24px] p-2.5 max-h-[290px] overflow-y-auto space-y-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.09)]">
              <div className="flex items-center justify-between px-2 py-0.5 text-[10px] text-[#8A8A86]">
                <span>
                  {searching
                    ? '正在搜索东方财富基金库...'
                    : searchError
                      ? '搜索接口异常'
                      : searchSource === 'eastmoney'
                        ? '东方财富实时搜索结果'
                        : '常用多资产基金预设'}
                </span>
                <span className="tabular">{searchResults.length} 条</span>
              </div>

              {searchError ? (
                <div className="rounded-[16px] bg-[#FCE8E8] px-3 py-3 text-center space-y-2">
                  <div className="text-[11px] font-semibold text-[#9E2A2B]">{searchError}</div>
                  <button
                    type="button"
                    onClick={() => void runSearch(searchQuery)}
                    className="px-3 py-1 rounded-full bg-[#9E2A2B] text-white text-[10.5px] font-bold"
                  >
                    重试搜索
                  </button>
                </div>
              ) : searchResults.length === 0 && !searching ? (
                <div className="py-5 text-center text-xs text-[#8A8A86]">未找到匹配基金</div>
              ) : (
                searchResults.map((res) => {
                  const added = watchlistCodes.has(res.code);
                  const meta = MARKET_META[res.marketType];
                  return (
                    <div
                      key={res.code}
                      className="rounded-[18px] bg-[#F4F4F2] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-[#111111] truncate">{res.name}</span>
                          <span
                            className="shrink-0 text-[9px] px-1.5 py-[1px] rounded-full font-bold"
                            style={{ backgroundColor: meta.softBg, color: meta.inkColor }}
                          >
                            {meta.shortLabel}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#8A8A86] tabular mt-0.5">
                          {res.code}
                          {res.unitNav > 0
                            ? ` · 单位净值 ${formatNav(res.unitNav)} (${formatShortNavDate(res.navDate)})`
                            : ' · 添加后自动拉取官方DWJZ'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={added}
                        onClick={() => addToWatchlist(res)}
                        className={`shrink-0 px-2.5 py-1 rounded-full text-[10.5px] font-bold flex items-center gap-0.5 transition ${
                          added
                            ? 'bg-[#EAF6C9] text-[#1D3B0A]'
                            : 'bg-[#111111] text-[#C7E96E]'
                        }`}
                      >
                        {added ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        {added ? '已自选' : '加自选'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>

        {/* Core Indices Grid (strictly real verified quotes with prevClose, source, statusLabel) */}
        {visibleIndices.length === 0 ? (
          isRefreshing ? (
            <section className="grid grid-cols-2 gap-2">
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="soft-card rounded-[20px] px-3.5 py-4 animate-pulse space-y-2.5">
                  <div className="h-3 w-16 rounded bg-[#ECECE9]" />
                  <div className="h-5 w-24 rounded bg-[#ECECE9]" />
                  <div className="h-2.5 w-20 rounded bg-[#F4F4F2]" />
                </div>
              ))}
            </section>
          ) : (
            <section className="soft-card rounded-[24px] py-8 px-4 text-center space-y-2.5">
              <AlertTriangle className="w-6 h-6 text-[#9E2A2B] mx-auto" />
              <div className="text-xs font-bold text-[#111111]">行情拉取失败，暂无实时数据</div>
              <div className="text-[10.5px] text-[#8A8A86]">已禁用离线假数据兜底，请确认网络后重试</div>
              <button
                type="button"
                onClick={() => void refreshValuation()}
                className="px-4 py-1.5 rounded-full bg-[#111111] text-[#C7E96E] text-xs font-bold"
              >
                重新拉取行情
              </button>
            </section>
          )
        ) : (
          <section className="space-y-2">
            {activeMarket === 'gold_bond' && (
              <div className="px-1 text-[10px] text-[#8A8A86] leading-relaxed">
                黄金已明确区分：<strong className="text-[#111111]">上海金 Au99.99（国内 · 元/克）</strong> 与{' '}
                <strong className="text-[#111111]">伦敦金 XAU（国际 · USD/oz）</strong>。债基按官方{' '}
                <code className="font-mono">DWJZ</code> 单位净值更新。
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {visibleIndices.map((idx) => {
                const isFailed = idx.source === 'unavailable' || Boolean(idx.error) || Boolean(idx.mappingMismatch);
                const hasCachedQuote = idx.source !== 'unavailable' && idx.price > 0 && !idx.mappingMismatch;
                const isLiveOk = idx.source !== 'unavailable' && !isFailed;

                if (isFailed && !hasCachedQuote) {
                  return (
                    <div
                      key={idx.id}
                      className="soft-card rounded-[20px] px-3.5 py-3 text-left flex flex-col justify-between gap-2 border border-[#EF5B5B]/30 bg-[#FFF8F8]"
                    >
                      <div className="space-y-0.5 w-full">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[12.5px] font-bold text-[#111111] leading-tight whitespace-nowrap">
                            {idx.name}
                          </span>
                          <span className="shrink-0 text-[8.5px] px-1.5 py-[1px] rounded-full bg-[#FCE8E8] text-[#9E2A2B] font-bold">
                            {idx.mappingMismatch ? '映射异常' : '失败'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="text-[9.5px] text-[#8A8A86] tabular">
                            {idx.secid || idx.symbol}
                          </span>
                          {idx.tag && (
                            <span className="shrink-0 text-[8.5px] px-1 py-[0.5px] rounded bg-[#ECECE9] text-[#555550] font-bold leading-tight">
                              {idx.tag}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-[10px] font-semibold text-[#9E2A2B] leading-snug line-clamp-2">
                        {idx.error || '行情拉取失败'}
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-[#EF5B5B]/15">
                        <span className="text-[9px] text-[#8A8A86] tabular">
                          {idx.officialName ? `f58: ${idx.officialName}` : '无有效数据'}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void refreshValuation();
                          }}
                          className="px-2 py-0.5 rounded-full bg-[#9E2A2B] text-white text-[9.5px] font-bold"
                        >
                          重试
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <motion.button
                    key={idx.id}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedQuote(idx);
                    }}
                    className="soft-card rounded-[20px] px-3.5 py-3 text-left flex flex-col justify-between gap-1.5"
                  >
                    <div className="space-y-0.5 w-full">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[12.5px] font-bold text-[#111111] leading-tight whitespace-nowrap">
                          {idx.name}
                        </span>
                        {isLiveOk ? (
                          <span className="shrink-0 text-[8.5px] px-1.5 py-[1px] rounded-full bg-[#EAF6C9] text-[#1D3B0A] font-semibold">
                            {SOURCE_LABEL[idx.source]}
                          </span>
                        ) : isFailed && hasCachedQuote ? (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              void refreshValuation();
                            }}
                            className="shrink-0 text-[8.5px] px-1.5 py-[1px] rounded-full bg-[#FCE89C] text-[#5C4406] font-bold"
                          >
                            缓存·重试
                          </span>
                        ) : (
                          <span className="shrink-0 text-[8.5px] px-1.5 py-[1px] rounded-full bg-[#F4F4F2] text-[#8A8A86] font-semibold">
                            {SOURCE_LABEL[idx.source]}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[9.5px] text-[#8A8A86] tabular">
                          {idx.symbol}
                          {idx.unit ? ` · ${idx.unit}` : ''}
                        </span>
                        {idx.tag && (
                          <span className="shrink-0 text-[8.5px] px-1 py-[0.5px] rounded bg-[#ECECE9] text-[#555550] font-bold leading-tight">
                            {idx.tag}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-baseline justify-between tabular">
                      <span className="text-[15px] font-extrabold text-[#111111]">
                        {formatIndexPrice(idx)}
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none"
                        style={getTrendBadgeStyle(idx.changePct)}
                      >
                        {formatPercent(idx.changePct)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[9.5px] text-[#8A8A86] tabular pt-1 border-t border-black/[0.04]">
                      <span>昨收 {formatPrevClose(idx)}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          idx.isTrading ? 'text-[#1D3B0A]' : 'text-[#8A8A86]'
                        }`}
                      >
                        {idx.isTrading && <span className="w-1.5 h-1.5 rounded-full bg-[#2E9E5B]" />}
                        {idx.statusLabel}
                      </span>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </section>
        )}

        {/* Drawdown Thermometer Arc Card for Featured Market Index (REAL K-line high ONLY) */}
        {featuredIndex && featuredIndex.allTimeHigh > 0 ? (
          <motion.section
            key={featuredIndex.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING_TACTILE}
            className="soft-card rounded-[28px] p-4 flex flex-col items-center"
          >
            <div className="w-full flex items-center justify-between gap-2 mb-1">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#111111]">
                  {featuredIndex.name} 回撤温度计
                </div>
                <div className="text-[10px] text-[#8A8A86] tabular leading-snug">
                  {featuredIndex.highSource || '历史K线'}高点{' '}
                  {featuredIndex.allTimeHigh.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  {featuredIndex.highDate ? ` (${featuredIndex.highDate})` : ''}
                </div>
              </div>
              <span className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold ${rhythmTip.bg} ${rhythmTip.ink}`}>
                {rhythmTip.label}
              </span>
            </div>

            <ArcGauge
              progress={Math.min(1, drawdownAbs / 25)}
              size={188}
              strokeWidth={15}
              gradientId={`dd-${featuredIndex.id}`}
              gradientColors={['#111111', '#EF5B5B']}
              centerLabel="距真实前高回撤"
              centerValue={drawdownAbs < 0.05 ? '0.0%' : `-${drawdownAbs.toFixed(1)}%`}
              subLabel={`${featuredIndex.symbol} · ${formatIndexPrice(featuredIndex)}`}
            />
            <div className="mt-1 px-3 py-1 rounded-full bg-[#F4F4F2] text-[10px] text-[#6F6F6B] tabular text-center">
              核对来源：{featuredIndex.secid || featuredIndex.symbol}
              {featuredIndex.officialName ? ` (${featuredIndex.officialName})` : ''} · {featuredIndex.highSource || '东财K线'}
              {featuredIndex.highDate ? ` · ${featuredIndex.highDate}` : ''}
            </div>
          </motion.section>
        ) : featuredIndex ? (
          <section className="soft-card rounded-[24px] px-4 py-3.5 text-center text-[11px] text-[#8A8A86]">
            {featuredIndex.name} 历史 K 线前高数据暂未获取，已禁用静态前高兜底
          </section>
        ) : null}

        {/* Watchlist Funds Table (Official DWJZ / FSRQ ONLY, NEVER LJJZ) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[15px] tracking-tight">
              <span className="text-[#8A8A86] font-medium">我的自选 </span>
              <span className="text-[#111111] font-bold tabular">({visibleWatchlist.length})</span>
            </h2>
            <button
              type="button"
              onClick={() => void refreshOfficialNavs()}
              className="text-[10.5px] font-semibold text-[#555550] flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${isNavRefreshing ? 'animate-spin' : ''}`} />
              同步官方DWJZ
            </button>
          </div>

          {visibleWatchlist.length === 0 ? (
            <div className="soft-card rounded-[24px] py-10 text-center text-xs text-[#8A8A86]">
              该分类暂无自选基金，使用上方搜索框即可添加任意基金
            </div>
          ) : (
            <div className="space-y-2">
              {visibleWatchlist.map((fund) => {
                const meta = MARKET_META[fund.marketType];
                const isHeld = heldByCode.has(fund.code);
                return (
                  <motion.div
                    key={fund.code}
                    whileTap={{ scale: 0.985 }}
                    onClick={() => setInspectFund(fund)}
                    className="soft-card rounded-[22px] px-4 py-3 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-bold text-[#111111] truncate">
                          {fund.shortName}
                        </span>
                        <span
                          className="shrink-0 text-[9px] px-1.5 py-[1px] rounded-full font-bold"
                          style={{ backgroundColor: meta.softBg, color: meta.inkColor }}
                        >
                          {meta.shortLabel}
                        </span>
                        {isHeld && (
                          <span className="shrink-0 text-[9px] px-1.5 py-[1px] rounded-full bg-[#111111] text-[#C7E96E] font-bold">
                            持有
                          </span>
                        )}
                      </div>
                      <div className="flex items-center flex-wrap gap-1.5 mt-1 text-[10px] text-[#8A8A86] tabular">
                        <span>{fund.code}</span>
                        <span>·</span>
                        <span>净值日期 {formatShortNavDate(fund.navDate)}</span>
                        {fund.source === 'lsjz' ? (
                          <span className="px-1.5 py-[0.5px] rounded-full bg-[#EAF6C9] text-[#1D3B0A] text-[9px] font-bold">
                            官方DWJZ
                          </span>
                        ) : (
                          <span>· {meta.confirmLagDays === 0 ? 'T日' : 'T+1'}</span>
                        )}
                      </div>
                      {fund.navError && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void refreshWatchlistItem(fund.code);
                          }}
                          className="mt-1 inline-flex items-center gap-1 text-[9.5px] font-semibold text-[#9E2A2B] bg-[#FCE8E8] px-2 py-0.5 rounded-full"
                        >
                          净值拉取失败 · 点击重试
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right tabular">
                        <div className="text-[13px] font-extrabold text-[#111111]">
                          {fund.unitNav > 0 ? formatNav(fund.unitNav) : '--'}
                        </div>
                        <span
                          className="inline-block mt-0.5 px-1.5 py-[1px] rounded-full text-[10px] font-bold leading-tight"
                          style={getTrendBadgeStyle(fund.dailyChangePct)}
                        >
                          {formatPercent(fund.dailyChangePct)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFromWatchlist(fund.code);
                        }}
                        className="p-1.5 text-[#B0B0AA] hover:text-[#EF5B5B]"
                        aria-label="移出自选"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </section>

        {/* Temporary Collapsible API Debug Log Panel */}
        <section className="soft-card rounded-[22px] overflow-hidden">
          <button
            type="button"
            onClick={() => setDebugOpen((v) => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-[11px] font-bold text-[#555550]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Bug className="w-3.5 h-3.5" />
              接口调试日志（临时 · {debugLogs.length} 条）
            </span>
            {debugOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {debugOpen && (
            <div className="border-t border-black/[0.05] px-3 py-2.5 space-y-2 max-h-[300px] overflow-y-auto bg-[#F9F9F7]">
              {debugLogs.length === 0 ? (
                <div className="text-[10.5px] text-[#8A8A86] text-center py-3">暂无请求日志</div>
              ) : (
                debugLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-[12px] bg-white border border-black/[0.05] p-2.5 text-[10px] space-y-1 tabular"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#111111] truncate">{log.source}</span>
                      <span
                        className={`shrink-0 px-1.5 py-[1px] rounded-full text-[9px] font-bold ${
                          log.ok ? 'bg-[#EAF6C9] text-[#1D3B0A]' : 'bg-[#FCE8E8] text-[#9E2A2B]'
                        }`}
                      >
                        {String(log.status)} · {log.timestamp}
                      </span>
                    </div>
                    <div className="text-[#555550] break-all font-mono text-[9px]">{log.url}</div>
                    <div className="font-semibold text-[#111111]">{log.parsedSummary}</div>
                    <div className="text-[#8A8A86] break-all font-mono text-[9px] line-clamp-2">
                      {log.rawPreview}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>

      {/* Fund Detail Drawer supporting both held & unheld watchlist funds */}
      <FundDetailDrawer
        holding={activeHoldingForDrawer}
        watchlistFund={inspectFund}
        onClose={() => setInspectFund(null)}
        onQuickBuy={(h) => onOpenQuickAction({ mode: 'buy', fundCode: h.fundCode })}
        onQuickSell={(h) => onOpenQuickAction({ mode: 'sell', fundCode: h.fundCode })}
      />

      {/* Dedicated Index / FX / Gold Detail Drawer (rendered via Portal in BottomDrawer) */}
      <IndexDetailDrawer
        quote={selectedQuote}
        onClose={() => setSelectedQuote(null)}
        onOpenCalibrate={() => setCalibrateOpen(true)}
      />

      <MarketCalibrateModal open={calibrateOpen} onClose={() => setCalibrateOpen(false)} />
    </div>
  );
};
