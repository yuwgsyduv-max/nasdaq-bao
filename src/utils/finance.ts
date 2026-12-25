import type {
  AssetAllocationItem,
  CashFlow,
  Holding,
  HoldingMetrics,
  MarketSnapshot,
  MarketType,
  NavStatus,
  PortfolioSummary,
  Transaction,
} from '../types';
import {
  getDefaultPositionRatio,
  hasRealTimeEstimateBenchmark,
  MARKET_META,
  MARKET_ORDER,
} from './marketRules';

/**
 * Compute QDII estimated daily change percentage from index move, position ratio, and USD/CNH move.
 * Formula: estPct = (1 + indexPct * positionRatio) * (1 + usdCnhPct) - 1
 */
export function calculateQdiiEstimatedChange(
  indexChangePct: number,
  usdCnhChangePct: number,
  positionRatio = 1
): number {
  if (!Number.isFinite(indexChangePct) || !Number.isFinite(usdCnhChangePct)) {
    return 0;
  }
  const ratio = Number.isFinite(positionRatio) && positionRatio > 0 ? positionRatio : 1;
  return (1 + indexChangePct * ratio) * (1 + usdCnhChangePct) - 1;
}

/**
 * Standard China public-fund OUTER FEE formula (外扣法), keeping high floating-point precision internally:
 * - netAmount = buyAmount / (1 + feeRate)
 * - fee = buyAmount - netAmount
 * - confirmedShares = netAmount / confirmNav
 * (UI formats only for display; never round intermediate values with .toFixed(2)!)
 */
export function calculateBuyOrder(amount: number, confirmNav: number, feeRate: number) {
  const safeAmount = Math.max(0, Number.isFinite(amount) ? amount : 0);
  const safeNav = confirmNav > 0 && Number.isFinite(confirmNav) ? confirmNav : 0;
  const safeFeeRate = Math.min(0.1, Math.max(0, Number.isFinite(feeRate) ? feeRate : 0));

  const netAmount = safeAmount / (1 + safeFeeRate);
  const fee = safeAmount - netAmount;
  const confirmedShares = safeNav > 0 ? netAmount / safeNav : 0;

  return {
    fee,
    netAmount,
    confirmedShares,
  };
}

/**
 * Apply weighted-average cost reduction for a sell transaction (high precision internally).
 */
export function calculateSellOrder(
  currentShares: number,
  currentCostBasis: number,
  sellShares: number,
  sellNav: number,
  feeRate = 0
) {
  const safeCurrentShares = Math.max(0, currentShares);
  const safeSellShares = Math.min(safeCurrentShares, Math.max(0, sellShares));
  const safeNav = sellNav > 0 && Number.isFinite(sellNav) ? sellNav : 0;
  const safeFeeRate = Math.min(0.1, Math.max(0, Number.isFinite(feeRate) ? feeRate : 0));

  const avgCost = safeCurrentShares > 0 ? currentCostBasis / safeCurrentShares : 0;
  const grossProceeds = safeSellShares * safeNav;
  const fee = grossProceeds * safeFeeRate;
  const netProceeds = Math.max(0, grossProceeds - fee);

  const reducedCost = avgCost * safeSellShares;
  const realizedProfit = netProceeds - reducedCost;

  const rawRemainingShares = Math.max(0, safeCurrentShares - safeSellShares);
  const isLiquidated = rawRemainingShares < 0.0001;
  const remainingShares = isLiquidated ? 0 : rawRemainingShares;
  const remainingCostBasis = isLiquidated ? 0 : Math.max(0, currentCostBasis - reducedCost);
  const newAvgCost = isLiquidated ? 0 : remainingCostBasis / remainingShares;

  return {
    sellShares: safeSellShares,
    fee,
    grossProceeds,
    netProceeds,
    reducedCost,
    realizedProfit,
    remainingShares,
    remainingCostBasis,
    newAvgCost,
  };
}

/**
 * Calculate days between a YYYY-MM-DD string and reference date.
 */
export function daysBetween(fromDateStr: string | null, toDate: Date = new Date()): number | null {
  if (!fromDateStr) return null;
  const parts = fromDateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const from = new Date(parts[0], parts[1] - 1, parts[2]);
  const to = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
  const diffMs = to.getTime() - from.getTime();
  return Math.max(0, Math.floor(diffMs / 86400000));
}

/**
 * Resolve the intraday estimated change % for a fund with strict precision rules:
 * 1. Special funds without a matching real-time index (日经225 / 纳指科技 / 标普等权重) -> 0%
 * 2. Strict trade-date check: if indexQuote.quoteDate <= holding.navDate -> 0% (no double counting!)
 * 3. US QDII RMB: (1 + indexPct * positionRatio) * (1 + usdcnhPct) - 1
 *    (default positionRatio: 0.94 ETF feeder, 0.90 ordinary index)
 */
export function calculateHoldingEstimatedChange(
  holding: Pick<Holding, 'fundName' | 'marketType' | 'benchmarkId' | 'trackingBeta' | 'navDate' | 'positionRatio'>,
  market: MarketSnapshot
): number {
  if (!hasRealTimeEstimateBenchmark(holding)) {
    return 0;
  }

  const meta = MARKET_META[holding.marketType] || MARKET_META.a_share;
  const benchId = holding.benchmarkId || meta.defaultBenchmarkId;
  const indexQuote = market.indices?.find((i) => i.id === benchId);

  if (!indexQuote || indexQuote.source === 'unavailable' || indexQuote.price <= 0) {
    return 0;
  }

  // Strict trade-date guard: NEVER double-count a trading day whose official DWJZ is already published!
  if (holding.navDate && indexQuote.quoteDate && indexQuote.quoteDate <= holding.navDate) {
    return 0;
  }

  const positionRatio =
    typeof holding.positionRatio === 'number' && Number.isFinite(holding.positionRatio) && holding.positionRatio > 0
      ? holding.positionRatio
      : getDefaultPositionRatio(holding.fundName, holding.marketType);

  const fxQuote = market.indices?.find((i) => i.id === 'usdcnh');
  const usdCnhPct =
    fxQuote && fxQuote.source !== 'unavailable' && fxQuote.price > 0
      ? fxQuote.changePct
      : Number.isFinite(market.usdCnhChangePct)
        ? market.usdCnhChangePct
        : 0;

  if (holding.marketType === 'qdii_us') {
    return calculateQdiiEstimatedChange(indexQuote.changePct, usdCnhPct, positionRatio);
  }
  if (holding.marketType === 'hk') {
    return calculateQdiiEstimatedChange(indexQuote.changePct, usdCnhPct * 0.45, positionRatio);
  }
  return indexQuote.changePct * positionRatio;
}

/**
 * Compute all derived live valuation metrics for a single holding.
 * - 'official' (default): strictly uses official Eastmoney lsjz DWJZ (`latestNav` / `yesterdayNav`).
 * - 'estimate': applies intraday benchmark change on top of `latestNav` without mutating stored DWJZ.
 */
export function computeHoldingMetrics(
  holding: Holding,
  market: MarketSnapshot,
  transactions: Transaction[],
  valuationMode: 'official' | 'estimate' = 'official'
): HoldingMetrics {
  const safeShares = Math.max(0, Number.isFinite(holding.shares) ? holding.shares : 0);
  const safeCost = Math.max(0, Number.isFinite(holding.costBasis) ? holding.costBasis : 0);
  const yesterdayNav = holding.yesterdayNav > 0 ? holding.yesterdayNav : holding.latestNav || 0;
  const latestNav = holding.latestNav > 0 ? holding.latestNav : yesterdayNav;

  const yesterdayMarketValue = safeShares * yesterdayNav;
  const latestMarketValue = safeShares * latestNav;

  let todayProfit: number;
  let todayProfitPct: number;
  let estimatedNav: number;
  let estimatedChangePct: number;
  let currentMarketValue: number;

  if (valuationMode === 'estimate' && market && Array.isArray(market.indices) && market.indices.length > 0) {
    estimatedChangePct = calculateHoldingEstimatedChange(holding, market);
    estimatedNav = latestNav * (1 + estimatedChangePct);
    todayProfit = latestMarketValue * estimatedChangePct;
    todayProfitPct = estimatedChangePct;
    currentMarketValue = safeShares * estimatedNav;
  } else {
    // Official DWJZ mode: strictly exclude newly confirmed shares whose targetNavDate === holding.navDate
    let newlyConfirmedOnNavDate = 0;
    if (holding.navDate) {
      for (const t of transactions) {
        if (
          t.holdingId === holding.id &&
          t.status === 'confirmed' &&
          (t.type === 'buy' || t.type === 'dca') &&
          (t.targetNavDate || t.date) === holding.navDate &&
          Number.isFinite(t.shares) &&
          t.shares > 0
        ) {
          newlyConfirmedOnNavDate += t.shares;
        }
      }
    }
    const profitEligibleShares = Math.max(0, safeShares - newlyConfirmedOnNavDate);
    todayProfit = profitEligibleShares * (latestNav - yesterdayNav);
    todayProfitPct = profitEligibleShares > 0 && yesterdayNav > 0 ? (latestNav - yesterdayNav) / yesterdayNav : 0;
    estimatedNav = latestNav;
    estimatedChangePct = todayProfitPct;
    currentMarketValue = latestMarketValue;
  }

  // Sum pending (in-transit T+1/T+2) buy amounts for this holding
  const pendingTxs = transactions.filter(
    (t) => t.holdingId === holding.id && t.status === 'pending' && (t.type === 'buy' || t.type === 'dca')
  );
  const pendingAmount = pendingTxs.reduce((acc, t) => acc + Math.max(0, t.amount), 0);
  const pendingSharesEst = estimatedNav > 0 ? pendingAmount / estimatedNav : 0;

  const holdingProfit = currentMarketValue - safeCost;
  const holdingProfitPct = safeCost > 0 ? holdingProfit / safeCost : 0;
  const totalProfit = holdingProfit + (Number.isFinite(holding.realizedProfit) ? holding.realizedProfit : 0);

  return {
    yesterdayMarketValue,
    latestMarketValue,
    estimatedNav,
    estimatedChangePct,
    todayProfit,
    todayProfitPct,
    currentMarketValue,
    pendingAmount,
    pendingSharesEst,
    holdingProfit,
    holdingProfitPct,
    totalProfit,
    daysSinceLastDca: daysBetween(holding.lastDcaDate),
  };
}

/**
 * Aggregate metrics across a list of holdings (all accounts or filtered account).
 */
export function computePortfolioSummary(
  holdings: Holding[],
  market: MarketSnapshot,
  transactions: Transaction[],
  terminalDate: Date = new Date(),
  valuationMode: 'official' | 'estimate' = 'official'
): PortfolioSummary {
  let confirmedMarketValue = 0;
  let pendingAmount = 0;
  let totalCostBasis = 0;
  let yesterdayTotalMv = 0;
  let todayProfit = 0;
  let realizedProfit = 0;
  let allUpdated = holdings.length > 0;

  const groupValueMap = new Map<MarketType, { value: number; count: number }>();

  for (const h of holdings) {
    const m = computeHoldingMetrics(h, market, transactions, valuationMode);
    const mt: MarketType = h.marketType || 'a_share';
    confirmedMarketValue += m.currentMarketValue;
    pendingAmount += m.pendingAmount;
    totalCostBasis += Math.max(0, h.costBasis);
    yesterdayTotalMv += m.yesterdayMarketValue;
    todayProfit += m.todayProfit;
    realizedProfit += Number.isFinite(h.realizedProfit) ? h.realizedProfit : 0;
    if (h.navStatus !== 'updated') {
      allUpdated = false;
    }

    const prev = groupValueMap.get(mt) || { value: 0, count: 0 };
    groupValueMap.set(mt, {
      value: prev.value + m.currentMarketValue + m.pendingAmount,
      count: prev.count + 1,
    });
  }

  const totalAsset = confirmedMarketValue + pendingAmount;
  const holdingProfit = confirmedMarketValue - totalCostBasis;
  const holdingProfitPct = totalCostBasis > 0 ? holdingProfit / totalCostBasis : 0;
  const todayProfitPct = yesterdayTotalMv > 0 ? todayProfit / yesterdayTotalMv : 0;
  const totalProfit = holdingProfit + realizedProfit;
  const status: NavStatus = allUpdated ? 'updated' : 'estimated';

  const allocation: AssetAllocationItem[] = MARKET_ORDER
    .map((mt) => {
      const entry = groupValueMap.get(mt);
      if (!entry || entry.value <= 0) return null;
      const meta = MARKET_META[mt];
      return {
        marketType: mt,
        label: meta.label,
        color: meta.color,
        value: roundTo(entry.value, 2),
        pct: totalAsset > 0 ? entry.value / totalAsset : 0,
        count: entry.count,
      };
    })
    .filter((item): item is AssetAllocationItem => item !== null)
    .sort((a, b) => b.value - a.value);

  // Compute XIRR from transactions belonging to these holdings
  const holdingIds = new Set(holdings.map((h) => h.id));
  const relevantTxs = transactions.filter((t) => holdingIds.has(t.holdingId) && t.type !== 'adjust');

  const cashFlows: CashFlow[] = [];
  let netPrincipal = 0;

  for (const tx of relevantTxs) {
    const d = parseLocalDate(tx.date);
    if (!d) continue;
    if (tx.type === 'buy' || tx.type === 'dca' || tx.type === 'init') {
      if (tx.amount > 0) {
        cashFlows.push({ date: d, amount: -tx.amount });
        netPrincipal += tx.amount;
      }
    } else if (tx.type === 'sell') {
      if (tx.amount > 0) {
        cashFlows.push({ date: d, amount: tx.amount });
        netPrincipal -= tx.amount;
      }
    }
  }

  if (totalAsset > 0) {
    cashFlows.push({ date: terminalDate, amount: totalAsset });
  }

  const xirr = calculateXIRR(cashFlows);

  return {
    totalAsset,
    confirmedMarketValue,
    pendingAmount,
    totalCostBasis,
    totalPrincipal: Math.max(0, netPrincipal),
    todayProfit,
    todayProfitPct,
    holdingProfit,
    holdingProfitPct,
    realizedProfit,
    totalProfit,
    xirr,
    status,
    allocation,
  };
}

/**
 * Calculate XIRR (extended internal rate of return) using Newton-Raphson with safe guards
 * and bisection fallback if Newton diverges.
 * Returns annualized decimal rate (e.g., 0.185 = 18.5%), or null when insufficient/divergent.
 */
export function calculateXIRR(cashFlows: CashFlow[], guess = 0.12): number | null {
  const valid = cashFlows.filter(
    (cf) => cf.date instanceof Date && !Number.isNaN(cf.date.getTime()) && Number.isFinite(cf.amount) && cf.amount !== 0
  );

  if (valid.length < 2) return null;

  const hasPositive = valid.some((cf) => cf.amount > 0);
  const hasNegative = valid.some((cf) => cf.amount < 0);
  if (!hasPositive || !hasNegative) return null;

  valid.sort((a, b) => a.date.getTime() - b.date.getTime());
  const t0 = valid[0].date.getTime();
  const totalDays = (valid[valid.length - 1].date.getTime() - t0) / 86400000;
  // Too short a horizon produces wildly misleading annualized returns
  if (totalDays < 7) return null;

  const years = valid.map((cf) => (cf.date.getTime() - t0) / (86400000 * 365));

  const npv = (rate: number): number => {
    let sum = 0;
    for (let i = 0; i < valid.length; i++) {
      const denom = Math.pow(1 + rate, years[i]);
      if (!Number.isFinite(denom) || denom === 0) return Number.NaN;
      sum += valid[i].amount / denom;
    }
    return sum;
  };

  const dNpv = (rate: number): number => {
    let sum = 0;
    for (let i = 0; i < valid.length; i++) {
      const denom = Math.pow(1 + rate, years[i] + 1);
      if (!Number.isFinite(denom) || denom === 0) return Number.NaN;
      sum -= (years[i] * valid[i].amount) / denom;
    }
    return sum;
  };

  // Phase 1: Newton-Raphson iterations
  let rate = guess;
  for (let i = 0; i < 60; i++) {
    if (rate <= -0.9999 || rate > 20 || !Number.isFinite(rate)) break;
    const f = npv(rate);
    const df = dNpv(rate);
    if (!Number.isFinite(f) || !Number.isFinite(df) || Math.abs(df) < 1e-12) break;
    const nextRate = rate - f / df;
    if (Math.abs(nextRate - rate) < 1e-7) {
      if (Number.isFinite(nextRate) && nextRate > -0.99 && nextRate < 10) {
        return nextRate;
      }
      break;
    }
    rate = nextRate;
  }

  // Phase 2: Bisection fallback across realistic annualized return bounds [-0.95, 5.0]
  let low = -0.95;
  let high = 5.0;
  let fLow = npv(low);
  const fHigh = npv(high);
  if (!Number.isFinite(fLow) || !Number.isFinite(fHigh) || fLow * fHigh > 0) {
    return null;
  }

  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2;
    const fMid = npv(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < 1e-6 || high - low < 1e-7) {
      return mid;
    }
    if (fLow * fMid <= 0) {
      high = mid;
    } else {
      low = mid;
      fLow = fMid;
    }
  }

  return null;
}

/**
 * Calculator: Average down / top-up cost dilution calculator.
 */
export function calculateTopUpProjection(params: {
  currentShares: number;
  currentAvgCost: number;
  currentNav: number;
  addAmount?: number;
  targetAvgCost?: number;
  feeRate?: number;
}) {
  const { currentShares, currentAvgCost, currentNav, feeRate = 0.0012 } = params;
  const safeNav = Math.max(0.0001, currentNav);
  const safeShares = Math.max(0, currentShares);
  const safeOldCost = safeShares * Math.max(0, currentAvgCost);
  const safeFeeRate = Math.min(0.1, Math.max(0, Number.isFinite(feeRate) ? feeRate : 0));
  const effectiveUnitPrice = safeNav * (1 + safeFeeRate);

  if (typeof params.targetAvgCost === 'number' && params.targetAvgCost > 0) {
    const target = params.targetAvgCost;
    // Outer-fee reachability guard: must have effectiveUnitPrice < target < currentAvgCost
    if (
      safeShares <= 0 ||
      currentAvgCost <= effectiveUnitPrice ||
      target <= effectiveUnitPrice ||
      target >= currentAvgCost
    ) {
      return null;
    }
    // Outer-fee equation:
    // (oldCost + A) / (oldShares + A / ((1 + feeRate) * nav)) = target
    // A * (target / ((1 + feeRate) * nav) - 1) = oldCost - target * oldShares
    const factor = target / ((1 + safeFeeRate) * safeNav) - 1;
    const rhs = safeOldCost - target * safeShares;
    if (factor <= 1e-8 || rhs <= 0) return null;
    const requiredAmount = rhs / factor;
    if (!Number.isFinite(requiredAmount) || requiredAmount <= 0) {
      return null;
    }
    const addedShares = requiredAmount / ((1 + safeFeeRate) * safeNav);
    const newShares = safeShares + addedShares;
    const newCostBasis = safeOldCost + requiredAmount;
    const newAvgCost = newCostBasis / newShares;
    const newReturnPct = (safeNav - newAvgCost) / newAvgCost;
    return {
      addAmount: roundTo(requiredAmount, 2),
      addedShares: roundTo(addedShares, 4),
      newShares: roundTo(newShares, 4),
      newAvgCost: roundTo(newAvgCost, 4),
      newReturnPct,
    };
  }

  const addAmount = Math.max(0, params.addAmount ?? 0);
  const addedShares = addAmount / ((1 + safeFeeRate) * safeNav);
  const newShares = safeShares + addedShares;
  const newCostBasis = safeOldCost + addAmount;
  const newAvgCost = newShares > 0 ? newCostBasis / newShares : 0;
  const newReturnPct = newAvgCost > 0 ? (safeNav - newAvgCost) / newAvgCost : 0;

  return {
    addAmount: roundTo(addAmount, 2),
    addedShares: roundTo(addedShares, 4),
    newShares: roundTo(newShares, 4),
    newAvgCost: roundTo(newAvgCost, 4),
    newReturnPct,
  };
}

/**
 * Calculator: Required rebound % to break even from a given loss %.
 * Input lossPct as positive percentage number (e.g., 15 means -15% loss).
 */
export function calculateBreakEvenGain(lossPctAbs: number): number | null {
  if (!Number.isFinite(lossPctAbs) || lossPctAbs <= 0) return 0;
  const loss = lossPctAbs / 100;
  if (loss >= 1 || lossPctAbs >= 99.9) return null;
  return (loss / (1 - loss)) * 100;
}

/**
 * Calculator: Long-term SIP (DCA) compound projection.
 */
export function calculateDcaCompound(params: {
  amountPerPeriod: number;
  periodsPerYear: number;
  expectedAnnualReturnPct: number; // e.g. 12 for 12%
  years: number;
}) {
  const { amountPerPeriod, periodsPerYear, expectedAnnualReturnPct, years } = params;
  const safeAmt = Math.max(0, amountPerPeriod);
  const n = Math.max(1, periodsPerYear);
  const totalPeriods = Math.max(1, Math.round(years * n));
  const r = expectedAnnualReturnPct / 100 / n;

  const totalPrincipal = safeAmt * totalPeriods;
  let futureValue = totalPrincipal;
  if (Math.abs(r) > 1e-8) {
    futureValue = safeAmt * ((Math.pow(1 + r, totalPeriods) - 1) / r) * (1 + r);
  }

  const series: Array<{ year: number; principal: number; value: number }> = [];
  for (let y = 1; y <= Math.max(1, Math.round(years)); y++) {
    const p = y * n;
    const prin = safeAmt * p;
    const fv = Math.abs(r) > 1e-8 ? safeAmt * ((Math.pow(1 + r, p) - 1) / r) * (1 + r) : prin;
    series.push({
      year: y,
      principal: Math.round(prin),
      value: Math.round(fv),
    });
  }

  return {
    totalPrincipal: roundTo(totalPrincipal, 2),
    futureValue: roundTo(futureValue, 2),
    totalProfit: roundTo(futureValue - totalPrincipal, 2),
    multiple: totalPrincipal > 0 ? futureValue / totalPrincipal : 1,
    series,
  };
}

export function roundTo(value: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function parseLocalDate(dateStr: string): Date | null {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

export function formatDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface ModifiedDietzCashFlow {
  date: string; // YYYY-MM-DD
  amount: number; // + for buy/inflow, - for sell/outflow
}

/**
 * Modified Dietz time-weighted return rate for a period (prevents distortion from large mid-month buys/sells):
 *   R = periodProfit / (startValue + sum(weight_i * cashFlow_i))
 * where weight_i = (totalDays - dayOffset_i) / totalDays, clamped to [0, 1].
 */
export function calculateModifiedDietz(params: {
  startValue: number;
  periodProfit: number;
  startDate: string;
  endDate: string;
  cashFlows: ModifiedDietzCashFlow[];
}): number | null {
  const start = parseLocalDate(params.startDate);
  const end = parseLocalDate(params.endDate);
  if (!start || !end) return null;
  const totalDays = Math.max(1, (end.getTime() - start.getTime()) / 86400000);

  let weightedFlows = 0;
  for (const cf of params.cashFlows) {
    const d = parseLocalDate(cf.date);
    if (!d) continue;
    const offset = (d.getTime() - start.getTime()) / 86400000;
    if (offset < 0 || offset > totalDays) continue;
    const weight = Math.max(0, Math.min(1, (totalDays - offset) / totalDays));
    weightedFlows += weight * cf.amount;
  }

  const denominator = params.startValue + weightedFlows;
  if (!Number.isFinite(denominator) || denominator <= 0.01) return null;
  return params.periodProfit / denominator;
}

export interface NavHistoryPointLite {
  date: string; // YYYY-MM-DD (FSRQ)
  nav: number;  // DWJZ
}

/**
 * Build real DailyHistoryRecord[] from holdings, confirmed transactions, and Eastmoney lsjz DWJZ history.
 * Strictly computes:
 *   dailyProfit(t) = sharesAtStartOfDay(t) * (dwjz(t) - dwjz(t-1))
 * Newly confirmed T-day buys only contribute starting T+1 (strictly tx.date < tDate)!
 * If a holding only has a single `init` tx (e.g. just imported from screenshot today),
 * we backfill reference daily profits across its available lsjz history using current shares
 * so the calendar shows real historical volatility instead of all zeros.
 */
export function buildDailyProfitCalendar(params: {
  holdings: Holding[];
  transactions: Transaction[];
  navHistoryByCode: Record<string, NavHistoryPointLite[]>;
  calendarDateMode?: 'fsrq' | 'update';
}): import('../types').DailyHistoryRecord[] {
  const mode = params.calendarDateMode || 'fsrq';

  const nextTradingDay = (dateStr: string): string => {
    const d = parseLocalDate(dateStr);
    if (!d) return dateStr;
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    while (next.getDay() === 0 || next.getDay() === 6) {
      next.setDate(next.getDate() + 1);
    }
    return formatDateISO(next);
  };

  const dayBuckets = new Map<
    string,
    {
      dailyProfit: number;
      totalMarketValue: number;
      totalPrincipal: number;
      breakdowns: import('../types').DailyFundBreakdown[];
    }
  >();

  for (const h of params.holdings) {
    const confirmedTxs = params.transactions
      .filter((t) => t.holdingId === h.id && t.status === 'confirmed')
      .sort((a, b) => a.date.localeCompare(b.date));

    if (h.shares <= 0 && confirmedTxs.length === 0) continue;

    const rawPts = params.navHistoryByCode[h.fundCode] || [];
    if (rawPts.length < 2) continue;

    const pts = [...rawPts].filter((p) => p.nav > 0).sort((a, b) => a.date.localeCompare(b.date));
    if (pts.length < 2) continue;

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const tDate = curr.date;

      // Reconstruct sharesAtStart(tDate) backward from current holding shares:
      // - `init` represents pre-existing baseline holdings (never subtracted for prior days)
      // - `buy` / `dca` / `dividend_reinvest` on `tx.date >= tDate` were NOT yet held at start of `tDate` -> subtract
      // - `sell` on `tx.date >= tDate` WERE still held at start of `tDate` -> add back
      let sharesAtStart = Math.max(0, h.shares);
      let principalAtStart = Math.max(0, h.costBasis);

      for (const tx of confirmedTxs) {
        if (tx.date >= tDate) {
          if (tx.type === 'sell') {
            sharesAtStart += Math.abs(tx.shares);
            principalAtStart += Math.abs(tx.amount);
          } else if (tx.type === 'dividend_reinvest') {
            sharesAtStart -= Math.abs(tx.shares);
          } else if (tx.type === 'buy' || tx.type === 'dca') {
            sharesAtStart -= Math.abs(tx.shares);
            principalAtStart -= Math.abs(tx.amount);
          }
        }
      }
      sharesAtStart = Math.max(0, sharesAtStart);
      principalAtStart = Math.max(0, principalAtStart);

      if (sharesAtStart <= 0.0001) continue;

      const profit = sharesAtStart * (curr.nav - prev.nav);
      const changePct = prev.nav > 0 ? (curr.nav - prev.nav) / prev.nav : 0;
      const mv = sharesAtStart * curr.nav;

      const isQdii = h.marketType === 'qdii_us' || h.marketType === 'qdii_global' || h.marketType === 'hk';
      const displayDate = mode === 'update' && isQdii ? nextTradingDay(tDate) : tDate;

      const bucket = dayBuckets.get(displayDate) || {
        dailyProfit: 0,
        totalMarketValue: 0,
        totalPrincipal: 0,
        breakdowns: [],
      };
      bucket.dailyProfit += profit;
      bucket.totalMarketValue += mv;
      bucket.totalPrincipal += principalAtStart;
      bucket.breakdowns.push({
        holdingId: h.id,
        fundCode: h.fundCode,
        fundName: h.fundName,
        accountId: h.accountId,
        marketType: h.marketType,
        profit,
        changePct,
      });
      dayBuckets.set(displayDate, bucket);
    }
  }

  return Array.from(dayBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, b]) => {
      const prevMv = b.totalMarketValue - b.dailyProfit;
      const dailyReturnPct = prevMv > 0 ? b.dailyProfit / prevMv : 0;
      b.breakdowns.sort((x, y) => Math.abs(y.profit) - Math.abs(x.profit));
      return {
        date,
        ndxPrice: 0,
        ndxChangePct: 0,
        usdCnhChangePct: 0,
        totalPrincipal: b.totalPrincipal,
        totalMarketValue: b.totalMarketValue,
        dailyProfit: b.dailyProfit,
        dailyReturnPct,
        status: 'updated' as NavStatus,
        breakdowns: b.breakdowns,
      };
    });
}
