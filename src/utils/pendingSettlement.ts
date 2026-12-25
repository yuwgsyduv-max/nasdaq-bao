import type { Holding, Transaction } from '../types';
import { calculateBuyOrder } from './finance';

export interface NavPointLite {
  date: string; // YYYY-MM-DD (FSRQ)
  nav: number;  // DWJZ
}

export interface SettlementResult {
  holdings: Holding[];
  transactions: Transaction[];
  settledCount: number;
  settledFundNames: string[];
  needsReviewCount: number;
}

/**
 * Find the next valid NAV point strictly after `targetDate` (for holiday fallback confirmation).
 */
export function getNextValidNavPoint(
  pts: NavPointLite[] | undefined,
  targetDate: string
): NavPointLite | null {
  if (!pts || pts.length === 0) return null;
  const sorted = [...pts].filter((p) => p.nav > 0 && p.date).sort((a, b) => a.date.localeCompare(b.date));
  return sorted.find((p) => p.date > targetDate) || null;
}

/**
 * Unified idempotent pending buy-order settlement engine (covers BOTH manual buys & auto-DCA):
 * - NEVER blindly settles using latest DWJZ!
 * - Strictly looks up `FSRQ === tx.targetNavDate` in `navHistoryByCode[tx.fundCode]`:
 *   1. Exact match -> outer-fee shares, atomic holding update, status='confirmed', settledBy='auto'.
 *   2. `latestLsjzDate < targetNavDate` -> stays `pending`.
 *   3. `latestLsjzDate > targetNavDate` AND missing `targetNavDate` (e.g. overseas market holiday)
 *      -> marks `needsReview: true` with `reviewReason: '该日无净值/可能休市'`, NEVER auto-settles with wrong date!
 */
export function settlePendingBuyOrdersPure(params: {
  holdings: Holding[];
  transactions: Transaction[];
  navHistoryByCode: Record<string, NavPointLite[]>;
}): SettlementResult {
  const { holdings, transactions, navHistoryByCode } = params;
  const nextTransactions = transactions.map((t) => ({ ...t }));
  const pendingAddsByHolding = new Map<string, { addedShares: number; addedCost: number }>();

  let settledCount = 0;
  let needsReviewCount = 0;
  const settledNamesSet = new Set<string>();

  for (let i = 0; i < nextTransactions.length; i++) {
    const tx = nextTransactions[i];
    if (tx.status !== 'pending' || (tx.type !== 'buy' && tx.type !== 'dca')) continue;
    if (tx.autoConfirm === false) continue;
    if (tx.needsReview) continue;

    const rawPts = navHistoryByCode[tx.fundCode];
    if (!rawPts || rawPts.length === 0) continue;

    const pts = [...rawPts]
      .filter((p) => p.nav > 0 && Boolean(p.date))
      .sort((a, b) => a.date.localeCompare(b.date));
    if (pts.length === 0) continue;

    const targetDate = tx.targetNavDate || tx.date;
    if (!targetDate) continue;

    const exactMatch = pts.find((p) => p.date === targetDate);
    if (exactMatch) {
      const { fee, confirmedShares } = calculateBuyOrder(tx.amount, exactMatch.nav, tx.feeRate);
      nextTransactions[i] = {
        ...tx,
        status: 'confirmed',
        confirmDate: exactMatch.date,
        nav: exactMatch.nav,
        fee,
        shares: confirmedShares,
        settledBy: 'auto',
        needsReview: false,
        reviewReason: undefined,
        note: `${tx.note ? tx.note + ' · ' : ''}官方${exactMatch.date}自动确认`,
      };

      const prev = pendingAddsByHolding.get(tx.holdingId) || { addedShares: 0, addedCost: 0 };
      pendingAddsByHolding.set(tx.holdingId, {
        addedShares: prev.addedShares + confirmedShares,
        addedCost: prev.addedCost + tx.amount,
      });

      settledCount += 1;
      settledNamesSet.add(tx.fundName);
      continue;
    }

    const latestLsjzDate = pts[pts.length - 1].date;
    const earliestLsjzDate = pts[0].date;

    // Only flag missing date if `lsjz` has moved past `targetDate` AND `targetDate` falls inside (or at least 2 points are after it)
    if (latestLsjzDate > targetDate && (targetDate >= earliestLsjzDate || pts.length >= 3)) {
      nextTransactions[i] = {
        ...tx,
        needsReview: true,
        reviewReason: '该日无净值/可能休市',
      };
      needsReviewCount += 1;
    }
  }

  const nextHoldings = holdings.map((h) => {
    const add = pendingAddsByHolding.get(h.id);
    if (!add) return h;
    const nextShares = h.shares + add.addedShares;
    const nextCostBasis = h.costBasis + add.addedCost;
    return {
      ...h,
      shares: nextShares,
      costBasis: nextCostBasis,
      avgCost: nextShares > 0 ? nextCostBasis / nextShares : h.avgCost,
    };
  });

  return {
    holdings: nextHoldings,
    transactions: nextTransactions,
    settledCount,
    settledFundNames: Array.from(settledNamesSet),
    needsReviewCount,
  };
}
