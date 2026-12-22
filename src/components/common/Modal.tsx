import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { SPRING_TACTILE } from './TactileUI';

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
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 bg-black/35 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={SPRING_TACTILE}
            className={`relative w-full max-w-[420px] bg-[#FFFFFF] rounded-t-[28px] flex flex-col overflow-hidden shadow-[0_-12px_40px_rgba(0,0,0,0.12)] ${
              fullHeight ? 'max-h-[92vh]' : 'max-h-[86vh]'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle pill */}
            <div className="flex justify-center pt-2.5 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#ECECE9]" />
            </div>

            {(title || subtitle) && (
              <div className="flex items-start justify-between px-5 pb-3 pt-1">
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
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-[#ECECE9] text-[#111111] flex items-center justify-center shrink-0"
                  aria-label="关闭"
                >
                  <X className="w-4 h-4 stroke-[2.2]" />
                </motion.button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-5 pb-4">{children}</div>

            {footer && (
              <div className="bg-[#FFFFFF] border-t border-[#EAEAE6] px-5 py-3 pb-safe">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
