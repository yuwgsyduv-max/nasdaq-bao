import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useFundStore } from './store/useFundStore';
import { BottomNav, TAB_ORDER } from './components/common/BottomNav';
import { Toast } from './components/common/Toast';
import { HoldingsTab } from './components/holdings/HoldingsTab';
import { MarketTab } from './components/market/MarketTab';
import { ProfitTab } from './components/profit/ProfitTab';
import { ToolsTab } from './components/tools/ToolsTab';
import { QuickActionSheet, type QuickActionMode } from './components/holdings/QuickActionSheet';

const SLIDE_VARIANTS = {
  enter: (direction: number) => ({
    x: direction >= 0 ? 18 : -18,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (direction: number) => ({
    x: direction >= 0 ? -14 : 14,
    opacity: 0,
  }),
};

const PAGE_SPRING = {
  duration: 0.14,
  ease: [0.22, 1, 0.36, 1] as const,
};

export default function App() {
  const activeTab = useFundStore((s) => s.activeTab);
  const colorScheme = useFundStore((s) => s.settings.colorScheme);

  const prevTabIndexRef = useRef(TAB_ORDER.indexOf(activeTab));
  const currentTabIndex = TAB_ORDER.indexOf(activeTab);
  const direction = currentTabIndex >= prevTabIndexRef.current ? 1 : -1;
  useEffect(() => {
    prevTabIndexRef.current = currentTabIndex;
  }, [currentTabIndex]);

  const [quickOpen, setQuickOpen] = useState(false);
  const [quickOpts, setQuickOpts] = useState<{
    mode: QuickActionMode;
    fundCode?: string;
    accountId?: string;
  }>({ mode: 'buy' });

  // Sync color scheme class (default warm domestic coral-up / forest-down; toggle for overseas avocado-up)
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark');
    if (colorScheme === 'us') root.classList.add('color-us');
    else root.classList.remove('color-us');
  }, [colorScheme]);

  // Immediately pull real live quotes & official lsjz fund NAVs on boot,
  // auto-refresh silently every 60s while visible, and refresh when returning from background.
  useEffect(() => {
    let lastTrigger = Date.now();
    void useFundStore.getState().refreshValuation();

    const triggerSilentRefresh = (minGapMs: number) => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastTrigger < minGapMs) return;
      lastTrigger = now;
      void useFundStore.getState().refreshValuation({ silent: true });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerSilentRefresh(10_000);
      }
    };

    const intervalId = window.setInterval(() => {
      triggerSilentRefresh(55_000);
    }, 60_000);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const swipeRef = useRef<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false });

  const isSwipeBlockedTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(
      target.closest(
        'input, textarea, select, [data-no-swipe], .overflow-x-auto, .no-scrollbar, .recharts-wrapper, canvas, nav'
      )
    );
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (quickOpen || e.touches.length !== 1 || isSwipeBlockedTarget(e.target)) {
      swipeRef.current.active = false;
      return;
    }
    const t = e.touches[0];
    swipeRef.current = { x: t.clientX, y: t.clientY, active: true };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    if (!swipeRef.current.active || e.changedTouches.length !== 1) return;
    swipeRef.current.active = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - swipeRef.current.x;
    const dy = t.clientY - swipeRef.current.y;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    const idx = TAB_ORDER.indexOf(activeTab);
    if (dx < 0 && idx < TAB_ORDER.length - 1) {
      useFundStore.getState().setActiveTab(TAB_ORDER[idx + 1]);
    } else if (dx > 0 && idx > 0) {
      useFundStore.getState().setActiveTab(TAB_ORDER[idx - 1]);
    }
  };

  const openQuickAction = (opts: { mode: QuickActionMode; fundCode?: string; accountId?: string }) => {
    setQuickOpts(opts);
    setQuickOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#ECECE9] flex justify-center">
      {/* Desktop centered rounded phone frame (420px), full-screen native on mobile */}
      <main
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="relative w-full max-w-[420px] min-h-screen bg-[#F4F4F2] sm:my-4 sm:min-h-[calc(100vh-2rem)] sm:rounded-[36px] sm:border sm:border-black/[0.06] sm:shadow-[0_24px_80px_rgba(17,17,17,0.09)] overflow-x-clip"
      >
        <AnimatePresence mode="wait" custom={direction} initial={false}>
          <motion.div
            key={activeTab}
            custom={direction}
            variants={SLIDE_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            transition={PAGE_SPRING}
            className="will-change-transform"
          >
            {activeTab === 'holdings' && <HoldingsTab onOpenQuickAction={openQuickAction} />}
            {activeTab === 'profit' && <ProfitTab />}
            {activeTab === 'market' && <MarketTab onOpenQuickAction={openQuickAction} />}
            {activeTab === 'tools' && <ToolsTab />}
          </motion.div>
        </AnimatePresence>

        {/* Fixed top safe-area frosted mask so scrolling content clears system status bar / punch-hole */}
        <div
          aria-hidden="true"
          style={{ height: 'calc(max(env(safe-area-inset-top, 0px), 28px) + 8px)' }}
          className="pointer-events-none fixed top-0 left-1/2 -translate-x-1/2 z-20 w-full max-w-[420px] bg-gradient-to-b from-[#F4F4F2]/95 via-[#F4F4F2]/78 to-transparent backdrop-blur-md"
        />

        {/* Subtle bottom edge feather so cards fade softly beneath the Liquid Glass capsule */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed bottom-0 left-1/2 -translate-x-1/2 z-20 w-full max-w-[420px] h-24 bg-gradient-to-t from-[#F4F4F2]/75 via-[#F4F4F2]/25 to-transparent"
        />

        <BottomNav onOpenQuickAdd={() => openQuickAction({ mode: 'buy' })} />
      </main>

      <QuickActionSheet
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        initialMode={quickOpts.mode}
        defaultFundCode={quickOpts.fundCode}
        defaultAccountId={quickOpts.accountId}
      />

      <Toast />
    </div>
  );
}
