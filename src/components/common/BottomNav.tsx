import React, { useEffect, useRef, useState } from 'react';
import { Wallet, CalendarDays, Plus, LineChart, SlidersHorizontal } from 'lucide-react';
import type { TabId } from '../../types';
import { useFundStore } from '../../store/useFundStore';
import { formatDateISO } from '../../utils/finance';

interface BottomNavProps {
  onOpenQuickAdd: () => void;
}

export const TAB_ORDER: TabId[] = ['holdings', 'profit', 'market', 'tools'];

const TRACK_PADDING = 5;
const BAR_HEIGHT = 62;

function triggerHaptic(durationMs = 8) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore unsupported platforms silently
  }
}

export const BottomNav: React.FC<BottomNavProps> = ({ onOpenQuickAdd }) => {
  const activeTab = useFundStore((s) => s.activeTab);
  const setActiveTab = useFundStore((s) => s.setActiveTab);
  const plans = useFundStore((s) => s.plans);

  const todayStr = formatDateISO(new Date());
  const duePlansCount = plans.filter(
    (p) => p.active && p.lastCheckInDate !== todayStr && isPlanDueToday(p.frequency, p.dayOfWeek, p.dayOfMonth)
  ).length;

  const activeIndex = Math.max(0, TAB_ORDER.indexOf(activeTab));

  const trackRef = useRef<HTMLDivElement | null>(null);
  const lensRef = useRef<HTMLDivElement | null>(null);
  const segWidthRef = useRef(0);
  const [hasMeasured, setHasMeasured] = useState(false);
  const [isPressed, setIsPressed] = useState(false);
  const [hoverIndex, setHoverIndex] = useState<number>(activeIndex);

  const dragMeta = useRef({
    dragging: false,
    pointerId: -1,
    lastX: 0,
    lastTime: 0,
    lastHapticIndex: activeIndex,
    currentX: 0,
  });

  // Zero-overhead direct GPU transform writer (no React re-render, no fighting springs)
  const applyLensTransform = (
    translateX: number,
    scaleX = 1,
    scaleY = 1,
    liftY = 0,
    withTransition = false
  ) => {
    const el = lensRef.current;
    if (!el) return;
    el.style.transition = withTransition
      ? 'transform 260ms cubic-bezier(0.22, 1.18, 0.36, 1)'
      : 'none';
    el.style.transform = `translate3d(${translateX}px, ${liftY}px, 0) scale3d(${scaleX}, ${scaleY}, 1)`;
    dragMeta.current.currentX = translateX;
  };

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    const measure = () => {
      const inner = Math.max(0, el.clientWidth);
      const segW = inner / TAB_ORDER.length;
      segWidthRef.current = segW;
      if (lensRef.current) {
        lensRef.current.style.width = `${segW}px`;
      }
      setHasMeasured(segW > 0);
      if (!dragMeta.current.dragging && segW > 0) {
        applyLensTransform(activeIndex * segW, 1, 1, 0, false);
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeIndex]);

  useEffect(() => {
    setHoverIndex(activeIndex);
    if (dragMeta.current.dragging || segWidthRef.current <= 0) return;
    applyLensTransform(activeIndex * segWidthRef.current, 1, 1, 0, true);
  }, [activeIndex]);

  const computeRawIndexFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    const segW = segWidthRef.current;
    if (!el || segW <= 0) return activeIndex;
    const rect = el.getBoundingClientRect();
    const localX = clientX - rect.left;
    const centered = (localX - segW / 2) / segW;
    // Slight rubber-band overshoot at the capsule ends
    return Math.max(-0.18, Math.min(TAB_ORDER.length - 1 + 0.18, centered));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const segW = segWidthRef.current;
    if (segW <= 0) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    trackRef.current?.setPointerCapture?.(e.pointerId);

    const rawIdx = computeRawIndexFromClientX(e.clientX);
    const nearest = Math.max(0, Math.min(TAB_ORDER.length - 1, Math.round(rawIdx)));

    dragMeta.current = {
      dragging: true,
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastTime: performance.now(),
      lastHapticIndex: nearest,
      currentX: rawIdx * segW,
    };

    setIsPressed(true);
    if (nearest !== hoverIndex) setHoverIndex(nearest);

    // Instant snap-to-finger lift with zero spring delay
    applyLensTransform(rawIdx * segW, 1.07, 1.13, -1.5, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMeta.current.dragging || dragMeta.current.pointerId !== e.pointerId) return;
    const segW = segWidthRef.current;
    if (segW <= 0) return;

    const now = performance.now();
    const dt = Math.max(4, now - dragMeta.current.lastTime);
    const dx = e.clientX - dragMeta.current.lastX;
    const velocity = dx / dt; // px / ms

    dragMeta.current.lastX = e.clientX;
    dragMeta.current.lastTime = now;

    const rawIdx = computeRawIndexFromClientX(e.clientX);
    const stretch = Math.min(0.18, Math.abs(velocity) * 0.12);

    // Pure 1:1 GPU translate3d with zero transition lag
    applyLensTransform(rawIdx * segW, 1.07 + stretch, 1.13 - stretch * 0.28, -1.5, false);

    const nearest = Math.max(0, Math.min(TAB_ORDER.length - 1, Math.round(rawIdx)));
    if (nearest !== dragMeta.current.lastHapticIndex) {
      dragMeta.current.lastHapticIndex = nearest;
      setHoverIndex(nearest);
      triggerHaptic(8);
    }
  };

  const finalizeGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMeta.current.dragging || dragMeta.current.pointerId !== e.pointerId) return;

    trackRef.current?.releasePointerCapture?.(e.pointerId);
    const segW = segWidthRef.current;
    const rawIdx = computeRawIndexFromClientX(e.clientX);
    const targetIdx = Math.max(0, Math.min(TAB_ORDER.length - 1, Math.round(rawIdx)));
    const targetTab = TAB_ORDER[targetIdx];

    dragMeta.current.dragging = false;
    dragMeta.current.pointerId = -1;

    setIsPressed(false);
    setHoverIndex(targetIdx);

    if (segW > 0) {
      applyLensTransform(targetIdx * segW, 1, 1, 0, true);
    }

    if (targetTab !== activeTab) {
      setActiveTab(targetTab);
      triggerHaptic(12);
    }
  };

  const tabs: Array<{
    id: TabId;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    badgeCount?: number;
  }> = [
    { id: 'holdings', label: '持有', Icon: Wallet },
    { id: 'profit', label: '收益', Icon: CalendarDays },
    { id: 'market', label: '行情', Icon: LineChart },
    { id: 'tools', label: '工具', Icon: SlidersHorizontal, badgeCount: duePlansCount },
  ];

  return (
    <div
      className="fixed left-1/2 z-30 w-full max-w-[420px] px-3.5 pointer-events-none will-change-transform"
      style={{
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 14px)',
        transform: 'translate3d(-50%, 0, 0)',
        opacity: 1,
      }}
    >
      <div className="flex items-center gap-2.5 w-full">
        {/* Left: Floating Liquid Glass Capsule holding all 4 tabs */}
        <nav
          className="pointer-events-auto relative flex-1 rounded-full liquid-glass-bar select-none touch-none"
          style={{ height: `${BAR_HEIGHT}px`, padding: `${TRACK_PADDING}px` }}
          aria-label="主导航"
        >
          <div
            ref={trackRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finalizeGesture}
            onPointerCancel={finalizeGesture}
            className="relative w-full h-full flex items-center cursor-grab active:cursor-grabbing"
          >
            {/* Zero-latency GPU sliding lens (no nested backdrop-filter) */}
            <div
              ref={lensRef}
              aria-hidden="true"
              style={{
                height: '100%',
                opacity: hasMeasured ? 1 : 0,
              }}
              className={`absolute top-0 left-0 rounded-full pointer-events-none will-change-transform ${
                isPressed ? 'liquid-glass-lens-active z-20' : 'liquid-glass-lens z-0'
              }`}
            />

            {/* 4 Tab Items */}
            {tabs.map(({ id, label, Icon, badgeCount = 0 }, idx) => {
              const isHighlighted = idx === hoverIndex;
              return (
                <div
                  key={id}
                  role="tab"
                  aria-selected={activeTab === id}
                  className="relative z-10 flex-1 h-full flex flex-col items-center justify-center gap-0.5 pointer-events-none"
                >
                  <div
                    style={{
                      transform: isHighlighted
                        ? isPressed
                          ? 'translate3d(0,-1.5px,0) scale(1.16)'
                          : 'scale(1.06)'
                        : 'scale(1)',
                      transition: 'transform 120ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className="relative will-change-transform"
                  >
                    <Icon
                      className={`w-[19px] h-[19px] ${
                        isHighlighted
                          ? 'text-[#111111] stroke-[2.35]'
                          : 'text-[#6F6F6B] stroke-[1.85]'
                      }`}
                    />
                    {badgeCount > 0 && (
                      <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-[#111111] text-[#C7E96E] text-[9px] font-bold flex items-center justify-center leading-none tabular">
                        {badgeCount}
                      </span>
                    )}
                  </div>
                  <span
                    style={{
                      transform: isHighlighted && isPressed ? 'scale(1.06)' : 'scale(1)',
                      transition: 'transform 120ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className={`text-[10px] leading-none will-change-transform ${
                      isHighlighted ? 'font-bold text-[#111111]' : 'font-medium text-[#6F6F6B]'
                    }`}
                  >
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
        </nav>

        {/* Right: Standalone equal-height circular floating + button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic(10);
            onOpenQuickAdd();
          }}
          style={{ width: `${BAR_HEIGHT}px`, height: `${BAR_HEIGHT}px` }}
          className="pointer-events-auto shrink-0 rounded-full liquid-glass-fab text-white flex items-center justify-center active:scale-90 transition-transform duration-100 will-change-transform"
          aria-label="极速定投打卡与导入"
        >
          <Plus className="w-[26px] h-[26px] stroke-[2.35] text-[#C7E96E]" />
        </button>
      </div>
    </div>
  );
};

export function isPlanDueToday(
  frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly',
  dayOfWeek?: number,
  dayOfMonth?: number
): boolean {
  const now = new Date();
  const dow = now.getDay();
  const dom = now.getDate();
  if (frequency === 'daily') return dow !== 0 && dow !== 6;
  if (frequency === 'weekly' || frequency === 'biweekly') return (dayOfWeek ?? 1) === dow;
  if (frequency === 'monthly') return (dayOfMonth ?? 1) === dom;
  return false;
}
