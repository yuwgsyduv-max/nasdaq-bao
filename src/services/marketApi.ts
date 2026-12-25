import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { CoreIndexId, CoreIndexQuote, MarketDebugLog, MarketSnapshot, MarketType } from '../types';
import { formatDateISO, roundTo } from '../utils/finance';
import { formatShortTime } from '../utils/format';
import { inferBenchmarkId, inferMarketType } from '../utils/marketRules';
import { FUND_PRESETS } from '../utils/fundCatalog';

export interface MarketApiConfig {
  proxyBaseUrl?: string;
  bypassCircuitBreaker?: boolean;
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
  navSource?: 'lsjz' | 'pingzhongdata';
  durationMs?: number;
  retries?: number;
  navHistory?: Array<{ date: string; nav: number }>;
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
    const isEastmoney = /eastmoney\.com/i.test(url);
    const res = await CapacitorHttp.get({
      url,
      headers: {
        'User-Agent': CHROME_UA,
        ...(isEastmoney ? { Connection: 'close', 'Accept-Encoding': 'identity' } : {}),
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
  kind: 'em-push2' | 'em-push2delay' | 'em-push2his' | 'em-fund' | 'em-cdn' | 'em-search' | 'sina' | 'sina-kline' | 'sina-fx-kline' | 'qq-kline' | 'qq-qt' | 'qq-proxy',
  path: string,
  proxyBaseUrl?: string
): { url: string; headers: Record<string, string> } {
  const native = isNativeApp();
  const emNativeHeaders: Record<string, string> = native
    ? { Connection: 'close', 'Accept-Encoding': 'identity' }
    : {};
  if (kind === 'em-push2') {
    const base = native
      ? 'https://push2.eastmoney.com'
      : proxyBaseUrl
        ? proxyBaseUrl.replace(/\/$/, '')
        : '/api/em-push2';
    return {
      url: `${base}${path}`,
      headers: {
        Referer: 'https://quote.eastmoney.com/',
        ...emNativeHeaders,
      },
    };
  }
  if (kind === 'em-push2delay') {
    const base = native ? 'https://push2delay.eastmoney.com' : '/api/em-push2delay';
    return {
      url: `${base}${path}`,
      headers: {
        Referer: 'https://quote.eastmoney.com/',
        ...emNativeHeaders,
      },
    };
  }
  if (kind === 'em-push2his') {
    const base = native ? 'https://push2his.eastmoney.com' : '/api/em-push2his';
    return {
      url: `${base}${path}`,
      headers: {
        Referer: 'https://quote.eastmoney.com/',
        ...emNativeHeaders,
      },
    };
  }
  if (kind === 'em-fund') {
    const base = native ? 'https://api.fund.eastmoney.com' : '/api/em-fund';
    return {
      url: `${base}${path}`,
      headers: {
        Referer: 'https://fundf10.eastmoney.com/',
        ...emNativeHeaders,
      },
    };
  }
  if (kind === 'em-cdn') {
    const base = native ? 'https://fund.eastmoney.com' : '/api/em-cdn';
    return {
      url: `${base}${path}`,
      headers: {
        Referer: 'https://fund.eastmoney.com/',
        ...emNativeHeaders,
      },
    };
  }
  if (kind === 'em-search') {
    const base = native ? 'https://fundsuggest.eastmoney.com' : '/api/em-search';
    return {
      url: `${base}${path}`,
      headers: {
        Referer: 'https://fund.eastmoney.com/',
        ...emNativeHeaders,
      },
    };
  }
  if (kind === 'qq-kline') {
    const base = native ? 'https://web.ifzq.gtimg.cn' : '/api/qq-kline';
    return { url: `${base}${path}`, headers: { Referer: 'https://gu.qq.com/' } };
  }
  if (kind === 'qq-qt') {
    const base = native ? 'https://qt.gtimg.cn' : '/api/qq-qt';
    return { url: `${base}${path}`, headers: { Referer: 'https://gu.qq.com/' } };
  }
  if (kind === 'qq-proxy') {
    const base = native ? 'https://proxy.finance.qq.com' : '/api/qq-proxy';
    return {
      url: `${base}${path}`,
      headers: {
        Referer: 'https://gu.qq.com/',
        ...(native ? { 'User-Agent': CHROME_UA } : {}),
      },
    };
  }
  if (kind === 'sina') {
    const base = native ? 'https://hq.sinajs.cn' : '/api/sina';
    return {
      url: `${base}${path}`,
      headers: {
        Referer: 'https://finance.sina.com.cn/',
        ...(native ? { 'User-Agent': CHROME_UA } : {}),
      },
    };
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


interface HistoricalHighInfo {
  high: number;
  highDate: string;
  highSource: string;
}

export interface EastmoneyTargetDef {
  secid: string;
  id: CoreIndexId;
  symbol: string;
  name: string;
  marketType: MarketType;
  kind: 'a_share' | 'hk' | 'us' | 'au9999' | 'fx_24h';
  expectedNameKeywords: string[];
  forbiddenNameKeywords?: string[];
  unit?: string;
  tag?: string;
}

/**
 * Unified Eastmoney official secid mapping.
 * IMPORTANT: Nasdaq-100 MUST be `100.NDX100` (NOT `100.NDX`, which is Nasdaq Composite!).
 */
export const EM_TARGET_DEFS: EastmoneyTargetDef[] = [
  {
    secid: '100.NDX100',
    id: 'ndx',
    symbol: 'NDX100',
    name: '纳斯达克100',
    marketType: 'qdii_us',
    kind: 'us',
    expectedNameKeywords: ['纳斯达克100', '纳指100', 'NDX100'],
    forbiddenNameKeywords: ['综合'],
    tag: '指数',
  },
  {
    secid: '100.SPX',
    id: 'spx',
    symbol: 'SPX',
    name: '标普500',
    marketType: 'qdii_us',
    kind: 'us',
    expectedNameKeywords: ['标普500', '标普', 'SPX'],
    tag: '指数',
  },
  {
    secid: '133.USDCNH',
    id: 'usdcnh',
    symbol: 'USD/CNH',
    name: '离岸人民币',
    marketType: 'qdii_us',
    kind: 'fx_24h',
    expectedNameKeywords: ['离岸人民币', 'USDCNH', '美元兑离岸'],
    tag: '汇率',
  },
  {
    secid: '1.000001',
    id: 'sse',
    symbol: '000001',
    name: '上证指数',
    marketType: 'a_share',
    kind: 'a_share',
    expectedNameKeywords: ['上证指数', '上证'],
    tag: '指数',
  },
  {
    secid: '1.000300',
    id: 'csi300',
    symbol: '000300',
    name: '沪深300',
    marketType: 'a_share',
    kind: 'a_share',
    expectedNameKeywords: ['沪深300'],
    tag: '指数',
  },
  {
    secid: '0.399006',
    id: 'chinext',
    symbol: '399006',
    name: '创业板指',
    marketType: 'a_share',
    kind: 'a_share',
    expectedNameKeywords: ['创业板指', '创业板'],
    tag: '指数',
  },
  {
    secid: '1.000688',
    id: 'star50',
    symbol: '000688',
    name: '科创50',
    marketType: 'a_share',
    kind: 'a_share',
    expectedNameKeywords: ['科创50'],
    tag: '指数',
  },
  {
    secid: '100.HSI',
    id: 'hsi',
    symbol: 'HSI',
    name: '恒生指数',
    marketType: 'hk',
    kind: 'hk',
    expectedNameKeywords: ['恒生指数', '恒生'],
    forbiddenNameKeywords: ['科技', '国企'],
    tag: '指数',
  },
  {
    secid: '124.HSTECH',
    id: 'hstech',
    symbol: 'HSTECH',
    name: '恒生科技',
    marketType: 'hk',
    kind: 'hk',
    expectedNameKeywords: ['恒生科技', 'HSTECH'],
    tag: '指数',
  },
  {
    secid: '118.AU9999',
    id: 'au9999',
    symbol: 'Au99.99',
    name: '上海金 (国内)',
    marketType: 'gold',
    kind: 'au9999',
    expectedNameKeywords: ['黄金9999', 'Au99.99', 'AU9999', '上海金'],
    unit: '元/克',
    tag: '国内金',
  },
  {
    secid: '122.XAU',
    id: 'xau',
    symbol: 'XAU',
    name: '伦敦金 (国际)',
    marketType: 'gold',
    kind: 'fx_24h',
    expectedNameKeywords: ['黄金/美元', '黄金美元', '伦敦金', 'XAU', '现货黄金'],
    unit: 'USD/oz',
    tag: '国际金',
  },
];

const EM_UT_TOKEN = 'fa5fd1943c7b386f172d6893dbfba10b';
const EM_BATCH_FIELDS = 'f12,f13,f14,f2,f15,f16,f17,f18,f3,f124';
const EM_SNAPSHOT_FIELDS = 'f43,f44,f45,f46,f57,f58,f60,f86,f124,f169,f170';

function formatBeijingFromF124(f124: unknown): {
  valid: boolean;
  date: string;
  hhmm: string;
  full: string;
} {
  const num = Number(f124);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, date: '', hhmm: '', full: '' };
  }
  const dt = new Date(num * 1000);
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
  const hhmm = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
  return { valid: true, date, hhmm, full: `${date} ${hhmm}` };
}

function validateEastmoneyOfficialName(
  def: EastmoneyTargetDef,
  officialName: string
): { ok: boolean; reason?: string } {
  const trimmed = officialName.trim();
  if (!trimmed) {
    return { ok: false, reason: `标的映射异常：${def.secid} 未返回 f58 官方名称` };
  }
  const upper = trimmed.toUpperCase();
  if (def.forbiddenNameKeywords?.some((kw) => upper.includes(kw.toUpperCase()))) {
    return {
      ok: false,
      reason: `标的映射异常：${def.secid} 返回「${trimmed}」（含非预期词）`,
    };
  }
  const matched = def.expectedNameKeywords.some((kw) => upper.includes(kw.toUpperCase()));
  if (!matched) {
    return {
      ok: false,
      reason: `标的映射异常：预期「${def.expectedNameKeywords[0]}」，实际 f58=「${trimmed}」`,
    };
  }
  return { ok: true };
}

function buildUnavailableQuote(
  def: EastmoneyTargetDef,
  error: string,
  extra?: { officialName?: string; mappingMismatch?: boolean }
): CoreIndexQuote {
  return {
    id: def.id,
    symbol: def.symbol,
    name: def.name,
    marketType: def.marketType,
    price: 0,
    prevClose: 0,
    allTimeHigh: 0,
    changePct: 0,
    quoteTime: '',
    quoteDate: '',
    statusLabel: extra?.mappingMismatch ? '映射异常' : '拉取失败',
    isTrading: false,
    source: 'unavailable',
    secid: def.secid,
    officialName: extra?.officialName,
    mappingMismatch: extra?.mappingMismatch,
    unit: def.unit,
    tag: def.tag,
    error,
  };
}

async function httpGetTextWithRetry(
  url: string,
  options: {
    headers?: Record<string, string>;
    encoding?: 'utf-8' | 'gbk';
    timeoutMs?: number;
  },
  maxRetries = 2,
  retryDelayMs: number | number[] = [250, 600]
): Promise<{ res: HttpGetResult; attempts: number }> {
  let lastErr: unknown;
  let lastRes: HttpGetResult | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const attemptUrl =
      attempt === 0
        ? url
        : `${url}${url.includes('?') ? '&' : '?'}_rt=${attempt}_${Date.now()}`;
    try {
      const res = await httpGetText(attemptUrl, options);
      if (res.ok) {
        return { res, attempts: attempt + 1 };
      }
      lastRes = res;
    } catch (err) {
      lastErr = err;
    }
    if (attempt < maxRetries) {
      const delay = Array.isArray(retryDelayMs)
        ? retryDelayMs[Math.min(attempt, retryDelayMs.length - 1)] ?? 400
        : retryDelayMs;
      await new Promise((resolve) => window.setTimeout(resolve, delay));
    }
  }

  if (lastRes) {
    return { res: lastRes, attempts: maxRetries + 1 };
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function parsePositiveFloat(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '-' || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export interface BatchRowRaw {
  f12?: string;
  f13?: number | string;
  f14?: string;
  f2?: number | string;
  f15?: number | string; // 最高
  f16?: number | string; // 最低
  f17?: number | string; // 今开
  f18?: number | string; // 昨收
  f3?: number | string;
  f124?: number | string;
}

export function parseEastmoneyBatchSnapshot(
  rawText: string,
  defs: EastmoneyTargetDef[] = EM_TARGET_DEFS
): {
  quotes: Map<CoreIndexId, CoreIndexQuote>;
  timestamps: Map<CoreIndexId, number>;
  mismatchCount: number;
  rowCount: number;
} {
  const json = JSON.parse(rawText) as {
    data?: { diff?: BatchRowRaw[] } | null;
  };
  const rows = json?.data?.diff || [];
  const quotes = new Map<CoreIndexId, CoreIndexQuote>();
  const timestamps = new Map<CoreIndexId, number>();
  let mismatchCount = 0;

  for (const row of rows) {
    const code = String(row.f12 ?? '').trim();
    const market = String(row.f13 ?? '').trim();
    const rowSecid = `${market}.${code}`;
    const def = defs.find((d) => d.secid.toUpperCase() === rowSecid.toUpperCase());
    if (!def) continue;

    const officialName = String(row.f14 ?? '').trim();
    const nameCheck = validateEastmoneyOfficialName(def, officialName);
    if (!nameCheck.ok) {
      mismatchCount += 1;
      quotes.set(
        def.id,
        buildUnavailableQuote(def, nameCheck.reason || '标的映射异常', {
          officialName,
          mappingMismatch: true,
        })
      );
      continue;
    }

    const rawPriceVal = row.f2;
    const rawPriceNum = Number(rawPriceVal);
    const prevClose = Number(row.f18);
    const hasValidPrevClose = Number.isFinite(prevClose) && prevClose > 0;
    const isPreMarketZero =
      rawPriceVal === '-' ||
      rawPriceVal === '' ||
      rawPriceVal === null ||
      rawPriceVal === undefined ||
      !Number.isFinite(rawPriceNum) ||
      rawPriceNum <= 0;

    if (!hasValidPrevClose) {
      quotes.set(
        def.id,
        buildUnavailableQuote(def, `批量价格字段无效 (f2=${String(row.f2)}, f18=${String(row.f18)})`, {
          officialName,
        })
      );
      continue;
    }

    const price = isPreMarketZero ? prevClose : rawPriceNum;
    const changePct = isPreMarketZero ? 0 : verifiedChangePct(price, prevClose);
    const rawTs = Number(row.f124 ?? 0);
    const bjt = formatBeijingFromF124(rawTs);
    if (bjt.valid) {
      timestamps.set(def.id, rawTs);
    }
    const session = isPreMarketZero
      ? { isTrading: false, statusLabel: '未开盘' }
      : bjt.valid
        ? computeSessionStatus(def.kind, bjt.date, bjt.hhmm)
        : { isTrading: false, statusLabel: '时间缺失' };

    quotes.set(def.id, {
      id: def.id,
      symbol: def.symbol,
      name: def.name,
      marketType: def.marketType,
      price,
      prevClose,
      open: parsePositiveFloat(row.f17),
      high: parsePositiveFloat(row.f15),
      low: parsePositiveFloat(row.f16),
      allTimeHigh: 0,
      changePct,
      quoteTime: bjt.valid ? `${bjt.full} 北京时间` : '',
      quoteDate: bjt.date,
      statusLabel: session.statusLabel,
      isTrading: session.isTrading,
      source: 'eastmoney',
      secid: def.secid,
      officialName,
      unit: def.unit,
      tag: def.tag,
    });
  }

  return { quotes, timestamps, mismatchCount, rowCount: rows.length };
}

function pickValidUnixTs(...candidates: Array<unknown>): number {
  for (const c of candidates) {
    if (c === undefined || c === null || c === '-' || c === '') continue;
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

async function fetchEastmoneyStockSnapshot(
  def: EastmoneyTargetDef,
  ts: number,
  proxyBaseUrl?: string,
  endpointKind: 'em-push2delay' | 'em-push2' = 'em-push2'
): Promise<{ quote: CoreIndexQuote; rawTs: number; log: MarketDebugLog }> {
  const host = endpointKind === 'em-push2delay' ? 'push2delay.eastmoney.com' : 'push2.eastmoney.com';
  if (isEastmoneyDomainTripped(host)) {
    const reason = `${host} 已触发熔断，跳过单只补拉`;
    return {
      quote: buildUnavailableQuote(def, reason),
      rawTs: 0,
      log: {
        id: `em-${def.id}-${ts}`,
        timestamp: formatShortTime(),
        source: `东财补拉 ${def.name} (${host})`,
        url: host,
        status: 'TRIPPED',
        rawPreview: reason,
        parsedSummary: reason,
        ok: false,
      },
    };
  }
  const ep = getEndpointUrl(
    endpointKind,
    `/api/qt/stock/get?ut=${EM_UT_TOKEN}&invt=2&fltt=2&fields=${EM_SNAPSHOT_FIELDS}&secid=${encodeURIComponent(def.secid)}&_=${ts}`,
    proxyBaseUrl
  );

  try {
    const { res, attempts } = await httpGetTextWithRetry(
      ep.url,
      { headers: ep.headers, timeoutMs: 7000 },
      2,
      [250, 600]
    );
    if (!res.ok) {
      const reason = `HTTP ${res.status} (尝试${attempts}次)`;
      return {
        quote: buildUnavailableQuote(def, `东财接口请求失败（${reason}）`),
        rawTs: 0,
        log: {
          id: `em-${def.id}-${ts}`,
          timestamp: formatShortTime(),
          source: `东财补拉 ${def.name} (${def.secid})`,
          url: ep.url,
          status: res.status,
          rawPreview: res.text.slice(0, 220),
          parsedSummary: `请求失败：${reason}`,
          ok: false,
        },
      };
    }

    const json = JSON.parse(res.text) as {
      rc?: number;
      data?: {
        f43?: number | string;
        f44?: number | string;
        f45?: number | string;
        f46?: number | string;
        f57?: string;
        f58?: string;
        f60?: number | string;
        f86?: number | string;
        f124?: number | string;
        f169?: number | string;
        f170?: number | string;
      } | null;
    };

    const d = json?.data;
    if (!d) {
      return {
        quote: buildUnavailableQuote(def, `东财返回空数据（rc=${String(json?.rc ?? 'unknown')}）`),
        rawTs: 0,
        log: {
          id: `em-${def.id}-${ts}`,
          timestamp: formatShortTime(),
          source: `东财补拉 ${def.name} (${def.secid})`,
          url: ep.url,
          status: res.status,
          rawPreview: res.text.slice(0, 220),
          parsedSummary: `data 为空 (rc=${String(json?.rc ?? 'unknown')})`,
          ok: false,
        },
      };
    }

    const officialName = String(d.f58 || '').trim();
    const nameCheck = validateEastmoneyOfficialName(def, officialName);
    if (!nameCheck.ok) {
      return {
        quote: buildUnavailableQuote(def, nameCheck.reason || '标的映射异常', {
          officialName,
          mappingMismatch: true,
        }),
        rawTs: 0,
        log: {
          id: `em-${def.id}-${ts}`,
          timestamp: formatShortTime(),
          source: `东财补拉 ${def.name} (${def.secid})`,
          url: ep.url,
          status: res.status,
          rawPreview: res.text.slice(0, 220),
          parsedSummary: nameCheck.reason || '标的映射异常',
          ok: false,
        },
      };
    }

    const rawPriceVal = d.f43;
    const rawPriceNum = Number(rawPriceVal);
    const prevClose = Number(d.f60);
    const hasValidPrevClose = Number.isFinite(prevClose) && prevClose > 0;
    const isPreMarketZero =
      rawPriceVal === '-' ||
      rawPriceVal === '' ||
      rawPriceVal === null ||
      rawPriceVal === undefined ||
      !Number.isFinite(rawPriceNum) ||
      rawPriceNum <= 0;

    if (!hasValidPrevClose) {
      const reason = `价格字段无效 (f43=${String(d.f43)}, f60=${String(d.f60)})`;
      return {
        quote: buildUnavailableQuote(def, reason, { officialName }),
        rawTs: 0,
        log: {
          id: `em-${def.id}-${ts}`,
          timestamp: formatShortTime(),
          source: `东财补拉 ${def.name} (${def.secid})`,
          url: ep.url,
          status: res.status,
          rawPreview: res.text.slice(0, 220),
          parsedSummary: reason,
          ok: false,
        },
      };
    }

    const price = isPreMarketZero ? prevClose : rawPriceNum;
    const changePct = isPreMarketZero ? 0 : verifiedChangePct(price, prevClose);
    const reportedPct = Number(d.f170);

    // Compatible timestamp read: stock/get returns f86 (while f124 may be '-'), ulist.np/get returns f124
    const rawTs = pickValidUnixTs(d.f86, d.f124);
    const bjt = formatBeijingFromF124(rawTs);
    const session = isPreMarketZero
      ? { isTrading: false, statusLabel: '未开盘' }
      : bjt.valid
        ? computeSessionStatus(def.kind, bjt.date, bjt.hhmm)
        : { isTrading: false, statusLabel: '时间缺失' };

    const quote: CoreIndexQuote = {
      id: def.id,
      symbol: def.symbol,
      name: def.name,
      marketType: def.marketType,
      price,
      prevClose,
      open: parsePositiveFloat(d.f46),
      high: parsePositiveFloat(d.f44),
      low: parsePositiveFloat(d.f45),
      allTimeHigh: 0,
      changePct,
      quoteTime: bjt.valid ? `${bjt.full} 北京时间` : '',
      quoteDate: bjt.date,
      statusLabel: session.statusLabel,
      isTrading: session.isTrading,
      source: 'eastmoney',
      secid: def.secid,
      officialName,
      unit: def.unit,
      tag: def.tag,
    };

    const log: MarketDebugLog = {
      id: `em-${def.id}-${ts}`,
      timestamp: bjt.valid ? bjt.full : '时间戳缺失',
      source: `东财补拉 ${def.name} (${def.secid})`,
      url: ep.url,
      status: res.status,
      rawPreview: res.text.slice(0, 240),
      parsedSummary: `f58=${officialName} | f43=${price} | f60=${prevClose} | f170=${Number.isFinite(reportedPct) ? `${reportedPct}%` : `${(changePct * 100).toFixed(2)}%`} | f124/f86=${bjt.valid ? bjt.full : '缺失'}`,
      ok: true,
    };
    return { quote, rawTs: bjt.valid ? rawTs : 0, log };
  } catch (err) {
    const reason = describeError(err);
    return {
      quote: buildUnavailableQuote(def, `东财请求异常：${reason}`),
      rawTs: 0,
      log: {
        id: `em-${def.id}-${ts}`,
        timestamp: formatShortTime(),
        source: `东财补拉 ${def.name} (${def.secid})`,
        url: ep.url,
        status: 'ERR',
        rawPreview: reason,
        parsedSummary: `请求异常：${reason}`,
        ok: false,
      },
    };
  }
}

const TENCENT_KLINE_MAP: Partial<Record<CoreIndexId, { symbol: string; isUs: boolean }>> = {
  ndx: { symbol: 'us.NDX', isUs: true },
  spx: { symbol: 'us.INX', isUs: true },
  sse: { symbol: 'sh000001', isUs: false },
  csi300: { symbol: 'sh000300', isUs: false },
  chinext: { symbol: 'sz399006', isUs: false },
  star50: { symbol: 'sh000688', isUs: false },
  hsi: { symbol: 'hkHSI', isUs: false },
  hstech: { symbol: 'hkHSTECH', isUs: false },
};

export interface TencentKlineResult {
  symbol: string;
  points: IndexKlinePoint[];
  url: string;
  elapsedMs: number;
  rawPreview: string;
}

export function parseTencentKlinePayload(
  rawText: string,
  symbol: string
): IndexKlinePoint[] {
  const json = JSON.parse(rawText) as {
    code?: number;
    data?: Record<string, { qfqday?: unknown[][]; day?: unknown[][] }>;
  };
  const bucket = json?.data?.[symbol];
  const rows = (Array.isArray(bucket?.qfqday) && bucket.qfqday.length > 0
    ? bucket.qfqday
    : bucket?.day) || [];

  const points: IndexKlinePoint[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const date = String(row[0] ?? '').trim();
    const open = parseFloat(String(row[1] ?? ''));
    const close = parseFloat(String(row[2] ?? ''));
    const high = parseFloat(String(row[3] ?? ''));
    const low = parseFloat(String(row[4] ?? ''));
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
    throw new Error(`腾讯财经未返回 ${symbol} 有效日 K 线数据`);
  }

  return points;
}

/**
 * Fetch daily OHLC K-lines from Tencent Finance UTF-8 JSON endpoints:
 * - US indices (`us.NDX`, `us.INX`) -> `/appstock/app/usfqkline/get`
 * - A-share / HK indices (`sh000001`, `sh000300`, `sz399006`, `sh000688`, `hkHSI`, `hkHSTECH`) ->
 *   1. `proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get`
 *   2. `web.ifzq.gtimg.cn/appstock/app/kline/kline`
 *   3. `web.ifzq.gtimg.cn/appstock/app/fqkline/get`
 */
export async function fetchTencentDailyKline(
  indexId: CoreIndexId,
  limit = 500
): Promise<TencentKlineResult> {
  const mapping = TENCENT_KLINE_MAP[indexId];
  if (!mapping) {
    throw new Error(`暂不支持该标的的腾讯历史日 K 线（外汇/贵金属暂缺日K源）`);
  }

  const ts = Date.now();
  const candidates: Array<{ kind: 'qq-proxy' | 'qq-kline'; path: string }> = mapping.isUs
    ? [
        {
          kind: 'qq-kline',
          path: `/appstock/app/usfqkline/get?param=${mapping.symbol},day,,,${limit},qfq&_=${ts}`,
        },
      ]
    : [
        {
          kind: 'qq-proxy',
          path: `/ifzqgtimg/appstock/app/newfqkline/get?param=${mapping.symbol},day,,,${limit},qfq&_=${ts}`,
        },
        {
          kind: 'qq-kline',
          path: `/appstock/app/kline/kline?param=${mapping.symbol},day,,,${limit}&_=${ts}`,
        },
        {
          kind: 'qq-kline',
          path: `/appstock/app/fqkline/get?param=${mapping.symbol},day,,,${limit},qfq&_=${ts}`,
        },
      ];

  let lastErr = '';
  for (const cand of candidates) {
    const ep = getEndpointUrl(cand.kind, cand.path);
    const start = Date.now();
    try {
      const { res } = await httpGetTextWithRetry(
        ep.url,
        { headers: ep.headers, timeoutMs: 8500 },
        1,
        300
      );
      const elapsedMs = Date.now() - start;
      if (!res.ok) {
        lastErr = `腾讯 K 线接口返回 HTTP ${res.status} (${mapping.symbol})`;
        logDebug({
          id: `qq-kline-try-${mapping.symbol}-${ts}`,
          timestamp: formatShortTime(),
          source: `腾讯K线尝试 (${mapping.symbol})`,
          url: ep.url,
          status: res.status,
          rawPreview: res.text.slice(0, 160),
          parsedSummary: `HTTP ${res.status}，尝试下一备用路由`,
          ok: false,
        });
        continue;
      }
      const points = parseTencentKlinePayload(res.text, mapping.symbol);
      return {
        symbol: mapping.symbol,
        points,
        url: ep.url,
        elapsedMs,
        rawPreview: res.text.slice(0, 220),
      };
    } catch (err) {
      lastErr = describeError(err);
      logDebug({
        id: `qq-kline-try-${mapping.symbol}-${ts}`,
        timestamp: formatShortTime(),
        source: `腾讯K线尝试 (${mapping.symbol})`,
        url: ep.url,
        status: 'ERR',
        rawPreview: lastErr,
        parsedSummary: `请求异常（${lastErr}），尝试下一备用路由`,
        ok: false,
      });
    }
  }

  throw new Error(lastErr || `腾讯 K 线接口全部路由失败 (${mapping.symbol})`);
}

async function fetchTencentKlineHigh(
  def: EastmoneyTargetDef,
  ts: number
): Promise<{ id: CoreIndexId; info: HistoricalHighInfo | null; log: MarketDebugLog }> {
  const mapping = TENCENT_KLINE_MAP[def.id];
  if (!mapping) {
    return {
      id: def.id,
      info: null,
      log: {
        id: `qq-kline-${def.id}-${ts}`,
        timestamp: formatShortTime(),
        source: `腾讯K线 ${def.name}`,
        url: '',
        status: 'SKIP',
        rawPreview: '外汇/贵金属无腾讯日K接口',
        parsedSummary: '跳过（无腾讯日K源）',
        ok: false,
      },
    };
  }

  try {
    const res = await fetchTencentDailyKline(def.id, 500);
    let bestHigh = 0;
    let bestDate = '';
    for (const p of res.points) {
      if (Number.isFinite(p.high) && p.high > bestHigh) {
        bestHigh = p.high;
        bestDate = p.date;
      }
    }
    const ok = bestHigh > 0;
    return {
      id: def.id,
      info: ok
        ? { high: bestHigh, highDate: bestDate, highSource: `腾讯日K(${res.symbol}·${res.points.length}日)` }
        : null,
      log: {
        id: `qq-kline-${def.id}-${ts}`,
        timestamp: formatShortTime(),
        source: `腾讯K线 ${def.name} (${res.symbol})`,
        url: res.url,
        status: `${res.elapsedMs}ms`,
        rawPreview: res.rawPreview,
        parsedSummary: ok
          ? `方式=腾讯JSON(${transportTag()}) | 耗时=${res.elapsedMs}ms | ${res.points.length}根 | 最高=${bestHigh} (${bestDate})`
          : '未解析到有效K线高点',
        ok,
      },
    };
  } catch (err) {
    const reason = describeError(err);
    return {
      id: def.id,
      info: null,
      log: {
        id: `qq-kline-${def.id}-${ts}`,
        timestamp: formatShortTime(),
        source: `腾讯K线 ${def.name} (${mapping.symbol})`,
        url: mapping.isUs
          ? `https://web.ifzq.gtimg.cn/appstock/app/usfqkline/get?param=${mapping.symbol},day,,,500,qfq`
          : `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${mapping.symbol},day,,,500,qfq`,
        status: 'ERR',
        rawPreview: reason,
        parsedSummary: `失败：${reason}`,
        ok: false,
      },
    };
  }
}

async function runBatched<T, R>(
  items: T[],
  batchSize: number,
  gapMs: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const chunkRes = await Promise.all(chunk.map(worker));
    results.push(...chunkRes);
    if (i + batchSize < items.length && gapMs > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, gapMs));
    }
  }
  return results;
}

// --- Eastmoney Same-Domain Circuit Breaker ---
const EM_CIRCUIT_COOLDOWN_MS = 60_000;
const emDomainCircuitMap = new Map<string, { consecutiveFailures: number; trippedUntilMs: number }>();

export function shouldTripEastmoneyError(errMsg: string): boolean {
  const lower = errMsg.toLowerCase();
  return (
    lower.includes('unexpected end of stream') ||
    lower.includes('eofexception') ||
    lower.includes('stream')
  );
}

export function isEastmoneyDomainTripped(host: string, nowMs = Date.now()): boolean {
  const st = emDomainCircuitMap.get(host);
  if (!st) return false;
  if (st.trippedUntilMs > nowMs) return true;
  if (st.trippedUntilMs > 0) {
    emDomainCircuitMap.set(host, { consecutiveFailures: 0, trippedUntilMs: 0 });
  }
  return false;
}

export function recordEastmoneyDomainFailure(host: string, errMsg: string, nowMs = Date.now()): boolean {
  const prev = emDomainCircuitMap.get(host) || { consecutiveFailures: 0, trippedUntilMs: 0 };
  const nextFailures = prev.consecutiveFailures + 1;
  const shouldTrip = shouldTripEastmoneyError(errMsg) || nextFailures >= 2;
  emDomainCircuitMap.set(host, {
    consecutiveFailures: nextFailures,
    trippedUntilMs: shouldTrip ? nowMs + EM_CIRCUIT_COOLDOWN_MS : prev.trippedUntilMs,
  });
  return shouldTrip;
}

export function resetEastmoneyDomainCircuit(host?: string): void {
  if (host) {
    emDomainCircuitMap.delete(host);
  } else {
    emDomainCircuitMap.clear();
  }
}

// --- Persistent Market Quote Cache (localStorage) ---
const MARKET_CACHE_STORAGE_KEY = 'nasdaq_fund_market_cache_v1';

export function loadCachedMarketQuotes(): Map<CoreIndexId, CoreIndexQuote> {
  const map = new Map<CoreIndexId, CoreIndexQuote>();
  try {
    if (typeof localStorage === 'undefined') return map;
    const raw = localStorage.getItem(MARKET_CACHE_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, CoreIndexQuote>;
    if (!parsed || typeof parsed !== 'object') return map;
    for (const [k, v] of Object.entries(parsed)) {
      if (v && v.id && v.source !== 'unavailable' && Number.isFinite(v.price) && v.price > 0) {
        map.set(k as CoreIndexId, v);
      }
    }
  } catch {
    // ignore storage errors
  }
  return map;
}

export function saveCachedMarketQuotes(quotes: CoreIndexQuote[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const existing = loadCachedMarketQuotes();
    for (const q of quotes) {
      if (q && q.source !== 'unavailable' && Number.isFinite(q.price) && q.price > 0 && !q.error && !q.mappingMismatch) {
        existing.set(q.id, q);
      }
    }
    const obj: Record<string, CoreIndexQuote> = {};
    for (const [k, v] of existing.entries()) {
      obj[k] = v;
    }
    localStorage.setItem(MARKET_CACHE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage errors
  }
}

// --- Tencent Finance Primary Snapshot (8 Core Indices) ---
export const TENCENT_INDEX_CODE_MAP: Partial<Record<CoreIndexId, string>> = {
  ndx: 'usNDX',
  spx: 'usINX',
  sse: 'sh000001',
  csi300: 'sh000300',
  chinext: 'sz399006',
  star50: 'sh000688',
  hsi: 'hkHSI',
  hstech: 'hkHSTECH',
};

function parseUsEasternToUnixSec(dateTimeStr: string): number {
  const m = dateTimeStr.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return 0;
  const [, y, mo, d, hh, mm, ss] = m;
  const utcGuessMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss));
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(new Date(utcGuessMs)).map((p) => [p.type, p.value]));
    const nyHr = parts.hour === '24' ? '00' : parts.hour;
    const nyAtGuessMs = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(nyHr),
      Number(parts.minute),
      Number(parts.second)
    );
    const offsetMs = nyAtGuessMs - utcGuessMs;
    return Math.floor((utcGuessMs - offsetMs) / 1000);
  } catch {
    // Fallback EST UTC-5
    return Math.floor((utcGuessMs + 5 * 3600 * 1000) / 1000);
  }
}

function parseAsiaShanghaiToUnixSec(raw: string): number {
  // Format A-share: YYYYMMDDHHmmss
  let m = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (m) {
    const [, y, mo, d, hh, mm, ss] = m;
    const utcMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh) - 8, Number(mm), Number(ss));
    return Math.floor(utcMs / 1000);
  }
  // Format HK: YYYY/MM/DD HH:mm:ss or YYYY-MM-DD HH:mm:ss
  m = raw.match(/^(\d{4})[/-](\d{2})[/-](\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (m) {
    const [, y, mo, d, hh, mm, ss] = m;
    const utcMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh) - 8, Number(mm), Number(ss));
    return Math.floor(utcMs / 1000);
  }
  return 0;
}

export function parseTencentBatchSnapshot(
  rawText: string,
  defs: EastmoneyTargetDef[]
): { quotes: Map<CoreIndexId, CoreIndexQuote>; timestamps: Map<CoreIndexId, number>; rowCount: number } {
  const quotes = new Map<CoreIndexId, CoreIndexQuote>();
  const timestamps = new Map<CoreIndexId, number>();
  let rowCount = 0;

  const codeToDef = new Map<string, EastmoneyTargetDef>();
  for (const def of defs) {
    const qqCode = TENCENT_INDEX_CODE_MAP[def.id];
    if (qqCode) codeToDef.set(qqCode, def);
  }

  const regex = /v_([a-zA-Z0-9_]+)="([^"]*)";/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    const qqCode = match[1];
    const body = match[2];
    rowCount += 1;
    const def = codeToDef.get(qqCode);
    if (!def || !body) continue;

    const parts = body.split('~');
    const officialName = String(parts[1] || def.name).trim();
    const rawPrice = Number(parts[3]);
    const prevClose = Number(parts[4]);
    if (!Number.isFinite(prevClose) || prevClose <= 0) continue;

    const isPreMarketZero = !Number.isFinite(rawPrice) || rawPrice <= 0;
    const price = isPreMarketZero ? prevClose : rawPrice;
    const changePct = isPreMarketZero ? 0 : verifiedChangePct(price, prevClose);

    const rawTimeStr = String(parts[30] || '').trim();
    const rawTs =
      def.kind === 'us'
        ? parseUsEasternToUnixSec(rawTimeStr)
        : parseAsiaShanghaiToUnixSec(rawTimeStr);

    const bjt = formatBeijingFromF124(rawTs);
    if (bjt.valid && rawTs > 0) {
      timestamps.set(def.id, rawTs);
    }
    const session = isPreMarketZero
      ? { isTrading: false, statusLabel: '未开盘' }
      : bjt.valid
        ? computeSessionStatus(def.kind, bjt.date, bjt.hhmm)
        : { isTrading: false, statusLabel: '时间缺失' };

    quotes.set(def.id, {
      id: def.id,
      symbol: def.symbol,
      name: def.name,
      marketType: def.marketType,
      price,
      prevClose,
      open: parsePositiveFloat(parts[5]),
      high: parsePositiveFloat(parts[33]),
      low: parsePositiveFloat(parts[34]),
      allTimeHigh: 0,
      changePct,
      quoteTime: bjt.valid ? `${bjt.full} 北京时间` : '',
      quoteDate: bjt.date,
      statusLabel: session.statusLabel,
      isTrading: session.isTrading,
      source: 'tencent',
      secid: def.secid,
      officialName,
      unit: def.unit,
      tag: def.tag,
    });
  }

  return { quotes, timestamps, rowCount };
}

async function tryEastmoneyBatchOnNode(
  endpointKind: 'em-push2delay' | 'em-push2',
  targetDefs: EastmoneyTargetDef[],
  ts: number,
  proxyBaseUrl: string | undefined,
  quoteMap: Map<CoreIndexId, CoreIndexQuote>,
  tsMap: Map<CoreIndexId, number>,
  debugLogs: MarketDebugLog[]
): Promise<{ mismatchCount: number; batchSucceeded: boolean }> {
  const host = endpointKind === 'em-push2delay' ? 'push2delay.eastmoney.com' : 'push2.eastmoney.com';
  const nodeLabel = endpointKind === 'em-push2delay' ? '东财备用节点 push2delay' : '东财主节点 push2';
  let mismatchCount = 0;

  if (targetDefs.length === 0) return { mismatchCount: 0, batchSucceeded: true };
  if (isEastmoneyDomainTripped(host)) {
    const log: MarketDebugLog = {
      id: `em-trip-${endpointKind}-${ts}`,
      timestamp: formatShortTime(),
      source: `${nodeLabel} (熔断保护)`,
      url: host,
      status: 'TRIPPED',
      rawPreview: `${host} 处于熔断冷却期`,
      parsedSummary: `已熔断跳过请求，保护 IP 不被风控`,
      ok: false,
    };
    debugLogs.push(log);
    logDebug(log);
    return { mismatchCount: 0, batchSucceeded: false };
  }

  const secidsParam = targetDefs.map((d) => d.secid).join(',');
  const batchEp = getEndpointUrl(
    endpointKind,
    `/api/qt/ulist.np/get?ut=${EM_UT_TOKEN}&fltt=2&invt=2&fields=${EM_BATCH_FIELDS}&secids=${secidsParam}&_=${ts}`,
    proxyBaseUrl
  );

  let batchSucceeded = false;
  try {
    const { res, attempts } = await httpGetTextWithRetry(
      batchEp.url,
      { headers: batchEp.headers, timeoutMs: 7000 },
      1,
      [300]
    );
    if (res.ok) {
      resetEastmoneyDomainCircuit(host);
      batchSucceeded = true;
      const parsed = parseEastmoneyBatchSnapshot(res.text, targetDefs);
      for (const [id, q] of parsed.quotes.entries()) {
        if (!quoteMap.has(id)) quoteMap.set(id, q);
      }
      for (const [id, t] of parsed.timestamps.entries()) {
        if (!tsMap.has(id)) tsMap.set(id, t);
      }
      mismatchCount += parsed.mismatchCount;
      const okCount = Array.from(parsed.quotes.values()).filter((q) => q.source === 'eastmoney').length;
      const log: MarketDebugLog = {
        id: `em-batch-${endpointKind}-${ts}`,
        timestamp: formatShortTime(),
        source: `${nodeLabel} ulist.np/get (尝试${attempts}次·${transportTag()})`,
        url: batchEp.url,
        status: res.status,
        rawPreview: res.text.slice(0, 260),
        parsedSummary: `返回 ${parsed.rowCount} 行，成功 ${okCount}/${targetDefs.length}`,
        ok: okCount > 0,
      };
      debugLogs.push(log);
      logDebug(log);
    } else {
      const tripped = recordEastmoneyDomainFailure(host, `HTTP ${res.status}`);
      const log: MarketDebugLog = {
        id: `em-batch-${endpointKind}-${ts}`,
        timestamp: formatShortTime(),
        source: `${nodeLabel} ulist.np/get (尝试${attempts}次·${transportTag()})`,
        url: batchEp.url,
        status: res.status,
        rawPreview: res.text.slice(0, 220),
        parsedSummary: `返回 HTTP ${res.status}${tripped ? '，已触发同域名熔断' : ''}`,
        ok: false,
      };
      debugLogs.push(log);
      logDebug(log);
    }
  } catch (err) {
    const reason = describeError(err);
    const tripped = recordEastmoneyDomainFailure(host, reason);
    const log: MarketDebugLog = {
      id: `em-batch-${endpointKind}-${ts}`,
      timestamp: formatShortTime(),
      source: `${nodeLabel} ulist.np/get (${transportTag()})`,
      url: batchEp.url,
      status: 'ERR',
      rawPreview: reason,
      parsedSummary: `请求异常（${reason}）${tripped ? '，已触发同域名熔断，禁止继续单只连发' : ''}`,
      ok: false,
    };
    debugLogs.push(log);
    logDebug(log);
  }

  // Only do low-concurrency stock/get for targets omitted by batch IF batch succeeded and domain is NOT tripped
  if (batchSucceeded && !isEastmoneyDomainTripped(host)) {
    const stillMissing = targetDefs.filter((d) => !quoteMap.has(d.id));
    if (stillMissing.length > 0) {
      const fallbackResults = await runBatched(stillMissing, 2, 160, (def) =>
        fetchEastmoneyStockSnapshot(def, ts, proxyBaseUrl, endpointKind)
      );
      for (const { quote, rawTs, log } of fallbackResults) {
        debugLogs.push(log);
        logDebug(log);
        if (quote.source === 'eastmoney' && !quote.error) {
          quoteMap.set(quote.id, quote);
          if (rawTs > 0) tsMap.set(quote.id, rawTs);
        } else if (quote.error) {
          recordEastmoneyDomainFailure(host, quote.error);
        }
        if (quote.mappingMismatch) mismatchCount += 1;
      }
    }
  }

  return { mismatchCount, batchSucceeded };
}

export class MarketFetchError extends Error {
  debugLogs: MarketDebugLog[];
  constructor(message: string, debugLogs: MarketDebugLog[]) {
    super(message);
    this.name = 'MarketFetchError';
    this.debugLogs = debugLogs;
  }
}

export function parseSinaFxGoldSnapshot(
  rawText: string,
  defs: EastmoneyTargetDef[]
): { quotes: Map<CoreIndexId, CoreIndexQuote>; timestamps: Map<CoreIndexId, number>; rowCount: number } {
  const quotes = new Map<CoreIndexId, CoreIndexQuote>();
  const timestamps = new Map<CoreIndexId, number>();
  let rowCount = 0;

  const defById = new Map<CoreIndexId, EastmoneyTargetDef>(defs.map((d) => [d.id, d]));
  const vars = new Map<string, string>();
  const regex = /var\s+hq_str_([a-zA-Z0-9_]+)="([^"]*)";/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    vars.set(match[1], match[2]);
    if (match[2]) rowCount += 1;
  }

  const buildQuoteFromSina = (
    def: EastmoneyTargetDef,
    price: number,
    prevClose: number,
    dateStr: string,
    timeStr: string,
    open?: number,
    high?: number,
    low?: number
  ) => {
    if (!Number.isFinite(prevClose) || prevClose <= 0) return;
    const isPreMarketZero = !Number.isFinite(price) || price <= 0;
    const finalPrice = isPreMarketZero ? prevClose : price;
    const changePct = isPreMarketZero ? 0 : verifiedChangePct(finalPrice, prevClose);

    const normalizedDate = dateStr.trim();
    const normalizedTime = timeStr.trim();
    const rawTs =
      normalizedDate && normalizedTime
        ? parseAsiaShanghaiToUnixSec(`${normalizedDate} ${normalizedTime}`)
        : 0;
    const bjt = formatBeijingFromF124(rawTs);
    if (bjt.valid && rawTs > 0) {
      timestamps.set(def.id, rawTs);
    }
    const session = isPreMarketZero
      ? { isTrading: false, statusLabel: '未开盘' }
      : bjt.valid
        ? computeSessionStatus(def.kind, bjt.date, bjt.hhmm)
        : { isTrading: false, statusLabel: '时间缺失' };

    quotes.set(def.id, {
      id: def.id,
      symbol: def.symbol,
      name: def.name,
      marketType: def.marketType,
      price: finalPrice,
      prevClose,
      open,
      high,
      low,
      allTimeHigh: 0,
      changePct,
      quoteTime: bjt.valid ? `${bjt.full} 北京时间` : '',
      quoteDate: bjt.date,
      statusLabel: session.statusLabel,
      isTrading: session.isTrading,
      source: 'sina',
      secid: def.secid,
      officialName: def.name,
      unit: def.unit,
      tag: def.tag,
    });
  };

  // 1. Offshore RMB: fx_susdcnh
  const fxDef = defById.get('usdcnh');
  const fxRaw = vars.get('fx_susdcnh');
  if (fxDef && fxRaw) {
    const p = fxRaw.split(',');
    const price = Number(p[1] || p[8]);
    const prevClose = Number(p[3]);
    const timeStr = String(p[0] || '');
    const dateStr = String(p[17] || '');
    buildQuoteFromSina(
      fxDef,
      price,
      prevClose,
      dateStr,
      timeStr,
      parsePositiveFloat(p[5]),
      parsePositiveFloat(p[6]),
      parsePositiveFloat(p[7])
    );
  }

  // 2. London Gold: hf_XAU
  const xauDef = defById.get('xau');
  const xauRaw = vars.get('hf_XAU');
  if (xauDef && xauRaw) {
    const p = xauRaw.split(',');
    const price = Number(p[0]);
    const prevClose = Number(p[7]);
    const timeStr = String(p[6] || '');
    const dateStr = String(p[12] || '');
    buildQuoteFromSina(
      xauDef,
      price,
      prevClose,
      dateStr,
      timeStr,
      parsePositiveFloat(p[8]),
      parsePositiveFloat(p[4]),
      parsePositiveFloat(p[5])
    );
  }

  // 3. Shanghai Gold: gds_AU9999 (fallback to nf_AU0 if empty)
  const auDef = defById.get('au9999');
  const gdsRaw = vars.get('gds_AU9999');
  if (auDef && gdsRaw) {
    const p = gdsRaw.split(',');
    const price = Number(p[0]);
    const prevClose = Number(p[7]);
    const timeStr = String(p[6] || '');
    const dateStr = String(p[12] || '');
    buildQuoteFromSina(
      auDef,
      price,
      prevClose,
      dateStr,
      timeStr,
      parsePositiveFloat(p[8]),
      parsePositiveFloat(p[4]),
      parsePositiveFloat(p[5])
    );
  }
  if (auDef && !quotes.has('au9999')) {
    const nfRaw = vars.get('nf_AU0');
    if (nfRaw) {
      const p = nfRaw.split(',');
      const price = Number(p[8]);
      const prevClose = Number(p[10]);
      const rawT = String(p[1] || '').trim();
      const timeStr =
        rawT.length === 6 ? `${rawT.slice(0, 2)}:${rawT.slice(2, 4)}:${rawT.slice(4, 6)}` : rawT;
      const dateStr = String(p[17] || '');
      buildQuoteFromSina(
        auDef,
        price,
        prevClose,
        dateStr,
        timeStr,
        parsePositiveFloat(p[2]),
        parsePositiveFloat(p[3]),
        parsePositiveFloat(p[4])
      );
    }
  }

  return { quotes, timestamps, rowCount };
}

/**
 * Hybrid Market Snapshot Fetcher:
 * 1. PRIMARY (8 Core Indices): Tencent Finance `https://qt.gtimg.cn/q=usNDX,usINX,sh000001,sh000300,sz399006,sh000688,hkHSI,hkHSTECH`
 * 2. PRIMARY (FX & Gold): Sina Finance `https://hq.sinajs.cn/list=fx_susdcnh,hf_XAU,gds_AU9999,nf_AU0` (with Referer & User-Agent)
 * 3. FALLBACK: Eastmoney `push2delay.eastmoney.com` -> `push2.eastmoney.com` ONLY for targets still missing,
 *    with strict per-domain circuit breaker (bypassed only on manual retry).
 * 4. PERSISTENT CACHE: Saves all valid quotes to `localStorage`; accurately distinguishes cached fallback vs no-cache failure.
 */
export async function fetchLatestMarketSnapshot(
  current: MarketSnapshot,
  config?: MarketApiConfig
): Promise<MarketSnapshot> {
  const ts = Date.now();
  const debugLogs: MarketDebugLog[] = [];
  const quoteMap = new Map<CoreIndexId, CoreIndexQuote>();
  const tsMap = new Map<CoreIndexId, number>();
  let mismatchCount = 0;

  if (config?.bypassCircuitBreaker) {
    resetEastmoneyDomainCircuit();
  }

  // --- 1. PRIMARY: Tencent Finance Batch for 8 Core Indices ---
  const tencentDefs = EM_TARGET_DEFS.filter((d) => Boolean(TENCENT_INDEX_CODE_MAP[d.id]));
  const qqCodes = tencentDefs.map((d) => TENCENT_INDEX_CODE_MAP[d.id]).join(',');
  const qqEp = getEndpointUrl('qq-qt', `/q=${qqCodes}&_=${ts}`, config?.proxyBaseUrl);

  try {
    const { res, attempts } = await httpGetTextWithRetry(
      qqEp.url,
      { headers: qqEp.headers, timeoutMs: 7000, encoding: 'gbk' },
      1,
      [300]
    );
    if (res.ok) {
      const parsed = parseTencentBatchSnapshot(res.text, tencentDefs);
      for (const [id, q] of parsed.quotes.entries()) quoteMap.set(id, q);
      for (const [id, t] of parsed.timestamps.entries()) tsMap.set(id, t);
      const okCount = parsed.quotes.size;
      const log: MarketDebugLog = {
        id: `qq-batch-${ts}`,
        timestamp: formatShortTime(),
        source: `腾讯主源 qt.gtimg.cn (尝试${attempts}次·${transportTag()})`,
        url: qqEp.url,
        status: res.status,
        rawPreview: res.text.slice(0, 120),
        parsedSummary: `返回 ${parsed.rowCount} 行，成功 ${okCount}/${tencentDefs.length}`,
        ok: okCount > 0,
      };
      debugLogs.push(log);
      logDebug(log);
    } else {
      const log: MarketDebugLog = {
        id: `qq-batch-${ts}`,
        timestamp: formatShortTime(),
        source: `腾讯主源 qt.gtimg.cn (${transportTag()})`,
        url: qqEp.url,
        status: res.status,
        rawPreview: res.text.slice(0, 120),
        parsedSummary: `腾讯接口返回 HTTP ${res.status}，将尝试备用节点`,
        ok: false,
      };
      debugLogs.push(log);
      logDebug(log);
    }
  } catch (err) {
    const reason = describeError(err);
    const log: MarketDebugLog = {
      id: `qq-batch-${ts}`,
      timestamp: formatShortTime(),
      source: `腾讯主源 qt.gtimg.cn (${transportTag()})`,
      url: qqEp.url,
      status: 'ERR',
      rawPreview: reason,
      parsedSummary: `腾讯主源异常（${reason}），将尝试备用节点`,
      ok: false,
    };
    debugLogs.push(log);
    logDebug(log);
  }

  // --- 2. PRIMARY (FX & Gold): Sina Finance Batch ---
  const sinaTargetIds: CoreIndexId[] = ['usdcnh', 'xau', 'au9999'];
  const sinaDefs = EM_TARGET_DEFS.filter((d) => sinaTargetIds.includes(d.id) && !quoteMap.has(d.id));
  if (sinaDefs.length > 0) {
    const sinaEp = getEndpointUrl('sina', `/list=fx_susdcnh,hf_XAU,gds_AU9999,nf_AU0&_=${ts}`, config?.proxyBaseUrl);
    try {
      const { res, attempts } = await httpGetTextWithRetry(
        sinaEp.url,
        { headers: sinaEp.headers, timeoutMs: 7000, encoding: 'gbk' },
        1,
        [300]
      );
      if (res.ok) {
        const parsed = parseSinaFxGoldSnapshot(res.text, sinaDefs);
        for (const [id, q] of parsed.quotes.entries()) quoteMap.set(id, q);
        for (const [id, t] of parsed.timestamps.entries()) tsMap.set(id, t);
        const okCount = parsed.quotes.size;
        const log: MarketDebugLog = {
          id: `sina-fx-gold-${ts}`,
          timestamp: formatShortTime(),
          source: `新浪主源 hq.sinajs.cn (尝试${attempts}次·${transportTag()})`,
          url: sinaEp.url,
          status: res.status,
          rawPreview: res.text.slice(0, 120),
          parsedSummary: `返回 ${parsed.rowCount} 行，成功 ${okCount}/${sinaDefs.length}（离岸人民币/伦敦金/上海金）`,
          ok: okCount > 0,
        };
        debugLogs.push(log);
        logDebug(log);
      } else {
        const log: MarketDebugLog = {
          id: `sina-fx-gold-${ts}`,
          timestamp: formatShortTime(),
          source: `新浪主源 hq.sinajs.cn (${transportTag()})`,
          url: sinaEp.url,
          status: res.status,
          rawPreview: res.text.slice(0, 120),
          parsedSummary: `新浪接口返回 HTTP ${res.status}，将尝试东财备用节点`,
          ok: false,
        };
        debugLogs.push(log);
        logDebug(log);
      }
    } catch (err) {
      const reason = describeError(err);
      const log: MarketDebugLog = {
        id: `sina-fx-gold-${ts}`,
        timestamp: formatShortTime(),
        source: `新浪主源 hq.sinajs.cn (${transportTag()})`,
        url: sinaEp.url,
        status: 'ERR',
        rawPreview: reason,
        parsedSummary: `新浪主源异常（${reason}），将尝试东财备用节点`,
        ok: false,
      };
      debugLogs.push(log);
      logDebug(log);
    }
  }

  // --- 3. FALLBACK: Eastmoney push2delay -> push2 ONLY for targets still missing ---
  const remainingForEm1 = EM_TARGET_DEFS.filter((d) => !quoteMap.has(d.id));
  if (remainingForEm1.length > 0) {
    const r1 = await tryEastmoneyBatchOnNode(
      'em-push2delay',
      remainingForEm1,
      ts,
      config?.proxyBaseUrl,
      quoteMap,
      tsMap,
      debugLogs
    );
    mismatchCount += r1.mismatchCount;
  }

  const remainingForEm2 = EM_TARGET_DEFS.filter((d) => !quoteMap.has(d.id));
  if (remainingForEm2.length > 0) {
    const r2 = await tryEastmoneyBatchOnNode(
      'em-push2',
      remainingForEm2,
      ts,
      config?.proxyBaseUrl,
      quoteMap,
      tsMap,
      debugLogs
    );
    mismatchCount += r2.mismatchCount;
  }

  // --- 4. Merge with in-memory + localStorage persistent cache ---
  const persistedCache = loadCachedMarketQuotes();
  const prevQuoteMap = new Map<CoreIndexId, CoreIndexQuote>(persistedCache);
  for (const q of current.indices || []) {
    if (q && q.source !== 'unavailable' && q.price > 0) {
      prevQuoteMap.set(q.id, q);
    }
  }

  let cachedFallbackCount = 0;
  let uncachedFailureCount = 0;

  const orderedIndices: CoreIndexQuote[] = EM_TARGET_DEFS.map((def) => {
    const fresh = quoteMap.get(def.id);
    if (fresh && fresh.source !== 'unavailable' && !fresh.error) {
      return fresh;
    }
    const cached = prevQuoteMap.get(def.id);
    if (cached && cached.source !== 'unavailable' && cached.price > 0 && !fresh?.mappingMismatch) {
      cachedFallbackCount += 1;
      return {
        ...cached,
        error: fresh?.error || '行情节点暂不可用，已展示缓存',
      };
    }
    uncachedFailureCount += 1;
    return fresh || buildUnavailableQuote(def, '暂无本地缓存，请重试');
  });

  // Persist all freshly succeeded quotes to localStorage
  const freshSucceeded = orderedIndices.filter((q) => q.source !== 'unavailable' && !q.error && !q.mappingMismatch && q.price > 0);
  if (freshSucceeded.length > 0) {
    saveCachedMarketQuotes(freshSucceeded);
  }

  const succeededDefs = EM_TARGET_DEFS.filter((def) => {
    const q = quoteMap.get(def.id);
    return Boolean(q && q.source !== 'unavailable' && !q.error);
  });

  const hasAnyValidQuote = orderedIndices.some((q) => q.source !== 'unavailable' && q.price > 0);
  if (succeededDefs.length === 0 && !hasAnyValidQuote) {
    const sampleErr = orderedIndices.find((q) => q.error)?.error || '未知网络错误';
    throw new MarketFetchError(
      `全市场行情拉取失败（${transportTag()}）：${sampleErr}`,
      debugLogs
    );
  }

  // --- 5. Dynamic 500-day K-line high via Tencent Finance UTF-8 JSON (low concurrency 2) ---
  const klineDefs = succeededDefs.filter((d) => Boolean(TENCENT_KLINE_MAP[d.id]));
  const klineResults = await runBatched(klineDefs, 2, 120, (def) => fetchTencentKlineHigh(def, ts));

  for (const kr of klineResults) {
    debugLogs.push(kr.log);
    logDebug(kr.log);
    const quote = quoteMap.get(kr.id);
    if (quote && kr.info) {
      quote.allTimeHigh = Math.max(kr.info.high, quote.price);
      quote.highDate = kr.info.highDate;
      quote.highSource = kr.info.highSource;
      const idx = orderedIndices.findIndex((o) => o.id === kr.id);
      if (idx >= 0) orderedIndices[idx] = { ...quote };
    }
  }
  saveCachedMarketQuotes(orderedIndices);

  const ndx = orderedIndices.find((q) => q.id === 'ndx');
  const fx = orderedIndices.find((q) => q.id === 'usdcnh');
  const failedQuotes = orderedIndices.filter((q) => Boolean(q.error) || q.source === 'unavailable' || Boolean(q.mappingMismatch));
  const failedCount = failedQuotes.length;

  let maxTs = 0;
  for (const t of tsMap.values()) {
    if (t > maxTs) maxTs = t;
  }
  const latestBjt = formatBeijingFromF124(maxTs);
  const latestQuoteTime = latestBjt.valid ? latestBjt.hhmm : current.lastUpdated;

  const dataSource: MarketSnapshot['dataSource'] =
    succeededDefs.length === EM_TARGET_DEFS.length ? 'tencent+sina' : 'partial';

  const failedNames = failedQuotes.slice(0, 3).map((q) => q.name).join('、');
  const cacheHint =
    cachedFallbackCount > 0 && uncachedFailureCount === 0
      ? '已展示缓存，点此重试'
      : cachedFallbackCount === 0
        ? '暂无本地缓存，请重试'
        : '部分暂无缓存，请重试';

  return {
    ndxPrice: ndx && ndx.source !== 'unavailable' ? ndx.price : 0,
    ndxAllTimeHigh: ndx && ndx.source !== 'unavailable' ? ndx.allTimeHigh : 0,
    ndxChangePct: ndx && ndx.source !== 'unavailable' ? ndx.changePct : 0,
    ndxFuturesChangePct: current.ndxFuturesChangePct,
    usdCnhPrice: fx && fx.source !== 'unavailable' ? fx.price : 0,
    usdCnhChangePct: fx && fx.source !== 'unavailable' ? fx.changePct : 0,
    indices: orderedIndices,
    lastUpdated: latestQuoteTime,
    dataSource,
    errorMessage:
      failedCount > 0
        ? `有 ${failedCount} 个标的异常（${failedNames}${failedCount > 3 ? '等' : ''}）${mismatchCount > 0 ? `（含 ${mismatchCount} 个映射异常）` : ''}，${cacheHint}`
        : undefined,
    debugLogs,
  };
}

const LSJZ_TIMEOUT_MS = 10_000;
const LSJZ_RETRY_DELAYS_MS = [600, 1500];

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatBeijingDateFromMs(epochMs: number): string {
  const bj = new Date(epochMs + 8 * 3600 * 1000);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parse `var Data_netWorthTrend = [...];` from Eastmoney static CDN `pingzhongdata/{code}.js`.
 * Extracts the latest 2 official unit NAV points (DWJZ equivalent) sorted chronologically.
 */
export function parsePingzhongdataNetWorthTrend(jsText: string): {
  unitNav: number;
  prevUnitNav: number;
  navDate: string;
  dailyChangePct: number;
  reportedGrowthPct?: number;
  navHistory: Array<{ date: string; nav: number }>;
} {
  const m = jsText.match(/var\s+Data_netWorthTrend\s*=\s*(\[[\s\S]*?\])\s*;/);
  if (!m || !m[1]) {
    throw new Error('pingzhongdata 未包含 Data_netWorthTrend 字段');
  }
  let arr: Array<{ x?: number; y?: number; equityReturn?: number }>;
  try {
    arr = JSON.parse(m[1]);
  } catch (err) {
    throw new Error(`pingzhongdata JSON 解析失败: ${describeError(err)}`);
  }
  if (!Array.isArray(arr) || arr.length === 0) {
    throw new Error('pingzhongdata 净值数组为空');
  }
  const latest = arr[arr.length - 1];
  const prev = arr.length >= 2 ? arr[arr.length - 2] : undefined;
  const unitNav = Number(latest?.y);
  const prevUnitNav = prev ? Number(prev.y) : Number.NaN;
  const navDate = latest?.x && Number.isFinite(latest.x) ? formatBeijingDateFromMs(latest.x) : '';
  const reportedGrowthPct =
    latest?.equityReturn !== undefined && Number.isFinite(Number(latest.equityReturn))
      ? Number(latest.equityReturn) / 100
      : undefined;

  if (!Number.isFinite(unitNav) || unitNav <= 0 || !navDate) {
    throw new Error('pingzhongdata 末尾净值字段无效');
  }
  const dailyChangePct =
    Number.isFinite(prevUnitNav) && prevUnitNav > 0
      ? (unitNav - prevUnitNav) / prevUnitNav
      : reportedGrowthPct !== undefined
        ? reportedGrowthPct
        : 0;

  const navHistory: Array<{ date: string; nav: number }> = [];
  for (const pt of arr.slice(-15)) {
    const d = pt?.x && Number.isFinite(pt.x) ? formatBeijingDateFromMs(pt.x) : '';
    const v = Number(pt?.y);
    if (d && Number.isFinite(v) && v > 0) {
      navHistory.push({ date: d, nav: roundTo(v, 4) });
    }
  }

  return {
    unitNav: roundTo(unitNav, 4),
    prevUnitNav: Number.isFinite(prevUnitNav) && prevUnitNav > 0 ? roundTo(prevUnitNav, 4) : roundTo(unitNav, 4),
    navDate,
    dailyChangePct,
    reportedGrowthPct,
    navHistory,
  };
}

/**
 * Fallback static CDN official NAV fetcher (`https://fund.eastmoney.com/pingzhongdata/{code}.js`).
 * Rarely rate-limited and returns full official unit NAV series in one cached JS file.
 */
async function fetchOfficialNavFromPingzhongdata(
  fundCode: string,
  lsjzRetries: number,
  startedAt: number
): Promise<OfficialNavResult> {
  const ts = Date.now();
  const ep = getEndpointUrl('em-cdn', `/pingzhongdata/${encodeURIComponent(fundCode)}.js?v=${ts}`);
  const res = await httpGetText(ep.url, { headers: ep.headers, timeoutMs: LSJZ_TIMEOUT_MS });
  const durationMs = Date.now() - startedAt;

  if (!res.ok) {
    const log: MarketDebugLog = {
      id: `pzd-${fundCode}-${ts}`,
      timestamp: formatShortTime(),
      source: `pingzhongdata (${fundCode}·${transportTag()})`,
      url: ep.url,
      status: res.status,
      rawPreview: res.text.slice(0, 180),
      parsedSummary: `备用源失败 HTTP ${res.status} · 耗时 ${durationMs}ms · lsjz重试 ${lsjzRetries}次`,
      ok: false,
    };
    logDebug(log);
    throw new Error(`基金 ${fundCode} 主备净值源均失败 (CDN HTTP ${res.status})`);
  }

  const parsed = parsePingzhongdataNetWorthTrend(res.text);
  const log: MarketDebugLog = {
    id: `pzd-${fundCode}-${ts}`,
    timestamp: formatShortTime(),
    source: `pingzhongdata (${fundCode}·备用CDN·${durationMs}ms·重试${lsjzRetries}次)`,
    url: ep.url,
    status: res.status,
    rawPreview: `Data_netWorthTrend[-1]: y=${parsed.unitNav}, date=${parsed.navDate}`,
    parsedSummary: `[备用源 pingzhongdata] DWJZ=${parsed.unitNav}, prev=${parsed.prevUnitNav}, FSRQ=${parsed.navDate}, chg=${(parsed.dailyChangePct * 100).toFixed(2)}% · ${durationMs}ms · lsjz重试${lsjzRetries}次`,
    ok: true,
  };
  logDebug(log);

  return {
    fundCode,
    unitNav: parsed.unitNav,
    prevUnitNav: parsed.prevUnitNav,
    navDate: parsed.navDate,
    dailyChangePct: parsed.dailyChangePct,
    reportedGrowthPct: parsed.reportedGrowthPct,
    navSource: 'pingzhongdata',
    durationMs,
    retries: lsjzRetries,
    navHistory: parsed.navHistory,
    log,
  };
}

/**
 * Official historical NAV endpoint (`https://api.fund.eastmoney.com/f10/lsjz`):
 * - Light refresh uses `pageSize=5` to minimize payload & tail latency.
 * - Timeout relaxed to 10,000ms with `Referer: https://fundf10.eastmoney.com/`.
 * - Auto-retries 2 times with exponential backoff (600ms, 1500ms).
 * - On persistent failure/timeout, seamlessly falls back to static CDN `pingzhongdata/{code}.js`.
 */
export async function fetchOfficialFundNav(fundCode: string): Promise<OfficialNavResult> {
  const startedAt = Date.now();
  let lastErr: unknown = null;
  let lastStatus = 0;
  let lastUrl = '';

  for (let attempt = 0; attempt <= LSJZ_RETRY_DELAYS_MS.length; attempt++) {
    const ts = Date.now();
    const ep = getEndpointUrl(
      'em-fund',
      `/f10/lsjz?fundCode=${encodeURIComponent(fundCode)}&pageIndex=1&pageSize=5&_t=${ts}`
    );
    lastUrl = ep.url;
    try {
      const res = await httpGetText(ep.url, { headers: ep.headers, timeoutMs: LSJZ_TIMEOUT_MS });
      lastStatus = res.status;
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = JSON.parse(res.text) as {
        Data?: {
          LSJZList?: Array<{
            FSRQ?: string;
            DWJZ?: string;
            LJJZ?: string;
            JZZZL?: string;
          }>;
        };
      };
      const list = json?.Data?.LSJZList || [];
      if (list.length === 0) {
        throw new Error('LSJZList 为空');
      }

      const latest = list[0];
      const prev = list[1];
      const unitNav = parseFloat(latest.DWJZ || '');
      const navDate = String(latest.FSRQ || '').trim();
      const prevUnitNav = prev ? parseFloat(prev.DWJZ || '') : Number.NaN;
      const reportedPct =
        latest.JZZZL !== undefined && latest.JZZZL !== '' ? parseFloat(latest.JZZZL) / 100 : undefined;

      if (!Number.isFinite(unitNav) || unitNav <= 0 || !navDate) {
        throw new Error('DWJZ/FSRQ 字段无效');
      }

      const dailyChangePct =
        Number.isFinite(prevUnitNav) && prevUnitNav > 0
          ? (unitNav - prevUnitNav) / prevUnitNav
          : reportedPct !== undefined && Number.isFinite(reportedPct)
            ? reportedPct
            : 0;
      const durationMs = Date.now() - startedAt;

      const log: MarketDebugLog = {
        id: `lsjz-${fundCode}-${ts}`,
        timestamp: formatShortTime(),
        source: `lsjz (${fundCode}·主源·${durationMs}ms·重试${attempt}次)`,
        url: ep.url,
        status: res.status,
        rawPreview: res.text.slice(0, 220),
        parsedSummary: `[主源 lsjz] DWJZ=${unitNav} (已忽略LJJZ=${latest.LJJZ}), prev=${prevUnitNav}, FSRQ=${navDate}, chg=${(dailyChangePct * 100).toFixed(2)}% · ${durationMs}ms · 重试${attempt}次`,
        ok: true,
      };
      logDebug(log);

      const navHistory: Array<{ date: string; nav: number }> = [];
      for (const row of list) {
        const d = String(row.FSRQ || '').trim();
        const v = parseFloat(String(row.DWJZ || ''));
        if (d && Number.isFinite(v) && v > 0) {
          navHistory.push({ date: d, nav: roundTo(v, 4) });
        }
      }
      navHistory.sort((a, b) => a.date.localeCompare(b.date));

      return {
        fundCode,
        unitNav: roundTo(unitNav, 4),
        prevUnitNav: Number.isFinite(prevUnitNav) && prevUnitNav > 0 ? roundTo(prevUnitNav, 4) : roundTo(unitNav, 4),
        navDate,
        dailyChangePct,
        reportedGrowthPct: reportedPct,
        navSource: 'lsjz',
        durationMs,
        retries: attempt,
        navHistory,
        log,
      };
    } catch (err) {
      lastErr = err;
      if (attempt < LSJZ_RETRY_DELAYS_MS.length) {
        await sleepMs(LSJZ_RETRY_DELAYS_MS[attempt]);
      }
    }
  }

  // Primary `lsjz` failed after 2 retries -> automatically fall back to static CDN `pingzhongdata/{code}.js`
  try {
    return await fetchOfficialNavFromPingzhongdata(fundCode, LSJZ_RETRY_DELAYS_MS.length, startedAt);
  } catch (fallbackErr) {
    const durationMs = Date.now() - startedAt;
    const primaryMsg = describeError(lastErr);
    const fbMsg = describeError(fallbackErr);
    const log: MarketDebugLog = {
      id: `lsjz-fail-${fundCode}-${Date.now()}`,
      timestamp: formatShortTime(),
      source: `lsjz+CDN (${fundCode}·${durationMs}ms·重试${LSJZ_RETRY_DELAYS_MS.length}次)`,
      url: lastUrl,
      status: lastStatus,
      rawPreview: `主源: ${primaryMsg} | 备用: ${fbMsg}`,
      parsedSummary: `主备均失败 · 耗时 ${durationMs}ms · 重试 ${LSJZ_RETRY_DELAYS_MS.length}次`,
      ok: false,
    };
    logDebug(log);
    throw new Error(`基金 ${fundCode} 净值超时(${primaryMsg})`);
  }
}

/**
 * Concurrency-limited batch queue runner for official NAV sync:
 * strictly caps concurrency (default 2) and waits `batchDelayMs` (default 150ms) between batches.
 */
export async function fetchOfficialNavsQueued(
  codes: string[],
  options?: { concurrency?: number; batchDelayMs?: number }
): Promise<Array<{ code: string; status: 'fulfilled'; value: OfficialNavResult } | { code: string; status: 'rejected'; reason: unknown }>> {
  const concurrency = Math.max(1, options?.concurrency ?? 2);
  const batchDelayMs = Math.max(0, options?.batchDelayMs ?? 150);
  const results: Array<
    | { code: string; status: 'fulfilled'; value: OfficialNavResult }
    | { code: string; status: 'rejected'; reason: unknown }
  > = [];

  for (let i = 0; i < codes.length; i += concurrency) {
    const batch = codes.slice(i, i + concurrency);
    const settled = await Promise.allSettled(batch.map((code) => fetchOfficialFundNav(code)));
    settled.forEach((res, idx) => {
      const code = batch[idx];
      if (res.status === 'fulfilled') {
        results.push({ code, status: 'fulfilled', value: res.value });
      } else {
        results.push({ code, status: 'rejected', reason: res.reason });
      }
    });
    if (i + concurrency < codes.length && batchDelayMs > 0) {
      await sleepMs(batchDelayMs);
    }
  }
  return results;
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
 * Unified historical daily OHLC K-line series via Tencent Finance UTF-8 JSON.
 * - US indices (`us.NDX`, `us.INX`) -> `/appstock/app/usfqkline/get`
 * - A-share / HK indices -> `/appstock/app/fqkline/get`
 * FX / Gold without Tencent daily K-line show a clean explicit notice.
 */
export async function fetchIndexKlineSeries(
  indexId: CoreIndexId,
  range: KlineRange
): Promise<IndexKlineSeries> {
  const limit = RANGE_DAYS[range];
  const def = EM_TARGET_DEFS.find((d) => d.id === indexId);
  if (!def) {
    throw new Error(`未配置标的 ${indexId}`);
  }
  if (!TENCENT_KLINE_MAP[indexId]) {
    throw new Error(`「${def.name}」暂无腾讯日 K 线历史源，实时快照与今开/高/低正常展示`);
  }

  const res = await fetchTencentDailyKline(indexId, limit);

  logDebug({
    id: `qq-detail-kline-${def.id}-${Date.now()}`,
    timestamp: formatShortTime(),
    source: `腾讯详情K线 ${def.name} (${res.symbol})`,
    url: res.url,
    status: `${res.elapsedMs}ms`,
    rawPreview: res.rawPreview,
    parsedSummary: `方式=腾讯JSON(${transportTag()}) | 耗时=${res.elapsedMs}ms | ${res.points.length}根`,
    ok: true,
  });

  return {
    id: indexId,
    range,
    points: res.points,
    sourceLabel: `腾讯财经 (${res.symbol}) · ${res.points.length}日 · ${res.elapsedMs}ms`,
  };
}

export interface FundNavHistoryPoint {
  date: string; // YYYY-MM-DD
  nav: number;  // DWJZ (单位净值)
}

/**
 * Fetch official historical unit NAV series (DWJZ + FSRQ ONLY, never LJJZ)
 * from Eastmoney `api.fund.eastmoney.com/f10/lsjz` sorted ascending by date.
 */
export async function fetchFundNavHistory(
  fundCode: string,
  pageSize = 90
): Promise<FundNavHistoryPoint[]> {
  if (!/^\d{6}$/.test(fundCode)) {
    throw new Error(`无效基金代码：${fundCode}`);
  }
  const ts = Date.now();
  const ep = getEndpointUrl(
    'em-fund',
    `/f10/lsjz?fundCode=${encodeURIComponent(fundCode)}&pageIndex=1&pageSize=${pageSize}&_t=${ts}`
  );
  const { res } = await httpGetTextWithRetry(
    ep.url,
    { headers: ep.headers, timeoutMs: LSJZ_TIMEOUT_MS },
    2,
    600
  );
  if (!res.ok) {
    throw new Error(`基金 ${fundCode} 历史净值拉取失败 (HTTP ${res.status})`);
  }
  let json: {
    Data?: {
      LSJZList?: Array<{ FSRQ?: string; DWJZ?: string }>;
    };
  };
  try {
    json = JSON.parse(res.text);
  } catch (err) {
    throw new Error(`基金 ${fundCode} 历史净值 JSON 解析异常：${describeError(err)}`);
  }

  const list = json?.Data?.LSJZList || [];
  const points: FundNavHistoryPoint[] = [];
  for (const row of list) {
    const date = String(row.FSRQ || '').trim();
    const nav = parseFloat(String(row.DWJZ || ''));
    if (!date || !Number.isFinite(nav) || nav <= 0) continue;
    points.push({ date, nav: roundTo(nav, 4) });
  }
  if (points.length === 0) {
    throw new Error(`基金 ${fundCode} 暂无可用官方历史净值 (DWJZ)`);
  }
  points.sort((a, b) => a.date.localeCompare(b.date));
  return points;
}



