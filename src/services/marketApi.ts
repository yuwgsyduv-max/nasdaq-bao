import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { CoreIndexId, CoreIndexQuote, MarketDebugLog, MarketSnapshot, MarketType } from '../types';
import { formatDateISO, roundTo } from '../utils/finance';
import { formatShortTime } from '../utils/format';
import { inferBenchmarkId, inferMarketType } from '../utils/marketRules';
import { FUND_PRESETS } from '../utils/fundCatalog';

export interface MarketApiConfig {
  proxyBaseUrl?: string;
}

export interface FundSearchResult {
  code: string;
  name: string;
  shortName: string;
  company: string;
  marketType: MarketType;
  benchmarkId: CoreIndexId;
  unitNav: number;
  navDate: string;
  dailyChangePct: number;
  source: 'eastmoney' | 'preset';
  purchaseLimitText?: string;
  defaultFeeRate?: number;
  trackingBeta?: number;
}

export interface OfficialNavResult {
  fundCode: string;
  unitNav: number; // strictly DWJZ (单位净值), NEVER LJJZ (累计净值)
  prevUnitNav: number; // previous day DWJZ
  navDate: string; // strictly FSRQ
  dailyChangePct: number; // verified (unitNav - prevUnitNav) / prevUnitNav
  reportedGrowthPct?: number; // JZZZL for cross-check logging only
  log: MarketDebugLog;
}

const FETCH_TIMEOUT_MS = 7000;
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface HttpGetResult {
  ok: boolean;
  status: number;
  text: string;
  transport: 'native' | 'web';
}

function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function decodeBase64Bytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function describeError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return '请求超时 (Timeout)';
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|load failed|networkerror/i.test(msg)) {
    return `${msg}（可能为 CORS 跨域拦截或网络不可达）`;
  }
  if (/abort|timeout/i.test(msg)) {
    return `${msg}（请求超时）`;
  }
  return msg;
}

/**
 * Dual-mode HTTPS GET transport:
 * - Android / iOS native APK: uses CapacitorHttp (native HttpURLConnection/OkHttp),
 *   bypassing WebView CORS restrictions and sending proper Referer/User-Agent headers.
 *   GBK endpoints request `arraybuffer` (returned as Base64 on Android) and decode via TextDecoder('gbk').
 * - Web / Vite dev & preview: uses standard fetch (Vite proxies handle non-CORS hosts).
 */
async function httpGetText(
  url: string,
  options: {
    headers?: Record<string, string>;
    encoding?: 'utf-8' | 'gbk';
    timeoutMs?: number;
  } = {}
): Promise<HttpGetResult> {
  const encoding = options.encoding ?? 'utf-8';
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;

  if (isNativeApp()) {
    const res = await CapacitorHttp.get({
      url,
      headers: {
        'User-Agent': CHROME_UA,
        ...(options.headers || {}),
      },
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      responseType: encoding === 'gbk' ? 'arraybuffer' : 'text',
    });

    let text = '';
    if (typeof res.data === 'string') {
      if (encoding === 'gbk' && res.status >= 200 && res.status < 300) {
        try {
          const bytes = decodeBase64Bytes(res.data);
          text = new TextDecoder('gbk').decode(bytes);
        } catch {
          text = res.data;
        }
      } else {
        text = res.data;
      }
    } else if (res.data !== null && res.data !== undefined) {
      text = JSON.stringify(res.data);
    }

    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      text,
      transport: 'native',
    };
  }

  // Web fetch with explicit timeout and no-store anti-cache
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
    });
    const text =
      encoding === 'gbk'
        ? new TextDecoder('gbk').decode(await res.arrayBuffer())
        : await res.text();
    return {
      ok: res.ok,
      status: res.status,
      text,
      transport: 'web',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

function getEndpointUrl(
  kind: 'em-push2' | 'em-fund' | 'em-search' | 'sina' | 'sina-kline' | 'sina-fx-kline' | 'qq-kline',
  path: string,
  proxyBaseUrl?: string
): { url: string; headers: Record<string, string> } {
  const native = isNativeApp();
  if (kind === 'em-push2') {
    const base = native
      ? 'https://push2.eastmoney.com'
      : proxyBaseUrl
        ? proxyBaseUrl.replace(/\/$/, '')
        : '/api/em-push2';
    return { url: `${base}${path}`, headers: { Referer: 'https://quote.eastmoney.com/' } };
  }
  if (kind === 'em-fund') {
    const base = native ? 'https://api.fund.eastmoney.com' : '/api/em-fund';
    return { url: `${base}${path}`, headers: { Referer: 'https://fundf10.eastmoney.com/' } };
  }
  if (kind === 'em-search') {
    const base = native ? 'https://fundsuggest.eastmoney.com' : '/api/em-search';
    return { url: `${base}${path}`, headers: { Referer: 'https://fund.eastmoney.com/' } };
  }
  if (kind === 'qq-kline') {
    const base = native ? 'https://web.ifzq.gtimg.cn' : '/api/qq-kline';
    return { url: `${base}${path}`, headers: { Referer: 'https://gu.qq.com/' } };
  }
  if (kind === 'sina') {
    const base = native ? 'https://hq.sinajs.cn' : '/api/sina';
    return { url: `${base}${path}`, headers: { Referer: 'https://finance.sina.com.cn/' } };
  }
  if (kind === 'sina-fx-kline') {
    const base = native ? 'https://vip.stock.finance.sina.com.cn' : '/api/sina-fx-kline';
    return { url: `${base}${path}`, headers: { Referer: 'https://finance.sina.com.cn/' } };
  }
  const base = native ? 'https://stock2.finance.sina.com.cn' : '/api/sina-kline';
  return { url: `${base}${path}`, headers: { Referer: 'https://finance.sina.com.cn/' } };
}

function logDebug(entry: MarketDebugLog) {
  const prefix = entry.ok ? '[MarketAPI OK]' : '[MarketAPI FAIL]';
  console.groupCollapsed(`${prefix} ${entry.source} (${entry.status}) @ ${entry.timestamp}`);
  console.log('URL:', entry.url);
  console.log('Raw Preview:', entry.rawPreview);
  console.log('Parsed:', entry.parsedSummary);
  console.groupEnd();
}

function transportTag(): string {
  return isNativeApp() ? 'Android原生HTTP' : 'WebFetch';
}

/**
 * Compute market session status badge strictly in the market's local timezone.
 * - Trading: returns `HH:mm`
 * - Closed/weekend: returns `已收盘 · MM-DD`
 */
function computeSessionStatus(
  kind: 'a_share' | 'hk' | 'us' | 'au9999' | 'fx_24h',
  quoteDate: string,
  quoteTimeHHmm: string
): { isTrading: boolean; statusLabel: string } {
  const now = new Date();
  const mmdd = quoteDate && quoteDate.length >= 10 ? quoteDate.slice(5, 10) : '--';

  const getLocalParts = (tz: string) => {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(now);
    const wd = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const hh = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    const mm = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    const isWeekend = wd === 'Sat' || wd === 'Sun';
    return { wd, mins: hh * 60 + mm, isWeekend };
  };

  let isTrading = false;

  if (kind === 'a_share') {
    const p = getLocalParts('Asia/Shanghai');
    if (!p.isWeekend) {
      isTrading = (p.mins >= 9 * 60 + 30 && p.mins <= 11 * 60 + 30) || (p.mins >= 13 * 60 && p.mins <= 15 * 60);
    }
  } else if (kind === 'hk') {
    const p = getLocalParts('Asia/Hong_Kong');
    if (!p.isWeekend) {
      isTrading = (p.mins >= 9 * 60 + 30 && p.mins <= 12 * 60) || (p.mins >= 13 * 60 && p.mins <= 16 * 60);
    }
  } else if (kind === 'us') {
    const p = getLocalParts('America/New_York');
    if (!p.isWeekend) {
      isTrading = p.mins >= 9 * 60 + 30 && p.mins <= 16 * 60;
    }
  } else if (kind === 'au9999') {
    const p = getLocalParts('Asia/Shanghai');
    const isSatNightClosed = p.wd === 'Sat' && p.mins > 2 * 60 + 30;
    if (p.wd !== 'Sun' && !isSatNightClosed) {
      isTrading =
        (!p.isWeekend && p.mins >= 9 * 60 && p.mins <= 15 * 60 + 30) ||
        (!p.isWeekend && p.mins >= 20 * 60) ||
        (p.wd !== 'Mon' && p.mins <= 2 * 60 + 30);
    }
  } else {
    const p = getLocalParts('Asia/Shanghai');
    if (p.wd === 'Sun') isTrading = false;
    else if (p.wd === 'Sat') isTrading = p.mins < 5 * 60;
    else if (p.wd === 'Mon') isTrading = p.mins >= 6 * 60;
    else isTrading = true;
  }

  return {
    isTrading,
    statusLabel: isTrading ? quoteTimeHHmm || '--:--' : `已收盘 · ${mmdd}`,
  };
}

function verifiedChangePct(current: number, prevClose: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(prevClose) || prevClose <= 0) return 0;
  return (current - prevClose) / prevClose;
}

function parseCompactCnTime(raw: string): { date: string; hhmm: string } {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 12) {
    return {
      date: `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`,
      hhmm: `${digits.slice(8, 10)}:${digits.slice(10, 12)}`,
    };
  }
  return { date: '', hhmm: '' };
}

function parseSlashOrDashDateTime(raw: string): { date: string; hhmm: string } {
  const normalized = raw.trim().replace(/\//g, '-');
  const m = normalized.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/);
  if (m) return { date: m[1], hhmm: m[2] };
  return { date: '', hhmm: '' };
}

// =========================================================================
// DEDICATED PER-MARKET PARSERS (Strictly NO shared array index assumptions)
// =========================================================================

function parseEastmoneyIndexRow(
  row: { f12?: string; f14?: string; f2?: number | string; f3?: number | string; f18?: number | string; f124?: number },
  def: { id: CoreIndexId; symbol: string; name: string; marketType: MarketType; kind: 'a_share' | 'hk' | 'us' | 'au9999' | 'fx_24h'; unit?: string; tag?: string }
): CoreIndexQuote | null {
  const price = Number(row.f2);
  const prevClose = Number(row.f18);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(prevClose) || prevClose <= 0) {
    return null;
  }
  const changePct = verifiedChangePct(price, prevClose);
  const dt = row.f124 ? new Date(row.f124 * 1000) : new Date();
  const tz = def.kind === 'us' ? 'America/New_York' : 'Asia/Shanghai';
  const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(dt);
  const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(dt);
  const session = computeSessionStatus(def.kind, dateFmt, timeFmt);

  return {
    id: def.id,
    symbol: def.symbol,
    name: def.name,
    marketType: def.marketType,
    price,
    prevClose,
    allTimeHigh: 0, // populated strictly from real K-line history
    changePct,
    quoteTime: `${dateFmt} ${timeFmt}`,
    quoteDate: dateFmt,
    statusLabel: session.statusLabel,
    isTrading: session.isTrading,
    source: 'eastmoney',
    unit: def.unit,
    tag: def.tag,
  };
}

function parseTencentAShareIndex(
  parts: string[],
  id: CoreIndexId,
  symbol: string,
  name: string
): CoreIndexQuote | null {
  const price = parseFloat(parts[3]);
  const prevClose = parseFloat(parts[4]);
  const { date, hhmm } = parseCompactCnTime(parts[30] || '');
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(prevClose) || prevClose <= 0) return null;
  const session = computeSessionStatus('a_share', date, hhmm);
  return {
    id,
    symbol,
    name,
    marketType: 'a_share',
    price,
    prevClose,
    allTimeHigh: 0,
    changePct: verifiedChangePct(price, prevClose),
    quoteTime: `${date} ${hhmm}`,
    quoteDate: date,
    statusLabel: session.statusLabel,
    isTrading: session.isTrading,
    source: 'tencent',
  };
}

function parseTencentHkIndex(
  parts: string[],
  id: CoreIndexId,
  symbol: string,
  name: string
): CoreIndexQuote | null {
  const price = parseFloat(parts[3]);
  const prevClose = parseFloat(parts[4]);
  const high52w = parseFloat(parts[48]);
  const { date, hhmm } = parseSlashOrDashDateTime(parts[30] || '');
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(prevClose) || prevClose <= 0) return null;
  const session = computeSessionStatus('hk', date, hhmm);
  return {
    id,
    symbol,
    name,
    marketType: 'hk',
    price,
    prevClose,
    allTimeHigh: Number.isFinite(high52w) && high52w > 0 ? high52w : 0,
    highSource: Number.isFinite(high52w) && high52w > 0 ? '腾讯52周高点' : undefined,
    changePct: verifiedChangePct(price, prevClose),
    quoteTime: `${date} ${hhmm}`,
    quoteDate: date,
    statusLabel: session.statusLabel,
    isTrading: session.isTrading,
    source: 'tencent',
  };
}

function parseTencentUsIndex(
  parts: string[],
  id: CoreIndexId,
  symbol: string,
  name: string,
  tag?: string
): CoreIndexQuote | null {
  const price = parseFloat(parts[3]);
  const prevClose = parseFloat(parts[4]);
  const high52w = parseFloat(parts[48]);
  const { date, hhmm } = parseSlashOrDashDateTime(parts[30] || '');
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(prevClose) || prevClose <= 0) return null;
  const session = computeSessionStatus('us', date, hhmm);
  return {
    id,
    symbol,
    name,
    marketType: 'qdii_us',
    price,
    prevClose,
    allTimeHigh: Number.isFinite(high52w) && high52w > 0 ? high52w : 0,
    highSource: Number.isFinite(high52w) && high52w > 0 ? '腾讯52周高点' : undefined,
    changePct: verifiedChangePct(price, prevClose),
    quoteTime: `${date} ${hhmm} EST`,
    quoteDate: date,
    statusLabel: session.statusLabel,
    isTrading: session.isTrading,
    source: 'tencent',
    tag,
  };
}

function parseTencentInternationalGold(parts: string[]): CoreIndexQuote | null {
  const price = parseFloat(parts[0]);
  const prevClose = parseFloat(parts[7]);
  const hhmm = (parts[6] || '').slice(0, 5);
  const date = parts[12] || '';
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(prevClose) || prevClose <= 0) return null;
  const session = computeSessionStatus('fx_24h', date, hhmm);
  return {
    id: 'xau',
    symbol: 'XAU',
    name: '伦敦金 (国际)',
    marketType: 'gold',
    price,
    prevClose,
    allTimeHigh: 0,
    changePct: verifiedChangePct(price, prevClose),
    quoteTime: `${date} ${hhmm}`,
    quoteDate: date,
    statusLabel: session.statusLabel,
    isTrading: session.isTrading,
    source: 'tencent',
    unit: 'USD/oz',
    tag: '国际金',
  };
}

function parseSinaOffshoreFx(parts: string[]): CoreIndexQuote | null {
  const hhmm = (parts[0] || '').slice(0, 5);
  const price = parseFloat(parts[1]);
  const prevClose = parseFloat(parts[3]);
  const high52w = parseFloat(parts[14]);
  const date = parts[17] || '';
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(prevClose) || prevClose <= 0) return null;
  const session = computeSessionStatus('fx_24h', date, hhmm);
  return {
    id: 'usdcnh',
    symbol: 'USD/CNH',
    name: '离岸人民币',
    marketType: 'qdii_us',
    price,
    prevClose,
    allTimeHigh: Number.isFinite(high52w) && high52w > 0 ? high52w : 0,
    highSource: Number.isFinite(high52w) && high52w > 0 ? '新浪52周高点' : undefined,
    changePct: verifiedChangePct(price, prevClose),
    quoteTime: `${date} ${hhmm}`,
    quoteDate: date,
    statusLabel: session.statusLabel,
    isTrading: session.isTrading,
    source: 'sina',
    tag: '汇率',
  };
}

function parseSinaShanghaiGold(parts: string[]): CoreIndexQuote | null {
  const price = parseFloat(parts[0]);
  const prevClose = parseFloat(parts[7]);
  const hhmm = (parts[6] || '').slice(0, 5);
  const date = parts[12] || '';
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(prevClose) || prevClose <= 0) return null;
  const session = computeSessionStatus('au9999', date, hhmm);
  return {
    id: 'au9999',
    symbol: 'Au99.99',
    name: '上海金 (国内)',
    marketType: 'gold',
    price,
    prevClose,
    allTimeHigh: 0,
    changePct: verifiedChangePct(price, prevClose),
    quoteTime: `${date} ${hhmm}`,
    quoteDate: date,
    statusLabel: session.statusLabel,
    isTrading: session.isTrading,
    source: 'sina',
    unit: '元/克',
    tag: '国内金',
  };
}

// =========================================================================
// REAL HISTORICAL K-LINE HIGH FETCHERS (Zero hardcoded ATH like 22191.1!)
// =========================================================================

interface HistoricalHighInfo {
  high: number;
  highDate: string;
  highSource: string;
}

const TENCENT_KLINE_MAP: Partial<Record<CoreIndexId, string>> = {
  ndx: 'us.NDX',
  spx: 'us.INX',
  sse: 'sh000001',
  csi300: 'sh000300',
  chinext: 'sz399006',
  star50: 'sh000688',
  hsi: 'hkHSI',
  hstech: 'hkHSTECH',
};

async function fetchTencentKlineHigh(
  indexId: CoreIndexId,
  klineSymbol: string,
  ts: number
): Promise<{ id: CoreIndexId; info: HistoricalHighInfo | null; log: MarketDebugLog }> {
  const endpoint = klineSymbol.startsWith('us.') ? 'usfqkline' : 'fqkline';
  const ep = getEndpointUrl(
    'qq-kline',
    `/appstock/app/${endpoint}/get?param=${encodeURIComponent(klineSymbol)},day,,,500,qfq&r=${ts}`
  );
  const url = ep.url;
  try {
    const res = await httpGetText(url, { headers: ep.headers, timeoutMs: 6500 });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const rawJson = JSON.parse(res.text) as {
      data?: Record<string, { qfqday?: string[][]; day?: string[][] }>;
    };
    const node = rawJson?.data?.[klineSymbol];
    const rows = node?.qfqday || node?.day || [];
    let bestHigh = 0;
    let bestDate = '';
    for (const r of rows) {
      if (r.length < 4) continue;
      const h = parseFloat(r[3]);
      if (Number.isFinite(h) && h > bestHigh) {
        bestHigh = h;
        bestDate = String(r[0]);
      }
    }
    const ok = bestHigh > 0;
    return {
      id: indexId,
      info: ok ? { high: bestHigh, highDate: bestDate, highSource: '腾讯K线(500日)' } : null,
      log: {
        id: `kline-${indexId}-${ts}`,
        timestamp: formatShortTime(),
        source: `腾讯历史K线 ${klineSymbol} [${transportTag()}]`,
        url,
        status: res.status,
        rawPreview: res.text.slice(0, 180),
        parsedSummary: ok ? `近${rows.length}日最高 ${bestHigh} (${bestDate})` : '未解析到有效K线高点',
        ok,
      },
    };
  } catch (err) {
    return {
      id: indexId,
      info: null,
      log: {
        id: `kline-${indexId}-${ts}`,
        timestamp: formatShortTime(),
        source: `腾讯历史K线 ${klineSymbol} [${transportTag()}]`,
        url,
        status: 'ERR',
        rawPreview: describeError(err),
        parsedSummary: '历史K线前高拉取失败',
        ok: false,
      },
    };
  }
}

async function fetchSinaGoldKlineHigh(
  indexId: 'au9999' | 'xau',
  ts: number
): Promise<{ id: CoreIndexId; info: HistoricalHighInfo | null; log: MarketDebugLog }> {
  const path =
    indexId === 'au9999'
      ? '/futures/api/jsonp.php/var%20x=/InnerFuturesNewService.getDailyKLine?symbol=AU0'
      : '/futures/api/jsonp.php/var%20x=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol=XAU';
  const ep = getEndpointUrl('sina-kline', path);
  try {
    const res = await httpGetText(ep.url, { headers: ep.headers, timeoutMs: 7000 });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const match = res.text.match(/var\s+x=\((\[[\s\S]*\])\);?/);
    if (!match) throw new Error('JSONP解析异常');
    const arr = JSON.parse(match[1]) as Array<Record<string, string>>;
    const recent = arr.slice(-500);
    let bestHigh = 0;
    let bestDate = '';
    for (const row of recent) {
      const h = parseFloat(row.high || row.h || '');
      const d = String(row.date || row.d || '');
      if (Number.isFinite(h) && h > bestHigh) {
        bestHigh = h;
        bestDate = d;
      }
    }
    const ok = bestHigh > 0;
    return {
      id: indexId,
      info: ok ? { high: bestHigh, highDate: bestDate, highSource: indexId === 'au9999' ? '新浪沪金K线(500日)' : '新浪伦敦金K线(500日)' } : null,
      log: {
        id: `kline-${indexId}-${ts}`,
        timestamp: formatShortTime(),
        source: `新浪黄金K线 ${indexId.toUpperCase()} [${transportTag()}]`,
        url: ep.url,
        status: res.status,
        rawPreview: res.text.slice(0, 180),
        parsedSummary: ok ? `近${recent.length}日最高 ${bestHigh} (${bestDate})` : '未解析到有效黄金K线高点',
        ok,
      },
    };
  } catch (err) {
    return {
      id: indexId,
      info: null,
      log: {
        id: `kline-${indexId}-${ts}`,
        timestamp: formatShortTime(),
        source: `新浪黄金K线 ${indexId.toUpperCase()} [${transportTag()}]`,
        url: ep.url,
        status: 'ERR',
        rawPreview: describeError(err),
        parsedSummary: '黄金历史K线前高拉取失败',
        ok: false,
      },
    };
  }
}

const EM_TARGET_DEFS: Array<{
  secid: string;
  id: CoreIndexId;
  symbol: string;
  name: string;
  marketType: MarketType;
  kind: 'a_share' | 'hk' | 'us' | 'au9999' | 'fx_24h';
  unit?: string;
  tag?: string;
}> = [
  { secid: '100.NDX', id: 'ndx', symbol: 'NDX', name: '纳斯达克100', marketType: 'qdii_us', kind: 'us', tag: 'NDX' },
  { secid: '100.SPX', id: 'spx', symbol: 'SPX', name: '标普500', marketType: 'qdii_us', kind: 'us', tag: '指数' },
  { secid: '133.USDCNH', id: 'usdcnh', symbol: 'USD/CNH', name: '离岸人民币', marketType: 'qdii_us', kind: 'fx_24h', tag: '汇率' },
  { secid: '1.000001', id: 'sse', symbol: '000001', name: '上证指数', marketType: 'a_share', kind: 'a_share' },
  { secid: '1.000300', id: 'csi300', symbol: '000300', name: '沪深300', marketType: 'a_share', kind: 'a_share' },
  { secid: '0.399006', id: 'chinext', symbol: '399006', name: '创业板指', marketType: 'a_share', kind: 'a_share' },
  { secid: '1.000688', id: 'star50', symbol: '000688', name: '科创50', marketType: 'a_share', kind: 'a_share' },
  { secid: '100.HSI', id: 'hsi', symbol: 'HSI', name: '恒生指数', marketType: 'hk', kind: 'hk' },
  { secid: '124.HSTECH', id: 'hstech', symbol: 'HSTECH', name: '恒生科技', marketType: 'hk', kind: 'hk' },
  { secid: '118.AU9999', id: 'au9999', symbol: 'Au99.99', name: '上海金 (国内)', marketType: 'gold', kind: 'au9999', unit: '元/克', tag: '国内金' },
  { secid: '122.XAU', id: 'xau', symbol: 'XAU', name: '伦敦金 (国际)', marketType: 'gold', kind: 'fx_24h', unit: 'USD/oz', tag: '国际金' },
];

export class MarketFetchError extends Error {
  debugLogs: MarketDebugLog[];
  constructor(message: string, debugLogs: MarketDebugLog[]) {
    super(message);
    this.name = 'MarketFetchError';
    this.debugLogs = debugLogs;
  }
}

/**
 * Fetch real live market quotes + REAL historical K-line highs with STRICT zero-mock fallback!
 * Automatically uses CapacitorHttp (native Android HTTPS, zero CORS) on APK builds,
 * and Vite proxy / direct CORS HTTPS on Web builds.
 */
export async function fetchLatestMarketSnapshot(
  current: MarketSnapshot,
  config?: MarketApiConfig
): Promise<MarketSnapshot> {
  const ts = Date.now();
  const debugLogs: MarketDebugLog[] = [];
  const quoteMap = new Map<CoreIndexId, CoreIndexQuote>();
  const failureReasons: string[] = [];

  // --- 1. PRIMARY: Eastmoney push2.eastmoney.com (fltt=2 returns true floats) ---
  const secids = EM_TARGET_DEFS.map((d) => d.secid).join(',');
  const emEp = getEndpointUrl(
    'em-push2',
    `/api/qt/ulist.np/get?fltt=2&invt=2&fields=f12,f13,f14,f2,f3,f4,f18,f124,f152&secids=${secids}&_t=${ts}`,
    config?.proxyBaseUrl
  );

  try {
    const res = await httpGetText(emEp.url, { headers: emEp.headers, timeoutMs: 4500 });
    let parsedCount = 0;
    if (res.ok) {
      const json = JSON.parse(res.text) as {
        data?: { diff?: Array<{ f12?: string; f13?: number; f14?: string; f2?: number; f3?: number; f18?: number; f124?: number }> };
      };
      const rows = json?.data?.diff || [];
      for (const row of rows) {
        const def = EM_TARGET_DEFS.find((d) => d.secid === `${row.f13}.${row.f12}` || d.symbol === row.f12);
        if (!def) continue;
        const parsed = parseEastmoneyIndexRow(row, def);
        if (parsed) {
          quoteMap.set(parsed.id, parsed);
          parsedCount += 1;
        }
      }
    } else {
      failureReasons.push(`东财主源 HTTP ${res.status}`);
    }
    const entry: MarketDebugLog = {
      id: `em-${ts}`,
      timestamp: formatShortTime(),
      source: `Eastmoney push2 (主源·${transportTag()})`,
      url: emEp.url,
      status: res.status,
      rawPreview: res.text.slice(0, 260),
      parsedSummary: `成功解析 ${parsedCount}/${EM_TARGET_DEFS.length} 个标的`,
      ok: res.ok && parsedCount > 0,
    };
    debugLogs.push(entry);
    logDebug(entry);
  } catch (err) {
    const reason = describeError(err);
    failureReasons.push(`东财主源 ${reason}`);
    const entry: MarketDebugLog = {
      id: `em-${ts}`,
      timestamp: formatShortTime(),
      source: `Eastmoney push2 (主源·${transportTag()})`,
      url: emEp.url,
      status: 'ERR',
      rawPreview: reason,
      parsedSummary: '主源请求失败，自动切换腾讯+新浪备用源',
      ok: false,
    };
    debugLogs.push(entry);
    logDebug(entry);
  }

  // --- 2. BACKUP A: Tencent Finance qt.gtimg.cn (HTTPS, CORS: *, GBK encoded) ---
  const needQt = EM_TARGET_DEFS.some((d) => !quoteMap.has(d.id) && d.id !== 'usdcnh' && d.id !== 'au9999');
  if (needQt) {
    const qtUrl = `https://qt.gtimg.cn/q=sh000001,sh000300,sz399006,sh000688,hkHSI,hkHSTECH,usNDX,usINX,hf_XAU&_t=${ts}`;
    try {
      const res = await httpGetText(qtUrl, { encoding: 'gbk', timeoutMs: 6500 });
      let qtParsed = 0;
      if (res.ok) {
        for (const line of res.text.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed.includes('="')) continue;
          const eqIdx = trimmed.indexOf('="');
          const key = trimmed.slice(0, eqIdx).trim();
          const body = trimmed.slice(eqIdx + 2).replace(/";?$/, '');
          let q: CoreIndexQuote | null = null;

          if (key === 'v_sh000001') q = parseTencentAShareIndex(body.split('~'), 'sse', '000001', '上证指数');
          else if (key === 'v_sh000300') q = parseTencentAShareIndex(body.split('~'), 'csi300', '000300', '沪深300');
          else if (key === 'v_sz399006') q = parseTencentAShareIndex(body.split('~'), 'chinext', '399006', '创业板指');
          else if (key === 'v_sh000688') q = parseTencentAShareIndex(body.split('~'), 'star50', '000688', '科创50');
          else if (key === 'v_hkHSI') q = parseTencentHkIndex(body.split('~'), 'hsi', 'HSI', '恒生指数');
          else if (key === 'v_hkHSTECH') q = parseTencentHkIndex(body.split('~'), 'hstech', 'HSTECH', '恒生科技');
          else if (key === 'v_usNDX') q = parseTencentUsIndex(body.split('~'), 'ndx', 'NDX', '纳斯达克100', 'NDX');
          else if (key === 'v_usINX') q = parseTencentUsIndex(body.split('~'), 'spx', 'SPX', '标普500', '指数');
          else if (key === 'v_hf_XAU') q = parseTencentInternationalGold(body.split(','));

          if (q && !quoteMap.has(q.id)) {
            quoteMap.set(q.id, q);
            qtParsed += 1;
          }
        }
      } else {
        failureReasons.push(`腾讯备源 HTTP ${res.status}`);
      }

      const entry: MarketDebugLog = {
        id: `qt-${ts}`,
        timestamp: formatShortTime(),
        source: `Tencent qt.gtimg.cn (备源·GBK·${transportTag()})`,
        url: qtUrl,
        status: res.status,
        rawPreview: res.text.slice(0, 260),
        parsedSummary: `成功解析 ${qtParsed} 个指数/国际金标的`,
        ok: res.ok && qtParsed > 0,
      };
      debugLogs.push(entry);
      logDebug(entry);
    } catch (err) {
      const reason = describeError(err);
      failureReasons.push(`腾讯备源 ${reason}`);
      const entry: MarketDebugLog = {
        id: `qt-${ts}`,
        timestamp: formatShortTime(),
        source: `Tencent qt.gtimg.cn (备源·GBK·${transportTag()})`,
        url: qtUrl,
        status: 'ERR',
        rawPreview: reason,
        parsedSummary: '腾讯行情请求失败',
        ok: false,
      };
      debugLogs.push(entry);
      logDebug(entry);
    }
  }

  // --- 3. BACKUP B: Sina Finance (HTTPS native via CapacitorHttp / Vite proxy on Web) ---
  if (!quoteMap.has('usdcnh') || !quoteMap.has('au9999')) {
    const sinaEp = getEndpointUrl('sina', `/rn=${ts}&list=fx_susdcnh,gds_AU9999`);
    try {
      const res = await httpGetText(sinaEp.url, { headers: sinaEp.headers, encoding: 'gbk', timeoutMs: 6500 });
      let sinaParsed = 0;
      if (res.ok) {
        for (const line of res.text.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed.includes('="')) continue;
          const eqIdx = trimmed.indexOf('="');
          const key = trimmed.slice(0, eqIdx).trim();
          const body = trimmed.slice(eqIdx + 2).replace(/";?$/, '');
          if (!body) continue;

          let q: CoreIndexQuote | null = null;
          if (key.includes('fx_susdcnh')) q = parseSinaOffshoreFx(body.split(','));
          else if (key.includes('gds_AU9999')) q = parseSinaShanghaiGold(body.split(','));

          if (q && !quoteMap.has(q.id)) {
            quoteMap.set(q.id, q);
            sinaParsed += 1;
          }
        }
      } else {
        failureReasons.push(`新浪备源 HTTP ${res.status}`);
      }

      const entry: MarketDebugLog = {
        id: `sina-${ts}`,
        timestamp: formatShortTime(),
        source: `Sina FX & Au99.99 (备源·${transportTag()})`,
        url: sinaEp.url,
        status: res.status,
        rawPreview: res.text.slice(0, 260),
        parsedSummary: `成功解析 ${sinaParsed} 个汇率/国内金标的`,
        ok: res.ok && sinaParsed > 0,
      };
      debugLogs.push(entry);
      logDebug(entry);
    } catch (err) {
      const reason = describeError(err);
      failureReasons.push(`新浪备源 ${reason}`);
      const entry: MarketDebugLog = {
        id: `sina-${ts}`,
        timestamp: formatShortTime(),
        source: `Sina FX & Au99.99 (备源·${transportTag()})`,
        url: sinaEp.url,
        status: 'ERR',
        rawPreview: reason,
        parsedSummary: '新浪汇率/国内金请求失败',
        ok: false,
      };
      debugLogs.push(entry);
      logDebug(entry);
    }
  }

  // Strictly NO silent mock fallback! Throw detailed failure message WITH debugLogs.
  if (quoteMap.size === 0) {
    throw new MarketFetchError(
      `所有行情源均拉取失败（${transportTag()}）：${failureReasons.join('；') || '未知网络错误'}`,
      debugLogs
    );
  }

  // --- 4. DYNAMIC HISTORICAL HIGH (500-day K-line high, zero hardcoded 22191.1!) ---
  const klineTasks: Array<Promise<{ id: CoreIndexId; info: HistoricalHighInfo | null; log: MarketDebugLog }>> = [];
  for (const [id, klineSym] of Object.entries(TENCENT_KLINE_MAP) as Array<[CoreIndexId, string]>) {
    if (quoteMap.has(id)) {
      klineTasks.push(fetchTencentKlineHigh(id, klineSym, ts));
    }
  }
  if (quoteMap.has('au9999')) klineTasks.push(fetchSinaGoldKlineHigh('au9999', ts));
  if (quoteMap.has('xau')) klineTasks.push(fetchSinaGoldKlineHigh('xau', ts));

  const klineResults = await Promise.all(klineTasks);
  for (const kr of klineResults) {
    debugLogs.push(kr.log);
    logDebug(kr.log);
    const quote = quoteMap.get(kr.id);
    if (quote && kr.info) {
      quote.allTimeHigh = Math.max(kr.info.high, quote.price);
      quote.highDate = kr.info.highDate;
      quote.highSource = kr.info.highSource;
    }
  }

  const orderedIndices: CoreIndexQuote[] = EM_TARGET_DEFS
    .map((def) => quoteMap.get(def.id))
    .filter((item): item is CoreIndexQuote => Boolean(item));

  const ndx = quoteMap.get('ndx');
  const fx = quoteMap.get('usdcnh');
  const sources = new Set(orderedIndices.map((i) => i.source));
  const dataSource: MarketSnapshot['dataSource'] =
    sources.size === 1 && sources.has('eastmoney')
      ? 'eastmoney'
      : orderedIndices.length === EM_TARGET_DEFS.length
        ? 'tencent+sina'
        : 'partial';

  const missingCount = EM_TARGET_DEFS.length - orderedIndices.length;

  return {
    ndxPrice: ndx ? ndx.price : 0,
    ndxAllTimeHigh: ndx ? ndx.allTimeHigh : 0,
    ndxChangePct: ndx ? ndx.changePct : 0,
    ndxFuturesChangePct: current.ndxFuturesChangePct,
    usdCnhPrice: fx ? fx.price : 0,
    usdCnhChangePct: fx ? fx.changePct : 0,
    indices: orderedIndices,
    lastUpdated: formatShortTime(),
    dataSource,
    errorMessage:
      missingCount > 0
        ? `有 ${missingCount} 个标的拉取失败${failureReasons.length ? `（${failureReasons.slice(0, 2).join('；')}）` : ''}，点击重试`
        : undefined,
    debugLogs,
  };
}

/**
 * Official historical NAV endpoint ONLY (`https://api.fund.eastmoney.com/f10/lsjz`).
 * Strictly reads DWJZ (单位净值) and FSRQ (净值日期), NEVER LJJZ (累计净值)!
 */
export async function fetchOfficialFundNav(fundCode: string): Promise<OfficialNavResult> {
  const ts = Date.now();
  const ep = getEndpointUrl(
    'em-fund',
    `/f10/lsjz?fundCode=${encodeURIComponent(fundCode)}&pageIndex=1&pageSize=2&_t=${ts}`
  );
  const res = await httpGetText(ep.url, { headers: ep.headers, timeoutMs: 6500 });

  if (!res.ok) {
    const log: MarketDebugLog = {
      id: `lsjz-${fundCode}-${ts}`,
      timestamp: formatShortTime(),
      source: `Eastmoney lsjz (${fundCode}·${transportTag()})`,
      url: ep.url,
      status: res.status,
      rawPreview: res.text.slice(0, 240),
      parsedSummary: `请求失败 HTTP ${res.status}`,
      ok: false,
    };
    logDebug(log);
    throw new Error(`基金 ${fundCode} 官方净值拉取失败 (HTTP ${res.status})`);
  }

  let json: {
    Data?: {
      LSJZList?: Array<{
        FSRQ?: string;
        DWJZ?: string;
        LJJZ?: string;
        JZZZL?: string;
      }>;
    };
    ErrCode?: number;
  };
  try {
    json = JSON.parse(res.text);
  } catch (err) {
    throw new Error(`基金 ${fundCode} 官方净值 JSON 解析异常: ${describeError(err)}`);
  }

  const list = json?.Data?.LSJZList || [];
  if (list.length === 0) {
    throw new Error(`基金 ${fundCode} 未返回官方净值列表`);
  }

  const latest = list[0];
  const prev = list[1];
  const unitNav = parseFloat(latest.DWJZ || '');
  const navDate = String(latest.FSRQ || '').trim();
  const prevUnitNav = prev ? parseFloat(prev.DWJZ || '') : Number.NaN;
  const reportedPct = latest.JZZZL !== undefined && latest.JZZZL !== '' ? parseFloat(latest.JZZZL) / 100 : undefined;

  if (!Number.isFinite(unitNav) || unitNav <= 0 || !navDate) {
    throw new Error(`基金 ${fundCode} DWJZ/FSRQ 字段无效`);
  }

  const dailyChangePct =
    Number.isFinite(prevUnitNav) && prevUnitNav > 0
      ? (unitNav - prevUnitNav) / prevUnitNav
      : reportedPct !== undefined && Number.isFinite(reportedPct)
        ? reportedPct
        : 0;

  const log: MarketDebugLog = {
    id: `lsjz-${fundCode}-${ts}`,
    timestamp: formatShortTime(),
    source: `Eastmoney lsjz (${fundCode}·${transportTag()})`,
    url: ep.url,
    status: res.status,
    rawPreview: res.text.slice(0, 260),
    parsedSummary: `DWJZ=${unitNav} (已忽略LJJZ=${latest.LJJZ}), prev=${prevUnitNav}, FSRQ=${navDate}, chg=${(dailyChangePct * 100).toFixed(2)}%`,
    ok: true,
  };
  logDebug(log);

  return {
    fundCode,
    unitNav: roundTo(unitNav, 4),
    prevUnitNav: Number.isFinite(prevUnitNav) && prevUnitNav > 0 ? roundTo(prevUnitNav, 4) : roundTo(unitNav, 4),
    navDate,
    dailyChangePct,
    reportedGrowthPct: reportedPct,
    log,
  };
}

/**
 * Search funds via Eastmoney FundSearch API (native HTTPS on Android APK, proxy on Web).
 */
export async function searchFundsEastmoney(
  query: string,
  timeoutMs = 5500
): Promise<{ results: FundSearchResult[]; source: 'eastmoney' | 'preset'; error?: string }> {
  const q = query.trim();
  if (!q) {
    return { results: FUND_PRESETS.map(presetToSearchResult), source: 'preset' };
  }

  const ts = Date.now();
  const ep = getEndpointUrl('em-search', `/FundSearch/api/FundSearchAPI.ashx?m=1&key=${encodeURIComponent(q)}&_t=${ts}`);
  try {
    const res = await httpGetText(ep.url, { headers: ep.headers, timeoutMs });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const json = JSON.parse(res.text) as {
      Datas?: Array<{
        CODE?: string;
        NAME?: string;
        CATEGORYDESC?: string;
        FundBaseInfo?: {
          FCODE?: string;
          SHORTNAME?: string;
          JJGS?: string;
          DWJZ?: number | string;
          FSRQ?: string;
        };
      }>;
    };

    const rawList = (Array.isArray(json.Datas) ? json.Datas : []).filter(
      (item) => item.CATEGORYDESC === '基金' || Boolean(item.FundBaseInfo)
    );

    const parsed: FundSearchResult[] = rawList.slice(0, 15).map((item) => {
      const code = String(item.FundBaseInfo?.FCODE || item.CODE || '').trim();
      const name = String(item.FundBaseInfo?.SHORTNAME || item.NAME || '').trim();
      const company = String(item.FundBaseInfo?.JJGS || '公募基金');
      const preset = FUND_PRESETS.find((f) => f.code === code);
      const marketType = preset?.marketType || inferMarketType(name, code);
      const rawNav = Number(item.FundBaseInfo?.DWJZ);
      return {
        code,
        name,
        shortName: name.slice(0, 14),
        company,
        marketType,
        benchmarkId: preset?.benchmarkId || inferBenchmarkId(name, marketType),
        unitNav: Number.isFinite(rawNav) && rawNav > 0 ? roundTo(rawNav, 4) : 0,
        navDate: item.FundBaseInfo?.FSRQ || '',
        dailyChangePct: 0,
        source: 'eastmoney',
        purchaseLimitText: preset?.purchaseLimitText,
        defaultFeeRate: preset?.defaultFeeRate,
        trackingBeta: preset?.trackingBeta,
      };
    });

    logDebug({
      id: `search-${ts}`,
      timestamp: formatShortTime(),
      source: `Eastmoney FundSearch (${transportTag()})`,
      url: ep.url,
      status: res.status,
      rawPreview: res.text.slice(0, 260),
      parsedSummary: `命中 ${parsed.length} 只基金`,
      ok: true,
    });

    return { results: parsed, source: 'eastmoney' };
  } catch (err) {
    const msg = describeError(err);
    logDebug({
      id: `search-${ts}`,
      timestamp: formatShortTime(),
      source: `Eastmoney FundSearch (${transportTag()})`,
      url: ep.url,
      status: 'ERR',
      rawPreview: msg,
      parsedSummary: '东方财富搜索失败',
      ok: false,
    });
    return { results: [], source: 'eastmoney', error: `基金搜索失败（${msg}），请重试` };
  }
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

// =========================================================================
// HISTORICAL K-LINE SERIES FOR INDEX / FX / GOLD DETAIL DRAWER
// =========================================================================

export type KlineRange = '1m' | '3m' | '1y' | 'all';

export interface IndexKlinePoint {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
}

export interface IndexKlineSeries {
  id: CoreIndexId;
  range: KlineRange;
  points: IndexKlinePoint[];
  sourceLabel: string;
}

const RANGE_DAYS: Record<KlineRange, number> = {
  '1m': 24,
  '3m': 66,
  '1y': 260,
  all: 1200,
};

/**
 * Fetch real historical daily OHLC K-line series for any market quote card.
 * - Indices (NDX, SPX, SSE, CSI300, ChiNext, STAR50, HSI, HSTECH): Tencent pure JSON fqkline (`CORS: *`)
 * - Gold (Au99.99 / AU0, XAU): Sina daily futures JSONP (direct HTTPS via CapacitorHttp on Android, proxy on Web)
 * - FX (USD/CNH): Sina NewForexService daily K-line JSONP (direct HTTPS via CapacitorHttp on Android, proxy on Web)
 * Strictly NO silent mock fallback — throws descriptive Error on failure.
 */
export async function fetchIndexKlineSeries(
  indexId: CoreIndexId,
  range: KlineRange
): Promise<IndexKlineSeries> {
  const ts = Date.now();
  const limit = RANGE_DAYS[range];

  // 1. Tencent K-line for US / A-share / HK indices
  const tencentSym = TENCENT_KLINE_MAP[indexId];
  if (tencentSym) {
    const reqCount = Math.min(limit, 640);
    const endpoint = tencentSym.startsWith('us.') ? 'usfqkline' : 'fqkline';
    const ep = getEndpointUrl(
      'qq-kline',
      `/appstock/app/${endpoint}/get?param=${encodeURIComponent(tencentSym)},day,,,${reqCount},qfq&r=${ts}`
    );
    const res = await httpGetText(ep.url, { headers: ep.headers, timeoutMs: 7000 });
    if (!res.ok) {
      throw new Error(`历史走势拉取失败（腾讯K线 HTTP ${res.status}）`);
    }
    let json: { data?: Record<string, { qfqday?: string[][]; day?: string[][] }> };
    try {
      json = JSON.parse(res.text);
    } catch (err) {
      throw new Error(`腾讯K线解析异常：${describeError(err)}`);
    }
    const node = json?.data?.[tencentSym];
    const rows = node?.qfqday || node?.day || [];
    const points: IndexKlinePoint[] = [];
    for (const r of rows) {
      if (r.length < 5) continue;
      const open = parseFloat(r[1]);
      const close = parseFloat(r[2]);
      const high = parseFloat(r[3]);
      const low = parseFloat(r[4]);
      if (!Number.isFinite(close) || close <= 0) continue;
      points.push({
        date: String(r[0]),
        open: Number.isFinite(open) ? open : close,
        close,
        high: Number.isFinite(high) ? high : close,
        low: Number.isFinite(low) ? low : close,
      });
    }
    if (points.length === 0) {
      throw new Error(`未获取到 ${tencentSym} 有效历史 K 线数据`);
    }
    return {
      id: indexId,
      range,
      points,
      sourceLabel: `腾讯K线 (${tencentSym})`,
    };
  }

  // 2. Sina Gold K-line (Au99.99 -> AU0, XAU -> XAU)
  if (indexId === 'au9999' || indexId === 'xau' || indexId === 'gold') {
    const isDomestic = indexId !== 'xau';
    const path = isDomestic
      ? '/futures/api/jsonp.php/var%20x=/InnerFuturesNewService.getDailyKLine?symbol=AU0'
      : '/futures/api/jsonp.php/var%20x=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol=XAU';
    const ep = getEndpointUrl('sina-kline', path);
    const res = await httpGetText(ep.url, { headers: ep.headers, timeoutMs: 8000 });
    if (!res.ok) {
      throw new Error(`黄金走势拉取失败（新浪K线 HTTP ${res.status}）`);
    }
    const match = res.text.match(/var\s+x=\((\[[\s\S]*\])\);?/);
    if (!match) {
      throw new Error('新浪黄金 K 线 JSONP 格式解析异常');
    }
    const arr = JSON.parse(match[1]) as Array<Record<string, string>>;
    const sliced = range === 'all' ? arr.slice(-limit) : arr.slice(-limit);
    const points: IndexKlinePoint[] = [];
    for (const row of sliced) {
      const date = String(row.date || row.d || '').trim();
      const open = parseFloat(row.open || row.o || '');
      const close = parseFloat(row.close || row.c || '');
      const high = parseFloat(row.high || row.h || '');
      const low = parseFloat(row.low || row.l || '');
      if (!date || !Number.isFinite(close) || close <= 0) continue;
      points.push({
        date,
        open: Number.isFinite(open) ? open : close,
        close,
        high: Number.isFinite(high) ? high : close,
        low: Number.isFinite(low) ? low : close,
      });
    }
    if (points.length === 0) {
      throw new Error('未获取到有效黄金历史 K 线数据');
    }
    return {
      id: indexId,
      range,
      points,
      sourceLabel: isDomestic ? '新浪沪金K线 (AU0)' : '新浪伦敦金K线 (XAU)',
    };
  }

  // 3. Sina Offshore FX K-line (USD/CNH)
  if (indexId === 'usdcnh') {
    const ep = getEndpointUrl(
      'sina-fx-kline',
      '/forex/api/jsonp.php/var%20x=/NewForexService.getDayKLine?symbol=fx_susdcnh'
    );
    const res = await httpGetText(ep.url, { headers: ep.headers, timeoutMs: 8000 });
    if (!res.ok) {
      throw new Error(`汇率走势拉取失败（新浪FX HTTP ${res.status}）`);
    }
    const match = res.text.match(/var\s+x=\("([^"]+)"\);?/);
    if (!match) {
      throw new Error('新浪外汇 K 线格式解析异常');
    }
    const rawRows = match[1].split('|');
    const sliced = range === 'all' ? rawRows.slice(-limit) : rawRows.slice(-limit);
    const points: IndexKlinePoint[] = [];
    for (const raw of sliced) {
      const cols = raw.split(',');
      if (cols.length < 5) continue;
      const date = cols[0].trim();
      const open = parseFloat(cols[1]);
      const low = parseFloat(cols[2]);
      const high = parseFloat(cols[3]);
      const close = parseFloat(cols[4]);
      if (!date || !Number.isFinite(close) || close <= 0) continue;
      points.push({
        date,
        open: Number.isFinite(open) ? open : close,
        close,
        high: Number.isFinite(high) ? high : close,
        low: Number.isFinite(low) ? low : close,
      });
    }
    if (points.length === 0) {
      throw new Error('未获取到有效 USD/CNH 历史走势');
    }
    return {
      id: indexId,
      range,
      points,
      sourceLabel: '新浪外汇K线 (USD/CNH)',
    };
  }

  throw new Error(`暂不支持 ${indexId} 的历史 K 线数据源`);
}

