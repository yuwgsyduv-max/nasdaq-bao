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
import { MarketCalibrateModal } from './MarketCalibrateModal';
import { FundDetailDrawer } from '../holdings/FundDetailDrawer';
import type { MarketTabFilter, WatchlistFund } from '../../types';
import type { QuickActionMode } from '../holdings/QuickActionSheet';

interface MarketTabProps {
  onOpenQuickAction: (opts: { mode: QuickActionMode; fundCode?: string }) => void;
}

export const MarketTab: React.FC<MarketTabProps> = ({ onOpenQuickAction }) => {
  const market = useFundStore((s) => s.market);
  const watchlist = useFundStore((s) => s.watchlist);
  const holdings = useFundStore((s) => s.holdings);
  const isRefreshing = useFundStore((s) => s.isRefreshing);

  const refreshValuation = useFundStore((s) => s.refreshValuation);
  const addToWatchlist = useFundStore((s) => s.addToWatchlist);
  const removeFromWatchlist = useFundStore((s) => s.removeFromWatchlist);

  const [activeMarket, setActiveMarket] = useState<MarketTabFilter>('all');
  const [calibrateOpen, setCalibrateOpen] = useState(false);

  // Universal Eastmoney fund search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FundSearchResult[]>([]);
  const [searchSource, setSearchSource] = useState<'eastmoney' | 'preset'>('preset');
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Fund detail sheet (supports both held and unheld watchlist funds!)
  const [inspectFund, setInspectFund] = useState<WatchlistFund | null>(null);

  useEffect(() => {
    if (!searchOpen && !searchQuery.trim()) return;
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const res = await searchFundsEastmoney(searchQuery);
      if (!cancelled) {
        setSearchResults(res.results);
        setSearchSource(res.source);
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
      return all.filter((i) => ['ndx', 'spx', 'csi300', 'chinext', 'hstech', 'gold', 'bond', 'usdcnh'].includes(i.id));
    }
    return all.filter((i) => matchesMarketTabFilter(i.marketType, activeMarket));
  }, [market.indices, activeMarket]);

  // Featured index for the ArcGauge drawdown thermometer
  const featuredIndex = useMemo(() => {
    const all = market.indices || [];
    if (activeMarket === 'a_share') return all.find((i) => i.id === 'csi300') || all[0];
    if (activeMarket === 'hk') return all.find((i) => i.id === 'hstech') || all[0];
    if (activeMarket === 'gold_bond') return all.find((i) => i.id === 'gold') || all[0];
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

  return (
    <div className="pb-28 space-y-4">
      <header className="px-4 pt-safe pt-6 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold text-[#8A8A86] mb-0.5 tabular">
              更新于 {market.lastUpdated} · 多市场实时看板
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
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </motion.button>
          </div>
        </div>

        {/* Switchable Market Tab Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {MARKET_TAB_FILTERS.map((tab) => {
            const active = activeMarket === tab.id;
            return (
              <motion.button
                key={tab.id}
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => setActiveMarket(tab.id)}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
                  active ? 'bg-[#111111] text-white' : 'bg-[#ECECE9] text-[#8A8A86]'
                }`}
              >
                {tab.label}
              </motion.button>
            );
          })}
        </div>
      </header>

      <div className="px-4 space-y-3.5">
        {/* Universal Fund Search (Eastmoney API + local fallback) */}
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
              placeholder="搜索任意基金代码或名称（对接东方财富接口）"
              className="w-full pl-10 pr-9 py-2.5 rounded-full bg-white border border-black/[0.05] text-xs text-[#111111] placeholder:text-[#8A8A86] shadow-[0_2px_10px_rgba(17,17,17,0.03)] focus:outline-none focus:ring-2 focus:ring-[#111111]/10"
            />
            {(searchQuery || searchOpen) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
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
                    : searchSource === 'eastmoney'
                      ? '东方财富实时搜索结果'
                      : '本地全市场基金库（离线/CORS回退）'}
                </span>
                <span className="tabular">{searchResults.length} 条</span>
              </div>
              {searchResults.length === 0 && !searching ? (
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
                          {res.code} · 净值 {formatNav(res.unitNav)} ({formatShortNavDate(res.navDate)})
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

        {/* Core Indices Grid */}
        <section className="grid grid-cols-2 gap-2">
          {visibleIndices.map((idx) => (
            <motion.button
              key={idx.id}
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setCalibrateOpen(true)}
              className="soft-card rounded-[20px] px-3.5 py-3 text-left flex flex-col justify-between"
            >
              <div className="flex items-center justify-between w-full gap-1">
                <span className="text-xs font-bold text-[#111111] truncate">{idx.name}</span>
                <span className="text-[9.5px] text-[#8A8A86] tabular shrink-0">{idx.symbol}</span>
              </div>
              <div className="flex items-baseline justify-between mt-2 tabular">
                <span className="text-[15px] font-extrabold text-[#111111]">
                  {idx.price.toLocaleString('en-US', {
                    minimumFractionDigits: idx.id === 'usdcnh' ? 4 : idx.id === 'bond' ? 3 : 2,
                    maximumFractionDigits: idx.id === 'usdcnh' ? 4 : idx.id === 'bond' ? 3 : 2,
                  })}
                </span>
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none"
                  style={getTrendBadgeStyle(idx.changePct)}
                >
                  {formatPercent(idx.changePct)}
                </span>
              </div>
            </motion.button>
          ))}
        </section>

        {/* Drawdown Thermometer Arc Card for Featured Market Index */}
        {featuredIndex && (
          <motion.section
            key={featuredIndex.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING_TACTILE}
            className="soft-card rounded-[28px] p-4 flex flex-col items-center"
          >
            <div className="w-full flex items-center justify-between mb-1">
              <div>
                <div className="text-xs font-bold text-[#111111]">
                  {featuredIndex.name} 回撤温度计
                </div>
                <div className="text-[10px] text-[#8A8A86] tabular">
                  前高 {featuredIndex.allTimeHigh.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                </div>
              </div>
              <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${rhythmTip.bg} ${rhythmTip.ink}`}>
                {rhythmTip.label}
              </span>
            </div>

            <ArcGauge
              progress={Math.min(1, drawdownAbs / 25)}
              size={188}
              strokeWidth={15}
              gradientId={`dd-${featuredIndex.id}`}
              gradientColors={['#111111', '#EF5B5B']}
              centerLabel="距前高回撤"
              centerValue={drawdownAbs === 0 ? '0.0%' : `-${drawdownAbs.toFixed(1)}%`}
              subLabel={`${featuredIndex.symbol} · ${featuredIndex.price.toFixed(1)}`}
            />
          </motion.section>
        )}

        {/* Watchlist Funds Table (Unit NAV / NAV Date / Daily Change %) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[15px] tracking-tight">
              <span className="text-[#8A8A86] font-medium">我的自选 </span>
              <span className="text-[#111111] font-bold tabular">({visibleWatchlist.length})</span>
            </h2>
            <span className="text-[10.5px] text-[#8A8A86]">点击查看净值图与买点</span>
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
                      <div className="flex items-center gap-1.5 mt-1 text-[10px] text-[#8A8A86] tabular">
                        <span>{fund.code}</span>
                        <span>·</span>
                        <span>净值日期 {formatShortNavDate(fund.navDate)}</span>
                        <span>·</span>
                        <span>{meta.confirmLagDays === 0 ? 'T日' : 'T+1'}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right tabular">
                        <div className="text-[13px] font-extrabold text-[#111111]">
                          {formatNav(fund.unitNav)}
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
      </div>

      {/* Fund Detail Drawer supporting both held & unheld watchlist funds */}
      <FundDetailDrawer
        holding={activeHoldingForDrawer}
        watchlistFund={inspectFund}
        onClose={() => setInspectFund(null)}
        onQuickBuy={(h) => onOpenQuickAction({ mode: 'buy', fundCode: h.fundCode })}
        onQuickSell={(h) => onOpenQuickAction({ mode: 'sell', fundCode: h.fundCode })}
      />

      <MarketCalibrateModal open={calibrateOpen} onClose={() => setCalibrateOpen(false)} />
    </div>
  );
};
