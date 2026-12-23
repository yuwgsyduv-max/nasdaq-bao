import React, { useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useTransform } from 'framer-motion';
import { ArrowRight, Check, Minus, Plus } from 'lucide-react';

export const SPRING_TACTILE = {
  type: 'spring' as const,
  stiffness: 320,
  damping: 28,
};

/**
 * Tactile Rounded Pill Stepper (`-  500  +`) with solid black circular `+` button.
 */
interface TactileStepperProps {
  value: number;
  step?: number;
  min?: number;
  max?: number;
  prefix?: string;
  onChange: (next: number) => void;
}

export const TactileStepper: React.FC<TactileStepperProps> = ({
  value,
  step = 100,
  min = 0,
  max = 1000000,
  prefix = '¥',
  onChange,
}) => {
  const safeVal = Number.isFinite(value) ? value : 0;

  return (
    <div className="flex items-center justify-between bg-[#ECECE9] rounded-full p-1.5 w-full">
      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        onClick={() => onChange(Math.max(min, Number((safeVal - step).toFixed(2))))}
        className="w-10 h-10 rounded-full bg-white text-[#111111] flex items-center justify-center shadow-[0_2px_6px_rgba(0,0,0,0.05)] border border-black/[0.03]"
        aria-label="减少金额"
      >
        <Minus className="w-4 h-4 stroke-[2.2]" />
      </motion.button>

      <div className="flex items-baseline justify-center gap-0.5 flex-1 px-2">
        {prefix && <span className="text-sm font-semibold text-[#8A8A86]">{prefix}</span>}
        <input
          type="number"
          inputMode="decimal"
          value={safeVal === 0 ? '' : safeVal}
          onChange={(e) => {
            const parsed = parseFloat(e.target.value);
            onChange(Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : 0);
          }}
          className="w-24 text-center bg-transparent text-[22px] font-bold text-[#111111] tabular focus:outline-none"
          placeholder="0"
        />
      </div>

      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        onClick={() => onChange(Math.min(max, Number((safeVal + step).toFixed(2))))}
        className="w-10 h-10 rounded-full bg-[#111111] text-white flex items-center justify-center shadow-[0_4px_12px_rgba(17,17,17,0.18)]"
        aria-label="增加金额"
      >
        <Plus className="w-4 h-4 stroke-[2.4]" />
      </motion.button>
    </div>
  );
};

/**
 * Signature Obsidian → Avocado Green Swipe-to-Confirm Pill Slider.
 * Users can either drag the circular arrow thumb to the right end, OR click the
 * track/button smoothly if using a pointer without dragging.
 */
interface SwipeConfirmSliderProps {
  label: string;
  doneLabel: string;
  disabled?: boolean;
  onConfirm: () => void;
}

export const SwipeConfirmSlider: React.FC<SwipeConfirmSliderProps> = ({
  label,
  doneLabel,
  disabled = false,
  onConfirm,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLButtonElement>(null);
  const [maxDrag, setMaxDrag] = useState(240);
  const [confirmed, setConfirmed] = useState(false);
  const x = useMotionValue(0);

  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const timersRef = useRef<number[]>([]);
  const draggingRef = useRef<{ active: boolean; pointerId: number; startX: number; currentX: number }>({
    active: false,
    pointerId: -1,
    startX: 0,
    currentX: 0,
  });

  const releaseActivePointer = () => {
    const state = draggingRef.current;
    if (state.pointerId !== -1 && thumbRef.current) {
      try {
        if (thumbRef.current.hasPointerCapture?.(state.pointerId)) {
          thumbRef.current.releasePointerCapture(state.pointerId);
        }
      } catch {
        // Ignore if already released
      }
    }
    draggingRef.current = { active: false, pointerId: -1, startX: 0, currentX: 0 };
  };

  useEffect(() => {
    const updateWidth = () => {
      if (trackRef.current) {
        setMaxDrag(Math.max(80, trackRef.current.offsetWidth - 56));
      }
    };
    updateWidth();
    window.addEventListener('resize', updateWidth);
    return () => {
      window.removeEventListener('resize', updateWidth);
      releaseActivePointer();
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  const labelOpacity = useTransform(x, [0, maxDrag * 0.6], [1, 0]);
  const fillScale = useTransform(x, [0, maxDrag], [0, 1]);

  const triggerConfirm = () => {
    if (confirmed || disabled) return;
    // Always release pointer capture and drag state BEFORE mutating DOM / closing modal
    releaseActivePointer();
    setConfirmed(true);
    x.set(maxDrag);

    const t1 = window.setTimeout(() => {
      onConfirmRef.current();
      const t2 = window.setTimeout(() => {
        setConfirmed(false);
        x.set(0);
      }, 300);
      timersRef.current.push(t2);
    }, 320);
    timersRef.current.push(t1);
  };

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (confirmed || disabled) return;
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    draggingRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX - x.get(),
      currentX: x.get(),
    };
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore unsupported environments
    }
  };

  const handleThumbPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = draggingRef.current;
    if (!st.active || st.pointerId !== e.pointerId || confirmed || disabled) return;
    e.stopPropagation();
    const nextX = Math.max(0, Math.min(maxDrag, e.clientX - st.startX));
    st.currentX = nextX;
    x.set(nextX);
  };

  const handleThumbPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = draggingRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const reachedEnd = st.currentX >= maxDrag * 0.68;
    releaseActivePointer();
    if (reachedEnd) {
      triggerConfirm();
    } else {
      x.set(0);
    }
  };

  return (
    <motion.div
      ref={trackRef}
      animate={{
        backgroundColor: confirmed ? '#C7E96E' : '#111111',
      }}
      transition={{ duration: 0.24, ease: 'easeOut' }}
      style={{ touchAction: 'pan-y' }}
      className={`relative h-[54px] w-full rounded-full overflow-hidden select-none flex items-center justify-center p-1.5 ${
        disabled ? 'opacity-40 pointer-events-none' : ''
      }`}
    >
      {/* Subtle progress avocado sheen while dragging */}
      {!confirmed && (
        <motion.div
          style={{ scaleX: fillScale, transformOrigin: 'left' }}
          className="absolute inset-0 bg-[#C7E96E]/20 pointer-events-none"
        />
      )}

      {/* Center prompt label */}
      <motion.span
        style={{ opacity: confirmed ? 0 : labelOpacity }}
        className="text-[13px] font-semibold tracking-wide text-white/95 pointer-events-none tabular pl-6"
      >
        {label}
      </motion.span>

      {/* Confirmed avocado label */}
      {confirmed && (
        <motion.span
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={SPRING_TACTILE}
          className="absolute inset-0 flex items-center justify-center gap-1.5 text-[14px] font-bold text-[#1D3B0A] tabular pointer-events-none"
        >
          <Check className="w-4 h-4 stroke-[2.8]" />
          {doneLabel}
        </motion.span>
      )}

      {/* Leak-free local pointer draggable circular thumb */}
      {!confirmed && (
        <motion.button
          ref={thumbRef}
          type="button"
          style={{ x, touchAction: 'none' }}
          whileTap={{ scale: 0.95 }}
          onPointerDown={handleThumbPointerDown}
          onPointerMove={handleThumbPointerMove}
          onPointerUp={handleThumbPointerEnd}
          onPointerCancel={handleThumbPointerEnd}
          onLostPointerCapture={() => {
            if (draggingRef.current.active) {
              const reachedEnd = draggingRef.current.currentX >= maxDrag * 0.68;
              releaseActivePointer();
              if (reachedEnd) triggerConfirm();
              else x.set(0);
            }
          }}
          onDoubleClick={triggerConfirm}
          className="absolute left-1.5 top-1.5 w-[42px] h-[42px] rounded-full bg-white text-[#111111] flex items-center justify-center shadow-[0_3px_10px_rgba(0,0,0,0.18)] cursor-grab active:cursor-grabbing z-10"
          aria-label="向右滑动确认"
        >
          <ArrowRight className="w-4.5 h-4.5 stroke-[2.4] pointer-events-none" />
        </motion.button>
      )}

      {/* Subtle tap fallback button on right edge */}
      {!confirmed && (
        <button
          type="button"
          onClick={triggerConfirm}
          className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-full text-[10px] font-medium text-white/55 hover:text-white/95 transition"
          title="点击直接确认"
        >
          轻点确认
        </button>
      )}
    </motion.div>
  );
};

/**
 * Thick rounded-cap semicircular / arc progress gauge (used for DCA target & Drawdown thermometer).
 */
interface ArcGaugeProps {
  progress: number; // 0 to 1
  size?: number;
  strokeWidth?: number;
  activeColor?: string;
  trackColor?: string;
  gradientId?: string;
  gradientColors?: [string, string];
  centerValue: string;
  centerLabel: string;
  subLabel?: string;
}

export const ArcGauge: React.FC<ArcGaugeProps> = ({
  progress,
  size = 180,
  strokeWidth = 14,
  activeColor = '#C7E96E',
  trackColor = '#ECECE9',
  gradientId,
  gradientColors,
  centerValue,
  centerLabel,
  subLabel,
}) => {
  const clamped = Math.max(0, Math.min(1, progress));
  const r = (size - strokeWidth) / 2 - 4;
  const cx = size / 2;
  const cy = size / 2 + 8;

  // 210° sweeping arc from bottom-left to bottom-right
  const startAngle = 165;
  const endAngle = 375;
  const totalSweep = endAngle - startAngle;

  const toXY = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    };
  };

  const pStart = toXY(startAngle);
  const pEnd = toXY(endAngle);
  const largeArc = totalSweep > 180 ? 1 : 0;
  const pathD = `M ${pStart.x.toFixed(2)} ${pStart.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${pEnd.x.toFixed(2)} ${pEnd.y.toFixed(2)}`;

  return (
    <div className="relative flex flex-col items-center justify-center" style={{ width: size, height: size * 0.78 }}>
      <svg
        width={size}
        height={size * 0.82}
        viewBox={`0 0 ${size} ${size * 0.82}`}
        className="overflow-visible"
      >
        {gradientId && gradientColors && (
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={gradientColors[0]} />
              <stop offset="100%" stopColor={gradientColors[1]} />
            </linearGradient>
          </defs>
        )}
        <path
          d={pathD}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
        <motion.path
          d={pathD}
          fill="none"
          stroke={gradientId ? `url(#${gradientId})` : activeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: clamped }}
          transition={{ type: 'spring', stiffness: 110, damping: 22 }}
        />
      </svg>

      <div className="absolute inset-x-0 bottom-2 flex flex-col items-center text-center">
        <span className="text-[11px] font-medium text-[#8A8A86]">{centerLabel}</span>
        <span className="text-[28px] font-extrabold text-[#111111] tabular leading-tight tracking-tight mt-0.5">
          {centerValue}
        </span>
        {subLabel && (
          <span className="text-[10px] font-medium text-[#8A8A86] mt-0.5">{subLabel}</span>
        )}
      </div>
    </div>
  );
};

/**
 * Tactile Obsidian Pill Toggle Switch
 */
interface ObsidianToggleProps {
  checked: boolean;
  onChange: () => void;
  ariaLabel?: string;
}

export const ObsidianToggle: React.FC<ObsidianToggleProps> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={onChange}
    className={`relative w-[46px] h-[26px] rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${
      checked ? 'bg-[#111111]' : 'bg-[#ECECE9]'
    }`}
  >
    <motion.span
      layout
      transition={SPRING_TACTILE}
      className={`w-[22px] h-[22px] rounded-full shadow-sm ${
        checked ? 'bg-[#C7E96E] ml-auto' : 'bg-white mr-auto'
      }`}
    />
  </button>
);
