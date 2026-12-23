import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Info, AlertCircle } from 'lucide-react';
import { useFundStore } from '../../store/useFundStore';
import { SPRING_TACTILE } from './TactileUI';

export const Toast: React.FC = () => {
  const toast = useFundStore((s) => s.toast);

  return (
    <div
      className="fixed left-1/2 -translate-x-1/2 z-[100] pointer-events-none px-4 w-full max-w-[392px] flex justify-center"
      style={{ top: 'calc(max(env(safe-area-inset-top, 0px), 34px) + 10px)' }}
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -14, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={SPRING_TACTILE}
            className={`pointer-events-none inline-flex items-start gap-2 px-4 py-2.5 rounded-[22px] text-xs font-semibold max-w-[calc(100vw-32px)] sm:max-w-[360px] shadow-[0_10px_28px_rgba(17,17,17,0.18)] ${
              toast.type === 'success'
                ? 'bg-[#111111] text-[#C7E96E]'
                : toast.type === 'error'
                  ? 'bg-[#EF5B5B] text-white'
                  : 'bg-[#111111] text-white'
            }`}
          >
            {toast.type === 'success' ? (
              <Check className="w-3.5 h-3.5 stroke-[2.8] shrink-0 mt-0.5" />
            ) : toast.type === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            )}
            <span className="leading-snug whitespace-normal break-words text-left">
              {toast.message}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
