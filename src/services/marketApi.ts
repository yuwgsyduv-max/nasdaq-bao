import type { CoreIndexQuote, MarketSnapshot, MarketType } from '../types';
import { formatDateISO, roundTo } from '../utils/finance';
import { formatShortTime } from '../utils/format';
import { inferBenchmarkId, inferMarketType } from '../utils/marketRules';
import { FUND_PRESETS } from '../utils/demoData';

export interface MarketApiConfig {
  proxyBaseUrl?: string;
}

export interface FundSearchResult {
  code: string;
  name: string;
  shortName: string;
  company: string;
  marketType: MarketType;
  benchmarkId: CoreIndexQuote['id'];
  unitNav: number;
  navDate: string;
  dailyChangePct: number;
  source: 'eastmoney' | 'preset';
  purchaseLimitText?: string;
  defaultFeeRate?: number;
  trackingBeta?: number;
}

/**
 * Search funds via Eastmoney (东方财富) public FundSearch API,
 * seamlessly falling back / merging with local multi-asset preset database when offline or CORS-blocked.
 */
export async function searchFundsEastmoney(
  query: string,
  timeoutMs = 3500
): Promise<{ results: FundSearchResult[]; source: 'eastmoney' | 'preset' }> {
  const q = query.trim();
  if (!q) {
    return {
      results: FUND_PRESETS.map(presetToSearchResult),
      source: 'preset',
    };
  }

  const lower = q.toLowerCase();
  const localMatches = FUND_PRESETS.filter(
    (f) =>
      f.code.includes(q) ||
      f.name.toLowerCase().includes(lower) ||
      f.shortName.toLowerCase().includes(lower) ||
      f.company.toLowerCase().includes(lower)
  ).map(presetToSearchResult);

  // Attempt live Eastmoney search API
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const url = `https://fundsuggest.eastmoney.com/FundSearch/api/FundSearchAPI.ashx?m=1&key=${encodeURIComponent(q)}`;
    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as {
        Datas?: Array<{
          CODE?: string;
          NAME?: string;
          FundBaseInfo?: {
            FCODE?: string;
            SHORTNAME?: string;
            JJGS?: string;
            DWJZ?: number | string;
            FSRQ?: string;
            RZDF?: number | string;
          };
        }>;
      };

      const rawList = Array.isArray(json.Datas) ? json.Datas : [];
      if (rawList.length > 0) {
        const parsed: FundSearchResult[] = rawList
          .filter((item) => Boolean(item.CODE && item.NAME))
          .slice(0, 15)
          .map((item) => {
            const code = String(item.CODE || '').trim();
            const name = String(item.FundBaseInfo?.SHORTNAME || item.NAME || '').trim();
            const company = String(item.FundBaseInfo?.JJGS || '公募基金');
            const preset = FUND_PRESETS.find((f) => f.code === code);
            const marketType = preset?.marketType || inferMarketType(name, code);
            const rawNav = Number(item.FundBaseInfo?.DWJZ);
            const rawChg = Number(item.FundBaseInfo?.RZDF);
            const unitNav =
              Number.isFinite(rawNav) && rawNav > 0 ? roundTo(rawNav, 4) : preset?.referenceNav ?? 1.0;
            const dailyChangePct = Number.isFinite(rawChg)
              ? roundTo(rawChg / 100, 4)
              : preset?.dailyChangePct ?? 0;
            const navDate =
              item.FundBaseInfo?.FSRQ || preset?.navDate || getLatestWeekdayISO();

            return {
              code,
              name,
              shortName: preset?.shortName || name.slice(0, 12),
              company,
              marketType,
              benchmarkId: preset?.benchmarkId || inferBenchmarkId(name, marketType),
              unitNav,
              navDate,
              dailyChangePct,
              source: 'eastmoney',
              purchaseLimitText: preset?.purchaseLimitText,
              defaultFeeRate: preset?.defaultFeeRate,
              trackingBeta: preset?.trackingBeta,
            };
          });

        return { results: parsed, source: 'eastmoney' };
      }
    }
  } catch {
    // CORS or offline: gracefully fall back to local multi-asset preset search
  }

  return { results: localMatches, source: 'preset' };
}

/**
 * Refresh latest NAV & estimate for a single fund via Eastmoney fundgz JSONP endpoint (if reachable).
 */
export async function fetchFundNavQuote(
  code: string
): Promise<{ unitNav: number; navDate: string; dailyChangePct: number } | null> {
  return new Promise((resolve) => {
    const callbackName = 'jsonpgz';
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      if (script.parentNode) script.parentNode.removeChild(script);
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    }, 2800);

    const prevHandler = (window as unknown as Record<string, unknown>)[callbackName];
    (window as unknown as Record<string, unknown>)[callbackName] = (data: {
      dwjz?: string;
      jzrq?: string;
      gszzl?: string;
    }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      (window as unknown as Record<string, unknown>)[callbackName] = prevHandler;
      const nav = parseFloat(data?.dwjz || '');
      const chg = parseFloat(data?.gszzl || '');
      if (Number.isFinite(nav) && nav > 0) {
        resolve({
          unitNav: roundTo(nav, 4),
          navDate: data.jzrq || getLatestWeekdayISO(),
          dailyChangePct: Number.isFinite(chg) ? roundTo(chg / 100, 4) : 0,
        });
      } else {
        resolve(null);
      }
    };

    script.src = `https://fundgz.1234567.com.cn/js/${encodeURIComponent(code)}.js?rt=${Date.now()}`;
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      (window as unknown as Record<string, unknown>)[callbackName] = prevHandler;
      resolve(null);
    };
    document.head.appendChild(script);
  });
}

/**
 * Refresh multi-asset market snapshot (core indices across US/QDII, A-share, HK, Gold, Bond).
 */
export async function fetchLatestMarketSnapshot(
  current: MarketSnapshot,
  config?: MarketApiConfig
): Promise<MarketSnapshot> {
  if (config?.proxyBaseUrl) {
    try {
      const res = await fetch(`${config.proxyBaseUrl.replace(/\/$/, '')}/market/snapshot`);
      if (res.ok) {
        const data = (await res.json()) as Partial<MarketSnapshot>;
        if (Array.isArray(data.indices) && data.indices.length > 0) {
          return {
            ...current,
            ...data,
            lastUpdated: formatShortTime(),
            dataSource: 'api',
          };
        }
      }
    } catch {
      // Fall back to local simulation
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 420));

  const nextIndices: CoreIndexQuote[] = (current.indices || []).map((idx) => {
    const vol =
      idx.id === 'bond'
        ? 0.0003
        : idx.id === 'usdcnh'
          ? 0.0007
          : idx.id === 'gold'
            ? 0.0014
            : 0.0024;
    const delta = (Math.random() - 0.48) * vol;
    const nextChange = clamp(idx.changePct + delta, -0.06, 0.06);
    const decimals = idx.id === 'usdcnh' ? 4 : idx.id === 'bond' ? 3 : 2;
    const nextPrice = roundTo(idx.price * (1 + delta), decimals);
    return {
      ...idx,
      price: nextPrice,
      allTimeHigh: Math.max(idx.allTimeHigh, nextPrice),
      changePct: nextChange,
    };
  });

  const ndx = nextIndices.find((i) => i.id === 'ndx');
  const fx = nextIndices.find((i) => i.id === 'usdcnh');
  const futDelta = (Math.random() - 0.48) * 0.002;

  return {
    ndxPrice: ndx ? ndx.price : current.ndxPrice,
    ndxAllTimeHigh: ndx ? ndx.allTimeHigh : current.ndxAllTimeHigh,
    ndxChangePct: ndx ? ndx.changePct : current.ndxChangePct,
    ndxFuturesChangePct: clamp(current.ndxFuturesChangePct + futDelta, -0.04, 0.04),
    usdCnhPrice: fx ? fx.price : current.usdCnhPrice,
    usdCnhChangePct: fx ? fx.changePct : current.usdCnhChangePct,
    indices: nextIndices,
    lastUpdated: formatShortTime(),
    dataSource: 'mock',
  };
}

function presetToSearchResult(f: (typeof FUND_PRESETS)[number]): FundSearchResult {
  return {
    code: f.code,
    name: f.name,
    shortName: f.shortName,
    company: f.company,
    marketType: f.marketType,
    benchmarkId: f.benchmarkId,
    unitNav: f.referenceNav,
    navDate: f.navDate,
    dailyChangePct: f.dailyChangePct,
    source: 'preset',
    purchaseLimitText: f.purchaseLimitText,
    defaultFeeRate: f.defaultFeeRate,
    trackingBeta: f.trackingBeta,
  };
}

export function getLatestWeekdayISO(ref: Date = new Date()): string {
  const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  while (d.getDay() === 0 || d.getDay() === 6) {
    d.setDate(d.getDate() - 1);
  }
  return formatDateISO(d);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
