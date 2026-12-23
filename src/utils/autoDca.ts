import type { AutoInvestPlan } from '../types';
import { formatDateISO, parseLocalDate } from './finance';

/**
 * Built-in China A-share / public-fund statutory market holiday calendar (2025-2027).
 * Saturdays and Sundays are automatically skipped by `isChinaTradingDay`.
 */
export const CHINA_MARKET_HOLIDAYS = new Set<string>([
  // 2025
  '2025-01-01',
  '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31', '2025-02-03', '2025-02-04',
  '2025-04-04',
  '2025-05-01', '2025-05-02', '2025-05-05',
  '2025-06-02',
  '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-06', '2025-10-07', '2025-10-08',
  // 2026
  '2026-01-01', '2026-01-02',
  '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-23',
  '2026-04-06',
  '2026-05-01', '2026-05-04', '2026-05-05',
  '2026-06-19',
  '2026-09-25',
  '2026-10-01', '2026-10-02', '2026-10-05', '2026-10-06', '2026-10-07',
  // 2027
  '2027-01-01',
  '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11',
  '2027-04-05',
  '2027-05-03', '2027-05-04', '2027-05-05',
  '2027-06-09',
  '2027-09-15',
  '2027-10-01', '2027-10-04', '2027-10-05', '2027-10-06', '2027-10-07',
]);

export function isChinaTradingDay(dateStr: string): boolean {
  const d = parseLocalDate(dateStr);
  if (!d) return false;
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  return !CHINA_MARKET_HOLIDAYS.has(dateStr);
}

export function buildAutoDcaIdempotencyKey(planId: string, tradeDate: string): string {
  return `dca_${planId}_${tradeDate}`;
}

function addCalendarDays(dateStr: string, days: number): string {
  const d = parseLocalDate(dateStr);
  if (!d) return dateStr;
  d.setDate(d.getDate() + days);
  return formatDateISO(d);
}

function rollToNextTradingDay(dateStr: string): string {
  let cursor = dateStr;
  for (let i = 0; i < 20; i++) {
    if (isChinaTradingDay(cursor)) return cursor;
    cursor = addCalendarDays(cursor, 1);
  }
  return dateStr;
}

/**
 * Determine whether a given trading day matches a plan's schedule frequency.
 */
export function isPlanScheduledOnTradingDay(plan: AutoInvestPlan, dateStr: string): boolean {
  if (!isChinaTradingDay(dateStr)) return false;
  const d = parseLocalDate(dateStr);
  if (!d) return false;

  if (plan.frequency === 'daily') return true;
  if (plan.frequency === 'weekly') {
    const targetDow = plan.dayOfWeek ?? 1;
    return d.getDay() === targetDow;
  }
  if (plan.frequency === 'biweekly') {
    const targetDow = plan.dayOfWeek ?? 1;
    if (d.getDay() !== targetDow) return false;
    const anchor = parseLocalDate(plan.startDate || dateStr);
    if (!anchor) return true;
    const diffDays = Math.floor((d.getTime() - anchor.getTime()) / 86400000);
    const weeks = Math.floor(diffDays / 7);
    return weeks >= 0 && weeks % 2 === 0;
  }
  if (plan.frequency === 'monthly') {
    const targetDom = Math.min(28, Math.max(1, plan.dayOfMonth ?? 1));
    const scheduled = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(targetDom).padStart(2, '0')}`;
    return rollToNextTradingDay(scheduled) === dateStr;
  }
  return false;
}

/**
 * Enumerate ALL due trading days from `max(startDate, lastExecutedDate + 1 day)` up to `todayStr` (inclusive).
 * Skips weekends & China statutory holidays automatically.
 */
export function getDueAutoDcaDates(plan: AutoInvestPlan, todayStr: string): string[] {
  if (!plan.active) return [];
  const startBase = plan.startDate || todayStr;
  const lastExec = plan.lastExecutedDate || plan.lastCheckInDate;
  let cursor =
    lastExec && lastExec >= startBase
      ? addCalendarDays(lastExec, 1)
      : startBase;

  if (cursor > todayStr) return [];

  const dueDates: string[] = [];
  let guard = 0;
  while (cursor <= todayStr && guard < 400) {
    if (isPlanScheduledOnTradingDay(plan, cursor)) {
      dueDates.push(cursor);
    }
    cursor = addCalendarDays(cursor, 1);
    guard += 1;
  }
  return dueDates;
}

/**
 * Compute the next upcoming trading day this plan will execute after `afterDateStr`.
 */
export function getNextAutoDcaDate(plan: AutoInvestPlan, todayStr: string): string | null {
  if (!plan.active) return null;
  const lastExec = plan.lastExecutedDate || plan.lastCheckInDate;
  const startBase = plan.startDate || todayStr;
  let cursor = lastExec && lastExec >= todayStr
    ? addCalendarDays(lastExec, 1)
    : startBase > todayStr
      ? startBase
      : todayStr;

  for (let i = 0; i < 60; i++) {
    if (isPlanScheduledOnTradingDay(plan, cursor)) return cursor;
    cursor = addCalendarDays(cursor, 1);
  }
  return null;
}

/**
 * Subtract N trading days from a date (useful for default back-dating / tests).
 */
export function subtractTradingDays(dateStr: string, count: number): string {
  let cursor = dateStr;
  let left = count;
  let guard = 0;
  while (left > 0 && guard < 60) {
    cursor = addCalendarDays(cursor, -1);
    if (isChinaTradingDay(cursor)) left -= 1;
    guard += 1;
  }
  return cursor;
}
