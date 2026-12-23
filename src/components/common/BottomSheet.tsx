import React, { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { SPRING_TACTILE } from './TactileUI';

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
const SPRING_BACK_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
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
 * Global reusable BottomSheet with 60fps drag-to-dismiss gesture:
 * - Handle + header area always supports downward drag.
 * - Body area only captures downward drag when internal scroll container is at `scrollTop <= 0`.
 * - Upward pull applies soft damping (`deltaY * 0.2`) and springs back on release.
 * - Linear backdrop fade synchronized with pull distance.
 * - Zero `window`/`document` `passive: false` listeners, zero `setPointerCapture` -> leak-free & never freezes UI.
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

  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const dragRef = useRef<{
    active: boolean;
    fromHeader: boolean;
    decided: boolean;
    draggingSheet: boolean;
    startX: number;
    startY: number;
    startTime: number;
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
    startTime: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    currentOffsetY: 0,
  });

  const resetVisualsImmediately = useCallback(() => {
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    if (sheet) {
      sheet.style.transition = '';
      sheet.style.transform = '';
    }
    if (backdrop) {
      backdrop.style.transition = '';
      backdrop.style.opacity = '';
    }
  }, []);

  const clearPendingCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      clearPendingCloseTimer();
      dragRef.current.active = false;
      dragRef.current.draggingSheet = false;
      resetVisualsImmediately();
      return;
    }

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
      onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sheetMarkerStack[sheetMarkerStack.length - 1] === marker) {
        onCloseRef.current();
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKey);

    return () => {
      clearPendingCloseTimer();
      dragRef.current.active = false;
      dragRef.current.draggingSheet = false;
      resetVisualsImmediately();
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
  }, [open, clearPendingCloseTimer, resetVisualsImmediately]);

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
    if (e.touches.length !== 1) return;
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
      startTime: now,
      lastY: touch.clientY,
      lastTime: now,
      velocityY: 0,
      currentOffsetY: 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - d.startX;
    const dy = touch.clientY - d.startY;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastTime);
    d.velocityY = (touch.clientY - d.lastY) / dt;
    d.lastY = touch.clientY;
    d.lastTime = now;

    if (!d.decided) {
      // Wait for small movement to decide axis / scroll vs dismiss
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      // Horizontal gesture (e.g. SlidingSegmentedControl or chart scrub) -> NEVER hijack sheet!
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
        d.startY = touch.clientY; // re-anchor to avoid jump
      } else {
        d.active = false;
        d.decided = true;
        d.draggingSheet = false;
        return;
      }
    }

    if (!d.draggingSheet) return;
    // If user drags horizontally far during header touch, ignore
    if (!d.fromHeader && Math.abs(dx) > Math.abs(dy) * 1.4 && dy < 12) return;

    const effectiveDy = touch.clientY - d.startY;
    applyDragTransform(effectiveDy);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const d = dragRef.current;
    if (!d.active) return;
    const wasDragging = d.draggingSheet;
    const offset = d.currentOffsetY;
    const vel = d.velocityY;
    d.active = false;
    d.draggingSheet = false;
    d.decided = false;

    if (!wasDragging) return;

    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    const shouldDismiss = offset > DISMISS_DISTANCE_PX || (offset > 36 && vel > DISMISS_VELOCITY_PX_PER_MS);

    if (shouldDismiss) {
      if (sheet) {
        sheet.style.transition = `transform 190ms ${SPRING_BACK_EASING}`;
        sheet.style.transform = 'translate3d(0, 100%, 0)';
      }
      if (backdrop) {
        backdrop.style.transition = 'opacity 190ms ease-out';
        backdrop.style.opacity = '0';
      }
      clearPendingCloseTimer();
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onCloseRef.current();
      }, 185);
    } else {
      if (sheet) {
        sheet.style.transition = `transform 260ms ${SPRING_BACK_EASING}`;
        sheet.style.transform = 'translate3d(0, 0, 0)';
      }
      if (backdrop) {
        backdrop.style.transition = `opacity 240ms ${SPRING_BACK_EASING}`;
        backdrop.style.opacity = '1';
      }
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 flex items-end justify-center pointer-events-none"
          style={{ zIndex }}
          role="dialog"
          aria-modal="true"
          data-no-swipe="true"
        >
          <motion.div
            ref={backdropRef}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transitionEnd: { display: 'none', pointerEvents: 'none' } }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-black/38 backdrop-blur-[3px] pointer-events-auto"
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) onCloseRef.current();
            }}
          />
          <motion.div
            ref={sheetRef}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%', transitionEnd: { display: 'none', pointerEvents: 'none' } }}
            transition={SPRING_TACTILE}
            className={`relative w-full max-w-[420px] bg-[#FFFFFF] rounded-t-[28px] flex flex-col overflow-hidden shadow-[0_-14px_44px_rgba(0,0,0,0.16)] pointer-events-auto will-change-transform ${
              fullHeight ? 'max-h-[90vh]' : 'max-h-[85vh]'
            }`}
            style={{ zIndex: zIndex + 1 }}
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
                      onClose();
                    }}
                    className="w-8 h-8 rounded-full bg-[#ECECE9] text-[#111111] flex items-center justify-center shrink-0 active:scale-90 transition-transform"
                    aria-label="关闭"
                  >
                    <X className="w-4 h-4 stroke-[2.2]" />
                  </button>
                </div>
              )}
            </div>

            {/* Body scroll area: pull-down only activates when scrollTop <= 0 */}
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
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
