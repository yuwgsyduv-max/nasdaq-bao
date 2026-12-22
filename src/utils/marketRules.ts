import type { CoreIndexQuote, MarketTabFilter, MarketType } from '../types';
import { formatDateISO } from './finance';

export interface MarketMeta {
  type: MarketType;
  label: string;
  shortLabel: string;
  color: string;
  softBg: string;
  inkColor: string;
  confirmRuleText: string; // e.g., 'T日确认' | 'T+1确认'
  confirmLagDays: number; // trading days lag for NAV confirmation
  defaultBenchmarkId: CoreIndexQuote['id'];
  usesFx: boolean;
  defaultFeeRate: number;
}

export const MARKET_META: Record<MarketType, MarketMeta> = {
  qdii_us: {
    type: 'qdii_us',
    label: '美股/QDII',
    shortLabel: '美股',
    color: '#111111',
    softBg: '#ECECE9',
    inkColor: '#111111',
    confirmRuleText: 'T+1日净值确认',
    confirmLagDays: 1,
    defaultBenchmarkId: 'ndx',
    usesFx: true,
    defaultFeeRate: 0.0012,
  },
  qdii_global: {
    type: 'qdii_global',
    label: '海外/全球QDII',
    shortLabel: '全球',
    color: '#7C5CFF',
    softBg: '#F0ECFF',
    inkColor: '#4A2FC7',
    confirmRuleText: 'T+1日净值确认',
    confirmLagDays: 1,
    defaultBenchmarkId: 'ndx',
    usesFx: true,
    defaultFeeRate: 0.0012,
  },
  a_share: {
    type: 'a_share',
    label: 'A股',
    shortLabel: 'A股',
    color: '#EF5B5B',
    softBg: '#FCE8E8',
    inkColor: '#9E2A2B',
    confirmRuleText: 'T日净值确认',
    confirmLagDays: 0,
    defaultBenchmarkId: 'csi300',
    usesFx: false,
    defaultFeeRate: 0.001,
  },
  hk: {
    type: 'hk',
    label: '港股',
    shortLabel: '港股',
    color: '#5B6CFF',
    softBg: '#ECEFFE',
    inkColor: '#2B3AA8',
    confirmRuleText: 'T+1日净值确认',
    confirmLagDays: 1,
    defaultBenchmarkId: 'hstech',
    usesFx: true,
    defaultFeeRate: 0.0012,
  },
  gold: {
    type: 'gold',
    label: '黄金',
    shortLabel: '黄金',
    color: '#D49A18',
    softBg: '#FCE89C',
    inkColor: '#5C4406',
    confirmRuleText: 'T日净值确认',
    confirmLagDays: 0,
    defaultBenchmarkId: 'au9999',
    usesFx: false,
    defaultFeeRate: 0,
  },
  bond: {
    type: 'bond',
    label: '债券',
    shortLabel: '债券',
    color: '#2E9E5B',
    softBg: '#E6F5EC',
    inkColor: '#1B683A',
    confirmRuleText: 'T日净值确认',
    confirmLagDays: 0,
    defaultBenchmarkId: 'bond',
    usesFx: false,
    defaultFeeRate: 0,
  },
};

export const MARKET_ORDER: MarketType[] = ['qdii_us', 'qdii_global', 'a_share', 'hk', 'gold', 'bond'];

export const MARKET_TAB_FILTERS: Array<{ id: MarketTabFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'qdii_us', label: '美股/QDII' },
  { id: 'a_share', label: 'A股' },
  { id: 'hk', label: '港股' },
  { id: 'gold_bond', label: '黄金/债券' },
];

export function matchesMarketTabFilter(marketType: MarketType, filter: MarketTabFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'qdii_us') return marketType === 'qdii_us' || marketType === 'qdii_global';
  if (filter === 'gold_bond') return marketType === 'gold' || marketType === 'bond';
  return marketType === filter;
}

/**
 * Infer marketType from a fund name or category string.
 * Non-US overseas funds (日经, 印度, 越南, 德国, 法国, 欧洲, 全球, 亚太) map to `qdii_global`.
 */
export function inferMarketType(fundName: string, code = ''): MarketType {
  const n = fundName.toLowerCase();
  if (/黄金|金etf|au99|白银|商品/.test(n)) return 'gold';
  if (/债|纯债|短债|利率|国债|信用|政金|同业存单|货币/.test(n)) return 'bond';
  if (/恒生|港股|h股|香港|科技etf.*港|中概/.test(n)) return 'hk';
  // Strictly check non-US global/overseas keywords BEFORE generic QDII
  if (/日经|日本|东证|印度|越南|德国|法国|欧洲|全球|亚太|东南亚|巴西|新兴市场|海外/.test(n)) {
    return 'qdii_global';
  }
  if (/纳斯达克|纳指|标普|美股|道琼斯|美国|费城半导体|qdii/.test(n)) return 'qdii_us';
  // Common well-known codes fallback
  if (['270042', '006479', '040046', '161130', '050025', '000834', '513100', '159941', '017436', '017437', '161125', '513500'].includes(code)) {
    return 'qdii_us';
  }
  if (['002610', '002611', '000216', '000217', '518880'].includes(code)) return 'gold';
  if (['270048', '000198', '006075', '511260'].includes(code)) return 'bond';
  if (['013402', '013403', '000071', '513180'].includes(code)) return 'hk';
  return 'a_share';
}

export function inferBenchmarkId(fundName: string, marketType: MarketType): CoreIndexQuote['id'] {
  const n = fundName.toLowerCase();
  if (marketType === 'qdii_us' || marketType === 'qdii_global') {
    if (/标普|s&p|500/.test(n)) return 'spx';
    return 'ndx';
  }
  if (marketType === 'hk') {
    if (/恒生科技|科技/.test(n)) return 'hstech';
    return 'hsi';
  }
  if (marketType === 'a_share') {
    if (/科创/.test(n)) return 'star50';
    if (/创业板|成长/.test(n)) return 'chinext';
    if (/上证|红利/.test(n)) return 'sse';
    return 'csi300';
  }
  if (marketType === 'gold') return 'au9999';
  return 'bond';
}

/**
 * Add N business/trading days (skipping weekends) to a YYYY-MM-DD date string.
 */
export function addTradingDays(dateStr: string, lagDays: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateStr;
  const cursor = new Date(parts[0], parts[1] - 1, parts[2]);
  if (lagDays <= 0) {
    // Roll weekend trade dates to next Monday
    while (cursor.getDay() === 0 || cursor.getDay() === 6) {
      cursor.setDate(cursor.getDate() + 1);
    }
    return formatDateISO(cursor);
  }
  let added = 0;
  while (added < lagDays) {
    cursor.setDate(cursor.getDate() + 1);
    if (cursor.getDay() !== 0 && cursor.getDay() !== 6) {
      added += 1;
    }
  }
  return formatDateISO(cursor);
}

/**
 * Get expected confirmation date based on marketType rules (A-share/Gold/Bond = T, QDII/HK = T+1).
 */
export function getExpectedConfirmDate(tradeDate: string, marketType: MarketType): string {
  return addTradingDays(tradeDate, MARKET_META[marketType].confirmLagDays);
}

/**
 * Format compact MM-DD NAV date label with confirmation rule hint.
 */
export function formatShortNavDate(dateStr: string | undefined): string {
  if (!dateStr) return '--';
  const parts = dateStr.split('-');
  if (parts.length === 3) return `${parts[1]}-${parts[2]}`;
  return dateStr;
}
