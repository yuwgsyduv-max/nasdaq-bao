import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { SPRING_TACTILE } from './TactileUI';

// Global reference counter so nested/re-rendering modals NEVER lock body overflow permanently
let openDrawerCount = 0;

function lockBodyScroll() {
  openDrawerCount += 1;
  if (openDrawerCount === 1) {
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
  }
}

function unlockBodyScroll() {
  openDrawerCount = Math.max(0, openDrawerCount - 1);
  if (openDrawerCount === 0) {
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
    document.body.style.touchAction = '';
    document.body.style.pointerEvents = '';
    document.body.style.userSelect = '';
  }
}

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  fullHeight?: boolean;
}

export const BottomDrawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  fullHeight = false,
}) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    lockBodyScroll();

    // Support Android hardware/gesture Back button closing the active drawer first (runs ONCE per open)
    const marker = `__drawer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let closedByPop = false;
    try {
      window.history.pushState({ modalMarker: marker }, '');
    } catch {
      // Ignore environments where history.pushState is restricted
    }

    const onPopState = () => {
      closedByPop = true;
      onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKey);
      if (!closedByPop && window.history.state?.modalMarker === marker) {
        try {
          window.history.back();
        } catch {
          // Ignore
        }
      }
    };
  }, [open]);

  if (typeof document === 'undefined') return null;

  // Render via Portal directly under document.body so parent CSS transforms / overflow
  // inside animated Tab containers can NEVER break `position: fixed; bottom: 0`.
  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center pointer-events-none"
          role="dialog"
          aria-modal="true"
          data-no-swipe="true"
        >
          <motion.div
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
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%', transitionEnd: { display: 'none', pointerEvents: 'none' } }}
            transition={SPRING_TACTILE}
            className={`relative z-[61] w-full max-w-[420px] bg-[#FFFFFF] rounded-t-[28px] flex flex-col overflow-hidden shadow-[0_-14px_44px_rgba(0,0,0,0.16)] pointer-events-auto ${
              fullHeight ? 'max-h-[90vh]' : 'max-h-[85vh]'
            }`}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
          >
            {/* Drag handle pill */}
            <div className="shrink-0 flex justify-center pt-2.5 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#ECECE9]" />
            </div>

            {(title || subtitle) && (
              <div className="shrink-0 flex items-start justify-between px-5 pb-3 pt-1 border-b border-black/[0.04]">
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

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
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
