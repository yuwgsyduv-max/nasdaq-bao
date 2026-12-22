import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useFundStore } from './store/useFundStore';
import { BottomNav } from './components/common/BottomNav';
import { Toast } from './components/common/Toast';
import { HoldingsTab } from './components/holdings/HoldingsTab';
import { MarketTab } from './components/market/MarketTab';
import { ProfitTab } from './components/profit/ProfitTab';
import { ToolsTab } from './components/tools/ToolsTab';
import { QuickActionSheet, type QuickActionMode } from './components/holdings/QuickActionSheet';
import { SPRING_TACTILE } from './components/common/TactileUI';

export default function App() {
  const activeTab = useFundStore((s) => s.activeTab);
  const colorScheme = useFundStore((s) => s.settings.colorScheme);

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

  const openQuickAction = (opts: { mode: QuickActionMode; fundCode?: string; accountId?: string }) => {
    setQuickOpts(opts);
    setQuickOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#ECECE9] flex justify-center">
      {/* Desktop centered rounded phone frame (420px), full-screen native on mobile */}
      <main className="relative w-full max-w-[420px] min-h-screen bg-[#F4F4F2] sm:my-4 sm:min-h-[calc(100vh-2rem)] sm:rounded-[36px] sm:border sm:border-black/[0.06] sm:shadow-[0_24px_80px_rgba(17,17,17,0.09)] overflow-x-clip">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ ...SPRING_TACTILE, duration: 0.2 }}
          >
            {activeTab === 'holdings' && <HoldingsTab onOpenQuickAction={openQuickAction} />}
            {activeTab === 'profit' && <ProfitTab />}
            {activeTab === 'market' && <MarketTab onOpenQuickAction={openQuickAction} />}
            {activeTab === 'tools' && <ToolsTab />}
          </motion.div>
        </AnimatePresence>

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
