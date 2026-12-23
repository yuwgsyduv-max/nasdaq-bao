import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
}

export type SegmentedVariant = 'dark' | 'light' | 'lime';

interface SlidingSegmentedControlProps<T extends string = string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  variant?: SegmentedVariant;
  size?: 'sm' | 'md';
  scrollable?: boolean;
  fullWidth?: boolean;
  className?: string;
  ariaLabel?: string;
}

const VARIANT_CLASSES: Record<
  SegmentedVariant,
  {
    track: string;
    thumb: string;
    activeText: string;
    inactiveText: string;
  }
> = {
  dark: {
    track: 'bg-[#ECECE9]',
    thumb: 'bg-[#111111] shadow-[0_2px_10px_rgba(17,17,17,0.18)]',
    activeText: 'text-white',
    inactiveText: 'text-[#8A8A86]',
  },
  light: {
    track: 'bg-[#ECECE9]',
    thumb: 'bg-white shadow-[0_2px_8px_rgba(17,17,17,0.08)] border border-black/[0.04]',
    activeText: 'text-[#111111]',
    inactiveText: 'text-[#8A8A86]',
  },
  lime: {
    track: 'bg-[#ECECE9]',
    thumb: 'bg-[#C7E96E] shadow-[0_2px_8px_rgba(29,59,10,0.14)]',
    activeText: 'text-[#1D3B0A]',
    inactiveText: 'text-[#8A8A86]',
  },
};

const SPRING_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * Global reusable sliding segmented control (matches iOS / bottom floating nav bar feel):
 * - Measures real button `offsetLeft` / `offsetWidth` with `ResizeObserver`.
 * - Smooth `transform: translateX(...)` + `width` transition on tap.
 * - Live finger-following horizontal drag (`|dx| > |dy|` & `|dx| > 6px`) with instant hover switch & haptic feedback.
 * - `touch-action: pan-y` + `data-no-sheet-drag` + `data-no-swipe` so it NEVER conflicts with BottomSheet pull-down or vertical scroll.
 */
export function SlidingSegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  variant = 'dark',
  size = 'md',
  scrollable = false,
  fullWidth = true,
  className = '',
  ariaLabel,
}: SlidingSegmentedControlProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ x: number; w: number; ready: boolean }>({
    x: 0,
    w: 0,
    ready: false,
  });
  const [isDragging, setIsDragging] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    dragging: boolean;
    startX: number;
    startY: number;
    activeValue: T;
    lastIndex: number;
  }>({
    active: false,
    dragging: false,
    startX: 0,
    startY: 0,
    activeValue: value,
    lastIndex: -1,
  });

  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  const measureActive = useCallback(() => {
    const btn = itemRefs.current[activeIndex];
    if (!btn) return;
    setThumb({
      x: btn.offsetLeft,
      w: btn.offsetWidth,
      ready: true,
    });
    if (scrollable && trackRef.current) {
      const container = trackRef.current;
      const targetLeft = btn.offsetLeft - container.clientWidth / 2 + btn.offsetWidth / 2;
      container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
  }, [activeIndex, scrollable]);

  useLayoutEffect(() => {
    if (!isDragging) measureActive();
  }, [measureActive, isDragging, options.length]);

  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!dragRef.current.dragging) measureActive();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureActive]);

  const findIndexAtClientX = (clientX: number): number => {
    const track = trackRef.current;
    if (!track) return activeIndex;
    const rect = track.getBoundingClientRect();
    const xInTrack = clientX - rect.left + track.scrollLeft;

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < options.length; i++) {
      const btn = itemRefs.current[i];
      if (!btn) continue;
      if (xInTrack >= btn.offsetLeft && xInTrack <= btn.offsetLeft + btn.offsetWidth) {
        return i;
      }
      const center = btn.offsetLeft + btn.offsetWidth / 2;
      const dist = Math.abs(xInTrack - center);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    dragRef.current = {
      active: true,
      dragging: false,
      startX: t.clientX,
      startY: t.clientY,
      activeValue: value,
      lastIndex: activeIndex,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - d.startX;
    const dy = t.clientY - d.startY;

    if (!d.dragging) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dx) <= Math.abs(dy)) {
        d.active = false;
        return;
      }
      d.dragging = true;
      setIsDragging(true);
    }

    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const xInTrack = t.clientX - rect.left + track.scrollLeft;

    // Interpolate live thumb position constrained inside track bounds
    const currentBtn = itemRefs.current[d.lastIndex] || itemRefs.current[activeIndex];
    const w = currentBtn?.offsetWidth || thumb.w || 64;
    const minX = 4;
    const maxX = Math.max(minX, track.scrollWidth - w - 4);
    const liveX = Math.max(minX, Math.min(maxX, xInTrack - w / 2));
    setThumb({ x: liveX, w, ready: true });

    const hoverIdx = findIndexAtClientX(t.clientX);
    if (hoverIdx !== d.lastIndex && options[hoverIdx]) {
      d.lastIndex = hoverIdx;
      d.activeValue = options[hoverIdx].value;
      onChange(options[hoverIdx].value);
      try {
        navigator.vibrate?.(8);
      } catch {
        // Ignore unsupported vibration API
      }
    }
  };

  const handleTouchEnd = () => {
    const d = dragRef.current;
    if (!d.active) return;
    const wasDragging = d.dragging;
    d.active = false;
    d.dragging = false;
    if (wasDragging) {
      setIsDragging(false);
      // Snap cleanly to the final selected button measurement
      window.requestAnimationFrame(() => measureActive());
    }
  };

  const colors = VARIANT_CLASSES[variant];
  const padClass = size === 'sm' ? 'py-1.5 text-[11px]' : 'py-2 text-xs';

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      data-no-sheet-drag="true"
      data-no-swipe="true"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      style={{ touchAction: 'pan-y' }}
      className={`relative p-1 rounded-full select-none ${colors.track} ${
        scrollable
          ? 'flex items-center gap-0.5 overflow-x-auto no-scrollbar'
          : fullWidth
            ? 'grid'
            : 'inline-flex items-center'
      } ${className}`}
    >
      {/* Smooth sliding highlight capsule */}
      {thumb.ready && (
        <div
          aria-hidden="true"
          className={`absolute top-1 bottom-1 left-0 rounded-full pointer-events-none will-change-transform ${colors.thumb}`}
          style={{
            width: `${thumb.w}px`,
            transform: `translate3d(${thumb.x}px, 0, 0) scale(${isDragging ? 1.04 : 1})`,
            transition: isDragging
              ? 'width 120ms ease-out, transform 60ms linear'
              : `transform 260ms ${SPRING_EASING}, width 260ms ${SPRING_EASING}`,
          }}
        />
      )}

      {/* Use grid columns only when not scrollable and fullWidth */}
      {scrollable || !fullWidth ? (
        options.map((opt, idx) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(opt.value)}
              className={`relative z-10 px-3 rounded-full font-bold whitespace-nowrap shrink-0 transition-colors duration-200 ${padClass} ${
                active ? colors.activeText : colors.inactiveText
              }`}
            >
              {opt.label}
            </button>
          );
        })
      ) : (
        <div
          className="grid w-full"
          style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
        >
          {options.map((opt, idx) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChange(opt.value)}
                className={`relative z-10 px-2 rounded-full font-bold whitespace-nowrap truncate transition-colors duration-200 ${padClass} ${
                  active ? colors.activeText : colors.inactiveText
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
