import React from 'react';
import { motion } from 'framer-motion';
import { Wallet, CalendarDays, Plus, LineChart, SlidersHorizontal } from 'lucide-react';
import type { TabId } from '../../types';
import { useFundStore } from '../../store/useFundStore';
import { formatDateISO } from '../../utils/finance';
import { SPRING_TACTILE } from './TactileUI';

interface BottomNavProps {
  onOpenQuickAdd: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ onOpenQuickAdd }) => {
  const activeTab = useFundStore((s) => s.activeTab);
  const setActiveTab = useFundStore((s) => s.setActiveTab);
  const plans = useFundStore((s) => s.plans);

  const todayStr = formatDateISO(new Date());
  const duePlansCount = plans.filter(
    (p) => p.active && p.lastCheckInDate !== todayStr && isPlanDueToday(p.frequency, p.dayOfWeek, p.dayOfMonth)
  ).length;

  const renderTab = (
    id: TabId,
    label: string,
    Icon: React.ComponentType<{ className?: string }>,
    badgeCount = 0
  ) => {
    const isActive = activeTab === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setActiveTab(id)}
        className="relative flex flex-col items-center justify-center flex-1 h-12 gap-0.5 rounded-full transition-colors"
      >
        {isActive && (
          <motion.span
            layoutId="nav-active-pill"
            transition={SPRING_TACTILE}
            className="absolute inset-x-1 inset-y-0.5 rounded-full bg-[#111111]/[0.06]"
          />
        )}
        <div className="relative z-10">
          <Icon
            className={`w-[19px] h-[19px] transition-colors ${
              isActive ? 'text-[#111111] stroke-[2.3]' : 'text-[#8A8A86] stroke-[1.9]'
            }`}
          />
          {badgeCount > 0 && (
            <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-[#111111] text-[#C7E96E] text-[9px] font-bold flex items-center justify-center leading-none tabular">
              {badgeCount}
            </span>
          )}
        </div>
        <span
          className={`relative z-10 text-[10px] leading-none transition-colors ${
            isActive ? 'font-bold text-[#111111]' : 'font-medium text-[#8A8A86]'
          }`}
        >
          {label}
        </span>
      </button>
    );
  };

  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 w-full max-w-[392px] px-3 pb-safe pointer-events-none">
      <nav
        className="pointer-events-auto relative flex items-center justify-between gap-1 h-[62px] px-2 rounded-full backdrop-blur-xl bg-white/80 border border-black/[0.04] shadow-[0_8px_32px_rgba(0,0,0,0.08)]"
        aria-label="主导航"
      >
        {renderTab('holdings', '持有', Wallet)}
        {renderTab('profit', '收益', CalendarDays)}

        {/* Center raised 56px obsidian circular + action */}
        <div className="flex items-center justify-center px-1 -mt-5">
          <motion.button
            type="button"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.9 }}
            transition={SPRING_TACTILE}
            onClick={onOpenQuickAdd}
            className="w-[56px] h-[56px] rounded-full bg-[#111111] text-white flex items-center justify-center shadow-[0_10px_24px_rgba(17,17,17,0.28)] border-[3px] border-[#F4F4F2]"
            aria-label="极速定投打卡与导入"
          >
            <Plus className="w-6 h-6 stroke-[2.4]" />
          </motion.button>
        </div>

        {renderTab('market', '行情', LineChart)}
        {renderTab('tools', '工具', SlidersHorizontal, duePlansCount)}
      </nav>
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
