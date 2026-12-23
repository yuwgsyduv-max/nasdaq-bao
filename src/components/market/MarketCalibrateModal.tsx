import React, { useEffect, useState } from 'react';
import { BottomDrawer } from '../common/Modal';
import { SwipeConfirmSlider } from '../common/TactileUI';
import { useFundStore } from '../../store/useFundStore';
import { formatDateISO } from '../../utils/finance';
import { formatPercent, getTrendStyle } from '../../utils/format';
import { MARKET_META } from '../../utils/marketRules';
import type { CoreIndexQuote } from '../../types';

interface MarketCalibrateModalProps {
  open: boolean;
  onClose: () => void;
}

export const MarketCalibrateModal: React.FC<MarketCalibrateModalProps> = ({ open, onClose }) => {
  const market = useFundStore((s) => s.market);
  const holdings = useFundStore((s) => s.holdings);
  const updateIndexManual = useFundStore((s) => s.updateIndexManual);
  const settleOfficialNav = useFundStore((s) => s.settleOfficialNav);
  const settleAllOfficialByMarket = useFundStore((s) => s.settleAllOfficialByMarket);

  const [mode, setMode] = useState<'intraday' | 'official'>('intraday');
  const [selectedIndexId, setSelectedIndexId] = useState<CoreIndexQuote['id']>('ndx');
  const [indexPctInput, setIndexPctInput] = useState('1.24');

  const [selectedHoldingId, setSelectedHoldingId] = useState('');
  const [officialNav, setOfficialNav] = useState('');
  const [settleDate, setSettleDate] = useState(formatDateISO(new Date()));

  useEffect(() => {
    if (!open) return;
    const targetIdx = (market.indices || []).find((i) => i.id === selectedIndexId);
    if (targetIdx) {
      setIndexPctInput((targetIdx.changePct * 100).toFixed(2));
    }
    if (holdings.length > 0 && !selectedHoldingId) {
      setSelectedHoldingId(holdings[0].id);
      setOfficialNav(holdings[0].latestNav.toFixed(4));
    }
  }, [open, market.indices, selectedIndexId, holdings, selectedHoldingId]);

  const activeIdx = (market.indices || []).find((i) => i.id === selectedIndexId);
  const parsedPct = parseFloat(indexPctInput);
  const previewDecimal = Number.isFinite(parsedPct) ? parsedPct / 100 : 0;

  return (
    <BottomDrawer
      open={open}
      onClose={onClose}
      title="全市场校准 / 净值结算"
      subtitle="校准指数涨跌后自动切换首页为「盘中参考估算」重算（不覆盖官方 DWJZ）"
      footer={
        mode === 'intraday' ? (
          <SwipeConfirmSlider
            label={`右滑校准 ${activeIdx?.name || '指数'} · ${formatPercent(previewDecimal)}`}
            doneLabel="已切换估算并重算"
            onConfirm={() => {
              if (Number.isFinite(parsedPct)) {
                updateIndexManual(selectedIndexId, parsedPct / 100);
              }
              onClose();
            }}
          />
        ) : undefined
      }
    >
      <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#ECECE9] mb-4">
        <button
          type="button"
          onClick={() => setMode('intraday')}
          className={`py-2 rounded-full text-xs font-semibold transition-colors ${
            mode === 'intraday' ? 'bg-[#111111] text-white' : 'text-[#8A8A86]'
          }`}
        >
          指数行情校准
        </button>
        <button
          type="button"
          onClick={() => setMode('official')}
          className={`py-2 rounded-full text-xs font-semibold transition-colors ${
            mode === 'official' ? 'bg-[#111111] text-white' : 'text-[#8A8A86]'
          }`}
        >
          录入官方净值
        </button>
      </div>

      {mode === 'intraday' ? (
        <div className="space-y-3">
          {(market.indices || []).length === 0 ? (
            <div className="rounded-[20px] bg-[#F4F4F2] px-4 py-6 text-center text-xs text-[#8A8A86]">
              暂无实时指数数据，请先在行情页点击刷新拉取
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {(market.indices || []).map((idx) => {
                  const selected = idx.id === selectedIndexId;
                  const trendColor = selected
                    ? idx.changePct < 0
                      ? '#4ADE80'
                      : idx.changePct > 0
                        ? '#FCA5A5'
                        : '#D4D4CE'
                    : getTrendStyle(idx.changePct).color;
                  return (
                    <button
                      key={idx.id}
                      type="button"
                      onClick={() => {
                        setSelectedIndexId(idx.id);
                        setIndexPctInput((idx.changePct * 100).toFixed(2));
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                        selected ? 'bg-[#111111] text-white' : 'bg-[#F4F4F2] text-[#111111]'
                      }`}
                    >
                      {idx.name}
                      <span
                        className="ml-1 tabular text-[10px]"
                        style={{ color: trendColor }}
                      >
                        {formatPercent(idx.changePct)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <label className="rounded-[20px] bg-[#F4F4F2] px-4 py-3 block">
                <span className="text-[11px] text-[#8A8A86] block mb-1">
                  {activeIdx?.name} ({activeIdx?.symbol}) 今日涨跌幅 (%)
                </span>
                <input
                  type="number"
                  step="0.01"
                  value={indexPctInput}
                  onChange={(e) => setIndexPctInput(e.target.value)}
                  className="w-full bg-transparent text-[26px] font-extrabold text-[#111111] tabular focus:outline-none"
                />
              </label>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <label className="rounded-[20px] bg-[#F4F4F2] px-4 py-2.5 block">
            <span className="text-[11px] text-[#8A8A86] block mb-1">选择持仓基金</span>
            <select
              value={selectedHoldingId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedHoldingId(id);
                const h = holdings.find((item) => item.id === id);
                if (h) setOfficialNav(h.latestNav.toFixed(4));
              }}
              className="w-full bg-transparent text-sm font-semibold text-[#111111] focus:outline-none"
            >
              {holdings.map((h) => (
                <option key={h.id} value={h.id}>
                  [{MARKET_META[h.marketType].shortLabel}] {h.fundName} ({h.fundCode})
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="rounded-[20px] bg-[#F4F4F2] px-4 py-2.5 block">
              <span className="text-[11px] text-[#8A8A86] block mb-1">官方更新净值</span>
              <input
                type="number"
                step="0.0001"
                value={officialNav}
                onChange={(e) => setOfficialNav(e.target.value)}
                className="w-full bg-transparent text-base font-bold text-[#111111] tabular focus:outline-none"
              />
            </label>
            <label className="rounded-[20px] bg-[#F4F4F2] px-4 py-2.5 block">
              <span className="text-[11px] text-[#8A8A86] block mb-1">净值日期</span>
              <input
                type="date"
                value={settleDate}
                onChange={(e) => setSettleDate(e.target.value)}
                className="w-full bg-transparent text-xs font-bold text-[#111111] tabular focus:outline-none"
              />
            </label>
          </div>

          <button
            type="button"
            disabled={holdings.length === 0}
            onClick={() => {
              if (!selectedHoldingId) return;
              settleOfficialNav({
                holdingId: selectedHoldingId,
                todayNav: parseFloat(officialNav),
                date: settleDate,
              });
              onClose();
            }}
            className="w-full py-3.5 rounded-full bg-[#111111] text-white text-sm font-bold disabled:opacity-45"
          >
            确认更新官方净值
          </button>

          <button
            type="button"
            disabled={holdings.length === 0}
            onClick={() => {
              settleAllOfficialByMarket(settleDate);
              onClose();
            }}
            className="w-full py-3 rounded-full bg-[#ECECE9] text-[#111111] text-xs font-semibold disabled:opacity-45"
          >
            按当前估值一键结算全部持仓并写入日历
          </button>
        </div>
      )}
    </BottomDrawer>
  );
};
