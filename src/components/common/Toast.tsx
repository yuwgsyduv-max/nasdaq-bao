import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Info, AlertCircle } from 'lucide-react';
import { useFundStore } from '../../store/useFundStore';
import { SPRING_TACTILE } from './TactileUI';

export const Toast: React.FC = () => {
  const toast = useFundStore((s) => s.toast);

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] pointer-events-none px-4 w-full max-w-[390px] flex justify-center">
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={SPRING_TACTILE}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold shadow-[0_8px_24px_rgba(17,17,17,0.16)] ${
              toast.type === 'success'
                ? 'bg-[#111111] text-[#C7E96E]'
                : toast.type === 'error'
                  ? 'bg-[#EF5B5B] text-white'
                  : 'bg-[#111111] text-white'
            }`}
          >
            {toast.type === 'success' ? (
              <Check className="w-3.5 h-3.5 stroke-[2.8] shrink-0" />
            ) : toast.type === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Info className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate max-w-[290px]">{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
