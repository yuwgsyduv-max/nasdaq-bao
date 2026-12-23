import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Search } from 'lucide-react';
import { useFundStore } from '../../store/useFundStore';
import { fetchOfficialFundNav, searchFundsEastmoney, type FundSearchResult } from '../../services/marketApi';
import { MARKET_META } from '../../utils/marketRules';
import type { MarketType } from '../../types';

export interface PickedFundInfo {
  fundCode: string;
  fundName: string;
  marketType: MarketType;
  accountId?: string;
  defaultFeeRate?: number;
  latestNav?: number;
}

interface FundPickerProps {
  selectedCode: string;
  onSelect: (info: PickedFundInfo) => void;
  title?: string;
}

/**
 * Reusable Fund Picker with two sections:
 * 1. Priority: user's actual current holdings (code, official name, account)
 * 2. Custom: 6-digit code / keyword search against live Eastmoney FundSearch + lsjz DWJZ
 */
export const FundPicker: React.FC<FundPickerProps> = ({
  selectedCode,
  onSelect,
  title = '选择定投基金',
}) => {
  const holdings = useFundStore((s) => s.holdings);
  const accounts = useFundStore((s) => s.accounts);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<FundSearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  const runSearch = useCallback(async (raw: string) => {
    const q = raw.trim();
    if (!q) {
      setSearchResults([]);
      setSearchError(null);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await searchFundsEastmoney(q, 5500);
      setSearchResults(res.results.slice(0, 8));
      if (res.results.length === 0) {
        setSearchError(res.error || '未搜到匹配基金，可检查代码或名称');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : '搜索失败');
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }, []);

  // Auto-search on 6-digit code (400ms debounce)
  useEffect(() => {
    const q = query.trim();
    if (!/^\d{6}$/.test(q)) return;
    const t = window.setTimeout(() => {
      void runSearch(q);
    }, 400);
    return () => window.clearTimeout(t);
  }, [query, runSearch]);

  const handleSelectRemote = async (r: FundSearchResult) => {
    let nav = r.unitNav > 0 ? r.unitNav : undefined;
    if (!nav && /^\d{6}$/.test(r.code)) {
      try {
        const official = await fetchOfficialFundNav(r.code);
        if (official.unitNav > 0) nav = official.unitNav;
      } catch {
        // Proceed without blocking selection
      }
    }
    onSelect({
      fundCode: r.code,
      fundName: r.name,
      marketType: r.marketType,
      defaultFeeRate: r.defaultFeeRate ?? MARKET_META[r.marketType]?.defaultFeeRate ?? 0.0012,
      latestNav: nav,
    });
    setQuery('');
    setSearchResults([]);
  };

  return (
    <div className="space-y-2.5">
      <div className="text-[11px] font-bold text-[#111111]">{title}</div>

      {/* Section 1: My Current Holdings (Priority) */}
      {holdings.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold text-[#8A8A86]">我的当前持仓（优先推荐）</div>
          <div className="flex flex-wrap gap-1.5 max-h-[118px] overflow-y-auto pr-0.5">
            {holdings.map((h) => {
              const active = selectedCode === h.fundCode;
              const accName = accounts.find((a) => a.id === h.accountId)?.name || '默认';
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() =>
                    onSelect({
                      fundCode: h.fundCode,
                      fundName: h.fundName,
                      marketType: h.marketType,
                      accountId: h.accountId,
                      defaultFeeRate: h.defaultFeeRate,
                      latestNav: h.latestNav,
                    })
                  }
                  className={`px-3 py-1.5 rounded-[14px] text-left transition-colors border ${
                    active
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-[#F4F4F2] text-[#111111] border-transparent'
                  }`}
                >
                  <div className="text-[11px] font-bold flex items-center gap-1 leading-tight">
                    <span className="truncate max-w-[165px]">{h.fundName}</span>
                    {active && <Check className="w-3 h-3 text-[#C7E96E] shrink-0" />}
                  </div>
                  <div
                    className={`text-[9.5px] tabular mt-0.5 ${
                      active ? 'text-white/60' : 'text-[#8A8A86]'
                    }`}
                  >
                    {h.fundCode} · {accName}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Section 2: Custom Search (6-digit code or keyword via Eastmoney) */}
      <div className="space-y-1.5">
        <div className="text-[10px] font-semibold text-[#8A8A86]">
          搜索全市场基金（6位代码自动查名 / 关键词）
        </div>
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#8A8A86] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void runSearch(query);
                }
              }}
              placeholder="如 017641 或 摩根标普500"
              className="w-full pl-8 pr-3 py-2 rounded-full bg-[#F4F4F2] text-xs font-semibold text-[#111111] placeholder:text-[#B0B0AA] focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={searching}
            onClick={() => void runSearch(query)}
            className="shrink-0 px-3 py-2 rounded-full bg-[#111111] text-[#C7E96E] text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
          >
            {searching ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
            查名称
          </button>
        </div>

        {searchError && (
          <div className="text-[10px] text-[#9E2A2B] px-1">{searchError}</div>
        )}

        {searchResults.length > 0 && (
          <div className="rounded-[16px] bg-[#F4F4F2] p-1.5 space-y-1 max-h-[150px] overflow-y-auto">
            {searchResults.map((r) => (
              <button
                key={r.code}
                type="button"
                onClick={() => void handleSelectRemote(r)}
                className="w-full text-left px-3 py-2 rounded-[12px] bg-white hover:bg-[#EAF6C9] transition-colors flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-[#111111] truncate">{r.name}</div>
                  <div className="text-[9.5px] text-[#8A8A86] tabular">
                    {r.code} · {(MARKET_META[r.marketType] || MARKET_META.a_share).shortLabel}
                  </div>
                </div>
                <span className="shrink-0 text-[10px] font-bold text-[#1D3B0A] bg-[#EAF6C9] px-2 py-0.5 rounded-full">
                  选择
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
