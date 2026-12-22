import React, { useEffect, useState } from 'react';
import { BottomDrawer } from '../common/Modal';
import { SwipeConfirmSlider } from '../common/TactileUI';
import { useFundStore } from '../../store/useFundStore';
import { calculateQdiiEstimatedChange, formatDateISO } from '../../utils/finance';
import { formatPercent, getTrendStyle } from '../../utils/format';

interface MarketCalibrateModalProps {
  open: boolean;
  onClose: () => void;
}

export const MarketCalibrateModal: React.FC<MarketCalibrateModalProps> = ({ open, onClose }) => {
  const market = useFundStore((s) => s.market);
  const holdings = useFundStore((s) => s.holdings);
  const updateMarketManual = useFundStore((s) => s.updateMarketManual);
  const settleOfficialNav = useFundStore((s) => s.settleOfficialNav);
  const settleAllOfficialByMarket = useFundStore((s) => s.settleAllOfficialByMarket);

  const [mode, setMode] = useState<'intraday' | 'official'>('intraday');
  const [ndxPct, setNdxPct] = useState('');
  const [futPct, setFutPct] = useState('');
  const [fxPct, setFxPct] = useState('');
  const [selectedHoldingId, setSelectedHoldingId] = useState('');
  const [officialNav, setOfficialNav] = useState('');
  const [settleDate, setSettleDate] = useState(formatDateISO(new Date()));

  useEffect(() => {
    if (!open) return;
    setNdxPct((market.ndxChangePct * 100).toFixed(2));
    setFutPct((market.ndxFuturesChangePct * 100).toFixed(2));
    setFxPct((market.usdCnhChangePct * 100).toFixed(2));
    if (holdings.length > 0 && !selectedHoldingId) {
      setSelectedHoldingId(holdings[0].id);
      setOfficialNav(holdings[0].latestNav.toFixed(4));
    }
  }, [open, market, holdings, selectedHoldingId]);

  const parsedNdx = parseFloat(ndxPct) / 100;
  const parsedFx = parseFloat(fxPct) / 100;
  const previewEst = calculateQdiiEstimatedChange(
    Number.isFinite(parsedNdx) ? parsedNdx : 0,
    Number.isFinite(parsedFx) ? parsedFx : 0,
    1
  );

  const handleApplyIntraday = () => {
    const ndx = parseFloat(ndxPct);
    const fut = parseFloat(futPct);
    const fx = parseFloat(fxPct);
    updateMarketManual({
      ndxChangePct: Number.isFinite(ndx) ? ndx / 100 : market.ndxChangePct,
      ndxFuturesChangePct: Number.isFinite(fut) ? fut / 100 : market.ndxFuturesChangePct,
      usdCnhChangePct: Number.isFinite(fx) ? fx / 100 : market.usdCnhChangePct,
    });
    onClose();
  };

  return (
    <BottomDrawer
      open={open}
      onClose={onClose}
      title="行情校准 / 净值结算"
      subtitle="更新纳指与汇率因子，或录入今日官方公布净值"
      footer={
        mode === 'intraday' ? (
          <SwipeConfirmSlider
            label={`右滑重算估值 · ${formatPercent(previewEst)}`}
            doneLabel="全站估值已更新"
            onConfirm={handleApplyIntraday}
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
          盘中估值校准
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
          <div className="grid grid-cols-2 gap-2.5">
            <label className="rounded-[20px] bg-[#F4F4F2] px-4 py-3 block">
              <span className="text-[11px] text-[#8A8A86] block mb-1">纳指100 涨跌 (%)</span>
              <input
                type="number"
                step="0.01"
                value={ndxPct}
                onChange={(e) => setNdxPct(e.target.value)}
                className="w-full bg-transparent text-[20px] font-bold text-[#111111] tabular focus:outline-none"
              />
            </label>
            <label className="rounded-[20px] bg-[#F4F4F2] px-4 py-3 block">
              <span className="text-[11px] text-[#8A8A86] block mb-1">USD/CNH 涨跌 (%)</span>
              <input
                type="number"
                step="0.01"
                value={fxPct}
                onChange={(e) => setFxPct(e.target.value)}
                className="w-full bg-transparent text-[20px] font-bold text-[#111111] tabular focus:outline-none"
              />
            </label>
          </div>

          <label className="rounded-[20px] bg-[#F4F4F2] px-4 py-3 block">
            <span className="text-[11px] text-[#8A8A86] block mb-1">纳指期货涨跌 (%)</span>
            <input
              type="number"
              step="0.01"
              value={futPct}
              onChange={(e) => setFutPct(e.target.value)}
              className="w-full bg-transparent text-[18px] font-bold text-[#111111] tabular focus:outline-none"
            />
          </label>

          <div className="rounded-[20px] bg-[#EAF6C9] px-4 py-3 flex items-center justify-between text-xs">
            <span className="text-[#1D3B0A] font-medium">QDII 综合预估涨跌 (Beta=1.0)</span>
            <span className="font-extrabold text-sm tabular" style={getTrendStyle(previewEst)}>
              {formatPercent(previewEst)}
            </span>
          </div>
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
                  {h.fundName} ({h.fundCode})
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
              <span className="text-[11px] text-[#8A8A86] block mb-1">归属日期</span>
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
            按当前估算值一键结算全部持仓并写入日历
          </button>
        </div>
      )}
    </BottomDrawer>
  );
};
