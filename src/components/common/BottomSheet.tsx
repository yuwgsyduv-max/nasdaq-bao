import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

// Global reference counter & LIFO marker stack so nested/switching sheets NEVER lock body scroll
// or kill a newly opened sibling sheet with a stale `history.back()` popstate event.
let openSheetCount = 0;
const sheetMarkerStack: string[] = [];

function lockBodyScroll() {
  openSheetCount += 1;
  if (openSheetCount === 1) {
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
  }
}

function unlockBodyScroll() {
  openSheetCount = Math.max(0, openSheetCount - 1);
  if (openSheetCount === 0) {
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
    document.body.style.touchAction = '';
    document.body.style.pointerEvents = '';
    document.body.style.userSelect = '';
  }
}

const DISMISS_DISTANCE_PX = 100;
const DISMISS_VELOCITY_PX_PER_MS = 0.45;
const EASE_OUT_EXPO = 'cubic-bezier(0.22, 1, 0.36, 1)';
const DRAG_IGNORE_SELECTOR =
  '[data-no-sheet-drag], .no-sheet-drag, input, textarea, select, [role="slider"]';

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  fullHeight?: boolean;
  zIndex?: number;
}

/**
 * Global reusable BottomSheet driven purely by ONE unified `translate3d(0, y, 0)` + CSS `transition` pipeline.
 * ZERO Framer Motion `AnimatePresence` / CSS `@keyframes` conflicts:
 * - On release past threshold, continues seamlessly from current `dragY` -> `sheetHeight` (no teleport, no replay!).
 * - If already dragged >= 85% of sheet height, finishes cleanly in 80ms.
 * - Close button (`×`), backdrop tap, Escape, and Android Back share the exact same single-pass exit.
 * - Zero `window`/`document` `passive: false` listeners, zero `setPointerCapture`.
 */
export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  fullHeight = false,
  zIndex = 60,
}) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [rendered, setRendered] = useState(open);
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const isClosingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const dragRef = useRef<{
    active: boolean;
    fromHeader: boolean;
    decided: boolean;
    draggingSheet: boolean;
    startX: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    currentOffsetY: number;
  }>({
    active: false,
    fromHeader: false,
    decided: false,
    draggingSheet: false,
    startX: 0,
    startY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    currentOffsetY: 0,
  });

  const clearTimers = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  /**
   * Single unified exit transition: ALWAYS starts from current `startOffsetY` (never resets to 0!).
   */
  const startDismissTransition = useCallback(
    (startOffsetY?: number) => {
      if (isClosingRef.current) return;
      isClosingRef.current = true;
      dragRef.current.active = false;
      dragRef.current.draggingSheet = false;
      clearTimers();

      const sheet = sheetRef.current;
      const backdrop = backdropRef.current;
      const currentY =
        startOffsetY !== undefined ? startOffsetY : dragRef.current.currentOffsetY;
      const sheetHeight = sheet?.offsetHeight || window.innerHeight || 600;
      const targetY = Math.max(sheetHeight, window.innerHeight || 600);

      // If user already dragged >= 85% off-screen, shorten exit to 80ms so it finishes instantly
      const durationMs = currentY >= sheetHeight * 0.85 ? 80 : 220;

      if (backdrop) {
        backdrop.style.pointerEvents = 'none';
        backdrop.style.transition = `opacity ${durationMs}ms ease-out`;
        backdrop.style.opacity = '0';
      }

      if (sheet) {
        sheet.style.pointerEvents = 'none';
        // Anchor inline transform at currentY first only if not already set during drag
        if (startOffsetY === undefined) {
          sheet.style.transition = 'none';
          sheet.style.transform = `translate3d(0, ${currentY}px, 0)`;
          // Force style commit so transition always interpolates smoothly from currentY
          void sheet.offsetHeight;
        }
        sheet.style.transition = `transform ${durationMs}ms ${EASE_OUT_EXPO}`;
        sheet.style.transform = `translate3d(0, ${targetY}px, 0)`;
      }

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimers();
        if (sheet) {
          sheet.removeEventListener('transitionend', onTransitionEnd);
        }
        setRendered(false);
        isClosingRef.current = false;
        dragRef.current.currentOffsetY = 0;
        onCloseRef.current();
      };

      const onTransitionEnd = (e: TransitionEvent) => {
        if (e.target === sheet && e.propertyName === 'transform') {
          finish();
        }
      };

      if (sheet) {
        sheet.addEventListener('transitionend', onTransitionEnd);
      }
      // Timeout fallback guarantees cleanup even if transitionend is skipped
      closeTimerRef.current = window.setTimeout(finish, durationMs + 40);
    },
    [clearTimers]
  );

  // Sync mount & entrance animation
  useEffect(() => {
    if (open) {
      isClosingRef.current = false;
      dragRef.current.currentOffsetY = 0;
      setRendered(true);
    } else {
      // External close (e.g. switching directly from FundDetailDrawer to QuickActionSheet)
      clearTimers();
      isClosingRef.current = false;
      dragRef.current.active = false;
      dragRef.current.draggingSheet = false;
      dragRef.current.currentOffsetY = 0;
      setRendered(false);
    }
  }, [open, clearTimers]);

  // Run enter transition once mounted in DOM
  useEffect(() => {
    if (!rendered || !open) return;
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;

    if (sheet) {
      sheet.style.pointerEvents = 'auto';
      sheet.style.transition = 'none';
      sheet.style.transform = 'translate3d(0, 100%, 0)';
    }
    if (backdrop) {
      backdrop.style.pointerEvents = 'auto';
      backdrop.style.transition = 'none';
      backdrop.style.opacity = '0';
    }

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = window.requestAnimationFrame(() => {
        if (isClosingRef.current) return;
        const s = sheetRef.current;
        const b = backdropRef.current;
        if (s) {
          s.style.transition = `transform 280ms ${EASE_OUT_EXPO}`;
          s.style.transform = 'translate3d(0, 0, 0)';
        }
        if (b) {
          b.style.transition = `opacity 200ms ease-out`;
          b.style.opacity = '1';
        }
      });
    });

    return () => {
      clearTimers();
    };
  }, [rendered, open, clearTimers]);

  // Body scroll lock, Escape & Android hardware back button
  useEffect(() => {
    if (!rendered) return;
    lockBodyScroll();
    const marker = `__drawer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    sheetMarkerStack.push(marker);
    const mountedAt = Date.now();
    let closedByPop = false;
    try {
      window.history.pushState({ modalMarker: marker }, '');
    } catch {
      // Ignore environments where history.pushState is restricted
    }

    const onPopState = () => {
      if (Date.now() - mountedAt < 120) return;
      if (sheetMarkerStack[sheetMarkerStack.length - 1] !== marker) return;
      closedByPop = true;
      startDismissTransition();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sheetMarkerStack[sheetMarkerStack.length - 1] === marker) {
        startDismissTransition();
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKey);

    return () => {
      unlockBodyScroll();
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKey);
      const idx = sheetMarkerStack.indexOf(marker);
      if (idx >= 0) sheetMarkerStack.splice(idx, 1);
      if (
        !closedByPop &&
        sheetMarkerStack.length === 0 &&
        window.history.state?.modalMarker === marker
      ) {
        try {
          window.history.back();
        } catch {
          // Ignore
        }
      }
    };
  }, [rendered, startDismissTransition]);

  const applyDragTransform = (rawDy: number) => {
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    const offset = rawDy < 0 ? rawDy * 0.2 : rawDy;
    dragRef.current.currentOffsetY = offset;
    if (sheet) {
      sheet.style.transition = 'none';
      sheet.style.transform = `translate3d(0, ${offset}px, 0)`;
    }
    if (backdrop) {
      const progress = Math.max(0, Math.min(1, rawDy / 320));
      backdrop.style.transition = 'none';
      backdrop.style.opacity = String(1 - progress * 0.85);
    }
  };

  const beginTouch = (e: React.TouchEvent<HTMLDivElement>, fromHeader: boolean) => {
    e.stopPropagation();
    if (isClosingRef.current || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(DRAG_IGNORE_SELECTOR)) {
      dragRef.current.active = false;
      return;
    }
    const now = performance.now();
    const touch = e.touches[0];
    dragRef.current = {
      active: true,
      fromHeader,
      decided: fromHeader,
      draggingSheet: fromHeader,
      startX: touch.clientX,
      startY: touch.clientY,
      lastY: touch.clientY,
      lastTime: now,
      velocityY: 0,
      currentOffsetY: 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || isClosingRef.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - d.startX;
    const dy = touch.clientY - d.startY;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastTime);
    d.velocityY = (touch.clientY - d.lastY) / dt;
    d.lastY = touch.clientY;
    d.lastTime = now;

    if (!d.decided) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dx) >= Math.abs(dy)) {
        d.active = false;
        d.decided = true;
        d.draggingSheet = false;
        return;
      }
      const scrollTop = bodyScrollRef.current?.scrollTop ?? 0;
      if (dy > 0 && scrollTop <= 1) {
        d.decided = true;
        d.draggingSheet = true;
        d.startY = touch.clientY; // re-anchor cleanly
      } else {
        d.active = false;
        d.decided = true;
        d.draggingSheet = false;
        return;
      }
    }

    if (!d.draggingSheet) return;
    if (!d.fromHeader && Math.abs(dx) > Math.abs(dy) * 1.4 && dy < 12) return;

    applyDragTransform(touch.clientY - d.startY);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const d = dragRef.current;
    if (!d.active || isClosingRef.current) return;
    const wasDragging = d.draggingSheet;
    const offset = d.currentOffsetY;
    const vel = d.velocityY;
    d.active = false;
    d.draggingSheet = false;
    d.decided = false;

    if (!wasDragging) return;

    const shouldDismiss =
      offset > DISMISS_DISTANCE_PX || (offset > 36 && vel > DISMISS_VELOCITY_PX_PER_MS);

    if (shouldDismiss) {
      // Seamless single-pass exit straight from current `offset` -> off-screen!
      startDismissTransition(offset);
    } else {
      // Spring back cleanly to 0
      d.currentOffsetY = 0;
      const sheet = sheetRef.current;
      const backdrop = backdropRef.current;
      if (sheet) {
        sheet.style.transition = `transform 240ms ${EASE_OUT_EXPO}`;
        sheet.style.transform = 'translate3d(0, 0, 0)';
      }
      if (backdrop) {
        backdrop.style.transition = `opacity 220ms ${EASE_OUT_EXPO}`;
        backdrop.style.opacity = '1';
      }
    }
  };

  if (typeof document === 'undefined' || !rendered) return null;

  return createPortal(
    <div
      className="fixed inset-0 flex items-end justify-center pointer-events-none"
      style={{ zIndex }}
      role="dialog"
      aria-modal="true"
      data-no-swipe="true"
    >
      <div
        ref={backdropRef}
        className="fixed inset-0 bg-black/38 backdrop-blur-[3px] pointer-events-auto"
        style={{ opacity: 0 }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) startDismissTransition();
        }}
      />
      <div
        ref={sheetRef}
        className={`relative w-full max-w-[420px] bg-[#FFFFFF] rounded-t-[28px] flex flex-col overflow-hidden shadow-[0_-14px_44px_rgba(0,0,0,0.16)] pointer-events-auto will-change-transform ${
          fullHeight ? 'max-h-[90vh]' : 'max-h-[85vh]'
        }`}
        style={{ zIndex: zIndex + 1, transform: 'translate3d(0, 100%, 0)' }}
        onClick={(e) => e.stopPropagation()}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {/* Always-draggable top handle + header zone */}
        <div
          className="shrink-0 select-none"
          style={{ touchAction: 'none' }}
          onTouchStart={(e) => beginTouch(e, true)}
        >
          <div className="flex justify-center pt-2.5 pb-1">
            <div className="w-10 h-1 rounded-full bg-[#D8D8D2]" />
          </div>

          {(title || subtitle) && (
            <div className="flex items-start justify-between px-5 pb-3 pt-1 border-b border-black/[0.04]">
              <div className="min-w-0 pr-2">
                {title && (
                  <h3 className="text-[17px] font-bold text-[#111111] tracking-tight truncate">
                    {title}
                  </h3>
                )}
                {subtitle && (
                  <p className="text-xs text-[#8A8A86] mt-0.5 truncate">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                data-no-sheet-drag="true"
                onClick={(e) => {
                  e.stopPropagation();
                  startDismissTransition();
                }}
                className="w-8 h-8 rounded-full bg-[#ECECE9] text-[#111111] flex items-center justify-center shrink-0 active:scale-90 transition-transform"
                aria-label="关闭"
              >
                <X className="w-4 h-4 stroke-[2.2]" />
              </button>
            </div>
          )}
        </div>

        {/* Body scroll area: pull-down only activates when scrollTop <= 1 */}
        <div
          ref={bodyScrollRef}
          onTouchStart={(e) => beginTouch(e, false)}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4"
        >
          {children}
        </div>

        {footer ? (
          <div
            className="shrink-0 bg-[#FFFFFF] border-t border-[#EAEAE6] px-5 pt-3"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
          >
            {footer}
          </div>
        ) : (
          <div
            className="shrink-0"
            style={{ height: 'calc(env(safe-area-inset-bottom, 0px) + 10px)' }}
          />
        )}
      </div>
    </div>,
    document.body
  );
};
