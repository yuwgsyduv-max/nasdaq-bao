import type { MarketSnapshot } from '../types';
import { formatShortTime } from '../utils/format';

/**
 * Reserved market & fund NAV API service.
 * Currently provides deterministic + lightly jittered live-feel market refreshes
 * because browser CORS restricts direct scraping of domestic fund endpoints.
 *
 * To connect real data later, point `proxyBaseUrl` to your own Cloudflare Worker,
 * Vercel Serverless Function, or backend proxy that fetches:
 *   - Nasdaq-100 (^NDX) & Nasdaq-100 Futures (NQ=F)
 *   - USD/CNH spot exchange rate
 *   - Official fund NAVs (e.g., Eastmoney / Tiantian JSONP wrapped as JSON)
 */
export interface MarketApiConfig {
  proxyBaseUrl?: string;
}

export async function fetchLatestMarketSnapshot(
  current: MarketSnapshot,
  config?: MarketApiConfig
): Promise<MarketSnapshot> {
  // Reserved live API integration path
  if (config?.proxyBaseUrl) {
    try {
      const res = await fetch(`${config.proxyBaseUrl.replace(/\/$/, '')}/market/ndx-snapshot`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as Partial<MarketSnapshot>;
        if (typeof data.ndxPrice === 'number' && typeof data.ndxChangePct === 'number') {
          return {
            ndxPrice: data.ndxPrice,
            ndxAllTimeHigh: data.ndxAllTimeHigh ?? current.ndxAllTimeHigh,
            ndxChangePct: data.ndxChangePct,
            ndxFuturesChangePct: data.ndxFuturesChangePct ?? current.ndxFuturesChangePct,
            usdCnhPrice: data.usdCnhPrice ?? current.usdCnhPrice,
            usdCnhChangePct: data.usdCnhChangePct ?? current.usdCnhChangePct,
            lastUpdated: formatShortTime(),
            dataSource: 'api',
          };
        }
      }
    } catch {
      // Gracefully fall back to local simulation when proxy is unreachable
    }
  }

  // Simulated short network latency + realistic micro-tick refresh
  await new Promise((resolve) => setTimeout(resolve, 420));

  const ndxDelta = (Math.random() - 0.48) * 0.0028; // ±0.14%
  const futDelta = (Math.random() - 0.48) * 0.0022;
  const fxDelta = (Math.random() - 0.5) * 0.0008;

  const nextNdxChangePct = clamp(current.ndxChangePct + ndxDelta, -0.06, 0.06);
  const nextNdxPrice = Math.round(current.ndxPrice * (1 + ndxDelta) * 100) / 100;
  const nextFutChangePct = clamp(current.ndxFuturesChangePct + futDelta, -0.04, 0.04);
  const nextFxChangePct = clamp(current.usdCnhChangePct + fxDelta, -0.02, 0.02);
  const nextFxPrice = Math.round(current.usdCnhPrice * (1 + fxDelta) * 10000) / 10000;

  return {
    ndxPrice: nextNdxPrice,
    ndxAllTimeHigh: Math.max(current.ndxAllTimeHigh, nextNdxPrice),
    ndxChangePct: nextNdxChangePct,
    ndxFuturesChangePct: nextFutChangePct,
    usdCnhPrice: nextFxPrice,
    usdCnhChangePct: nextFxChangePct,
    lastUpdated: formatShortTime(),
    dataSource: 'mock',
  };
}

/**
 * Reserved interface for fetching official NAVs for specific QDII fund codes.
 */
export async function fetchOfficialFundNavs(
  fundCodes: string[],
  config?: MarketApiConfig
): Promise<Record<string, { nav: number; date: string }>> {
  if (!config?.proxyBaseUrl || fundCodes.length === 0) {
    return {};
  }
  try {
    const query = encodeURIComponent(fundCodes.join(','));
    const res = await fetch(`${config.proxyBaseUrl.replace(/\/$/, '')}/funds/nav?codes=${query}`);
    if (!res.ok) return {};
    return (await res.json()) as Record<string, { nav: number; date: string }>;
  } catch {
    return {};
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
