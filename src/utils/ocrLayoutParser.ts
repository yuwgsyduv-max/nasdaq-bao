import type { OcrTextBox } from '../services/offlineOcr';

export interface NormalizedOcrBox extends OcrTextBox {
  nx1: number;
  ny1: number;
  nx2: number;
  ny2: number;
  cx: number;
  cy: number;
  nw: number;
  nh: number;
}

export type HeaderColumnRole =
  | 'name'
  | 'hold_amount'
  | 'daily_profit'
  | 'hold_profit'
  | 'total_profit'
  | 'shares'
  | 'avg_cost';

export interface DetectedHeaderColumn {
  role: HeaderColumnRole;
  label: string;
  cx: number;
  cy: number;
  nx1: number;
  nx2: number;
}

export interface DetectedHeader {
  headerY: number;
  columns: DetectedHeaderColumn[];
  hasHoldProfitCol: boolean;
  hasDailyProfitCol: boolean;
  hasTotalProfitCol: boolean;
  hasAmountCol: boolean;
}

export interface ColumnBuckets {
  amountMaxX: number; // Bucket 1: [0, amountMaxX)
  dailyMaxX: number;  // Bucket 2: [amountMaxX, dailyMaxX)
  holdMaxX: number;   // Bucket 3: [dailyMaxX, holdMaxX)
  // Bucket 4: [holdMaxX, 1.0]
}

export const DEFAULT_ALIPAY_BUCKETS: ColumnBuckets = {
  amountMaxX: 0.30,
  dailyMaxX: 0.54,
  holdMaxX: 0.78,
};

export interface ParsedOcrFundRow {
  fund_name: string;
  fund_code: string; // 6 digits if printed in screenshot, else ''
  share_class: string; // 'A' | 'C' | 'E' | 'H' | 'I' | 'Y' | ''
  asset_type: 'fund' | 'cash';
  hold_amount: number | null;
  hold_profit: number | null; // STRICTLY null when bucket 3 is empty (never shifted!)
  daily_profit: number | null;
  total_profit: number | null; // Bucket 4 cumulative profit (累计收益)
  hold_profit_rate: string | null; // e.g. "+0.52%" / "-2.91%"
  shares: number | null;
  avg_cost: number | null;
  confidence: number;
  lowConfidence: boolean;
  profitMissing: boolean;
  amountMissing: boolean;
  tags: string[];
  rawTexts: string[];
}

export interface LayoutParseResult {
  header: DetectedHeader | null;
  buckets: ColumnBuckets;
  usedFallbackBuckets: boolean;
  normalizedBoxes: NormalizedOcrBox[];
  rows: ParsedOcrFundRow[];
  filteredNoiseCount: number;
}

// Single UI button / chrome words (do NOT include header keywords like 累计收益 / 日收益 / 持有收益!)
const NOISE_EXACT_OR_PATTERN =
  /^(排序|筛选|加仓|减仓|展开|收起|全部|更多|定投|买入|卖出|转换|赎回|查看|详情|持有|行情|收益|工具|我的|发现|理财|自选|基金|更新于|已收盘|净值|去看看|开启|管理|说明|提示|编辑|隐藏|显示|按金额|按收益|收益率|默认排序|总资产|持有总金额|收益明细|交易记录|消息|搜索|返回|关闭|完成|园|荐|热|\+|\s*)$/;

// Tag / badge words (including concatenated tags & ML Kit typos like "基金进阶理财定投金进指数基金@" & "灵活取用")
const TAG_LINE_STRIP_RE =
  /(金选指数基金|金进指数基金|指数基金@?|基金进阶|进阶理财|昨日收益更新|今日收益更新|金额\/占比排序|金额占比排序|占比排序|灵活取用|基金|定投|金选|金进|理财|指数|进阶|稳健|热点|新发|限购|去看看|园|>|›|@|®|©|🎯|◎)/g;

const PROMO_BANNER_RE =
  /(起伏|震荡市|看看什么好|正收益|平滑波动|去看看|猜你喜欢|精选好基|大家都在买|新手入门|理财小课堂|立即查看|一键配置)/;

const AUX_BELOW_ANCHOR_RE =
  /^(占比|昨日收益更新|今日收益更新|收益已更新|净值已更新|更新中|T\+\d|待确认|在途)/;

const CASH_TAG_OR_NAME_RE = /(灵活取用|余额宝|零钱通|朝朝宝|天天宝|小金库|现金宝)/;

const HEADER_KEYWORDS: Array<{ role: HeaderColumnRole; re: RegExp }> = [
  { role: 'daily_profit', re: /(昨日收益|当日收益|日收益|今日收益|昨日盈亏|当日盈亏|今日盈亏)/ },
  { role: 'hold_profit', re: /(持有收益|持仓收益|持有盈亏|持仓盈亏)/ },
  { role: 'total_profit', re: /(累计收益|累计盈亏|总收益)/ },
  { role: 'hold_amount', re: /(持有金额|持仓金额|当前金额|资产金额|市值|金额)/ },
  { role: 'shares', re: /(持有份额|持仓份额|份额)/ },
  { role: 'avg_cost', re: /(成本价|持仓均价|持仓成本|均价|成本)/ },
  { role: 'name', re: /(名称\/金额|基金名称|名称|产品)/ },
];

const SHARE_CLASS_RE = /([ACEHIY])(?:\s*类)?$/i;
const FUND_CODE_RE = /\b(\d{6})\b/;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

/**
 * 1. Normalize pixel bounding boxes into [0, 1] relative coordinates.
 * Fallback safety: if any box contains `\n`, split it evenly vertically into independent line boxes!
 */
export function normalizeBoxes(
  boxes: OcrTextBox[],
  imageWidth: number,
  imageHeight: number
): NormalizedOcrBox[] {
  const w = Math.max(1, imageWidth);
  const h = Math.max(1, imageHeight);
  const out: NormalizedOcrBox[] = [];

  for (const b of boxes) {
    if (!b.text || b.text.trim().length === 0) continue;
    const rawLines = b.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (rawLines.length === 0) continue;

    const totalH = Math.max(1, b.bottom - b.top);
    const sliceH = totalH / rawLines.length;

    rawLines.forEach((lineText, idx) => {
      const top = b.top + idx * sliceH;
      const bottom = b.top + (idx + 1) * sliceH;
      const nx1 = clamp01(b.left / w);
      const ny1 = clamp01(top / h);
      const nx2 = clamp01(b.right / w);
      const ny2 = clamp01(bottom / h);
      out.push({
        text: lineText,
        left: b.left,
        top,
        right: b.right,
        bottom,
        confidence: Number.isFinite(b.confidence) ? b.confidence : 0.85,
        nx1,
        ny1,
        nx2,
        ny2,
        cx: (nx1 + nx2) / 2,
        cy: (ny1 + ny2) / 2,
        nw: Math.max(0, nx2 - nx1),
        nh: Math.max(0, ny2 - ny1),
      });
    });
  }

  return out;
}

/**
 * Check if a line is a tag/badge line (like "基金 进阶理财 定投 金选指数基金" or "灵活取用").
 */
export function isTagLine(text: string): boolean {
  const t = text.replace(/\s+/g, '');
  if (!t) return false;
  if (/灵活取用/.test(t)) return true;
  const remainder = t.replace(TAG_LINE_STRIP_RE, '');
  TAG_LINE_STRIP_RE.lastIndex = 0;
  if (remainder.length === 0) return true;
  if (remainder.length <= 1 && t.length >= 4 && /(基金|进阶|定投|金选|指数|理财)/.test(t)) {
    return true;
  }
  return false;
}

export function isTagOrPromoNoise(text: string): boolean {
  const t = text.replace(/\s+/g, '');
  if (!t) return true;
  if (NOISE_EXACT_OR_PATTERN.test(t)) return true;
  if (AUX_BELOW_ANCHOR_RE.test(t)) return true;
  if (PROMO_BANNER_RE.test(t)) return true;
  if (/^占比\s*[\d.]*%?/.test(t)) return true;
  if (isTagLine(t)) return true;
  return false;
}

/**
 * 2. Clean common ML Kit QDII OCR typos WITHOUT inventing suffixes for suffix-less funds!
 */
export function cleanOcrFundName(raw: string): string {
  let s = raw
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/[·•|丨]+/g, '')
    .replace(/\s+/g, '')
    .trim();

  // Fix (QDIDC / QDIDC / (QDI)C / QDI)C -> (QDII)C, (QDIDA / (QDI)A / QDI)A -> (QDII)A, (DII)A -> (QDII)A
  s = s.replace(/\(?\s*QDID\s*\)?\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(?\s*QDII[I1l|]*\s*\)?\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(?\s*QDI\s*\)?\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(\s*Q?DII\s*\)\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(\s*DII\s*\)\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(QDII\)\s*-\s*LOF/gi, '(QDII-LOF)');
  s = s.replace(/\(QDII([ACEHIY])$/i, '(QDII)$1');
  s = s.replace(/\(\(QDII\)\)/gi, '(QDII)');

  return s.trim();
}

/**
 * Parse a monetary/profit number strictly (excludes `%`, cleans spaces/full-width signs/commas).
 */
export function parseNumberStrict(raw: string): number | null {
  const trimmed = raw
    .replace(/\s+/g, '')
    .replace(/－/g, '-')
    .replace(/＋/g, '+')
    .replace(/，/g, ',')
    .replace(/。/g, '.');
  if (!trimmed || trimmed.includes('%')) return null;
  if (/^--+$/.test(trimmed)) return null;

  const cleaned = trimmed
    .replace(/[¥￥,]/g, '')
    .replace(/元$/g, '')
    .replace(/^\+/, '');

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

function hasExplicitSign(raw: string): boolean {
  const t = raw.trim().replace(/－/g, '-').replace(/＋/g, '+');
  return /^[+-]\s*[¥￥]?\d/.test(t);
}

/**
 * Extract trailing fund share class (`A`, `C`, `E`, `H`, `I`, `Y`), returning '' if none exists.
 */
export function extractShareClass(rawName: string): string {
  const cleaned = cleanOcrFundName(rawName)
    .replace(/[（()）\[\]【】\s]+$/g, '')
    .replace(/\(QDII\)/gi, '')
    .trim();
  const m = cleaned.match(SHARE_CLASS_RE);
  return m ? m[1].toUpperCase() : '';
}

function isPureNumericOrPct(text: string): boolean {
  const t = text
    .replace(/\s+/g, '')
    .replace(/－/g, '-')
    .replace(/＋/g, '+')
    .replace(/[¥￥,]/g, '');
  return /^[+-]?\d+(?:\.\d+)?%?$/.test(t) || /^--+$/.test(t) || /^\d{6}$/.test(t);
}

function looksLikeFundNameText(text: string): boolean {
  const t = text.trim();
  if (t.length < 2) return false;
  if (isPureNumericOrPct(t)) return false;
  if (isTagOrPromoNoise(t)) return false;
  if (/^(昨日|今日|当日|累计|更新|净值|已更新|限购|在途|占比|名称\/金额|金额\/占比)/.test(t)) return false;
  return /[\u4e00-\u9fa5]/.test(t);
}

/**
 * Filter noise boxes (used by callers/tests that inspect filtered counts).
 */
export function filterNoiseBoxes(boxes: NormalizedOcrBox[]): {
  kept: NormalizedOcrBox[];
  removedCount: number;
} {
  const kept: NormalizedOcrBox[] = [];
  let removedCount = 0;
  for (const box of boxes) {
    const t = box.text.replace(/\s+/g, '');
    if (box.cy < 0.06 || box.cy > 0.94) {
      removedCount += 1;
      continue;
    }
    if (box.cy < 0.11 && (/^\d{1,2}:\d{2}$/.test(t) || /^\d{1,3}%$/.test(t) || /^(4G|5G|Wi-?Fi)$/i.test(t))) {
      removedCount += 1;
      continue;
    }
    if (NOISE_EXACT_OR_PATTERN.test(t) || PROMO_BANNER_RE.test(t)) {
      removedCount += 1;
      continue;
    }
    kept.push(box);
  }
  return { kept, removedCount };
}

/**
 * Detect 4-column table header row (`名称/金额` | `日收益` | `持有收益` | `累计收益`).
 */
export function detectHeaderColumns(boxes: NormalizedOcrBox[]): DetectedHeader | null {
  const candidateBoxes: Array<{ box: NormalizedOcrBox; role: HeaderColumnRole }> = [];

  for (const box of boxes) {
    const t = box.text.replace(/\s+/g, '');
    if (t.length > 10) continue;
    // Special compound label "名称/金额" maps cleanly to 'name' column anchor
    if (/名称\/金额/.test(t)) {
      candidateBoxes.push({ box, role: 'name' });
      continue;
    }
    for (const kw of HEADER_KEYWORDS) {
      if (kw.re.test(t)) {
        candidateBoxes.push({ box, role: kw.role });
        break;
      }
    }
  }

  if (candidateBoxes.length === 0) return null;

  // Group into horizontal header bands
  const bands: Array<Array<{ box: NormalizedOcrBox; role: HeaderColumnRole }>> = [];
  for (const cand of candidateBoxes.sort((a, b) => a.box.cy - b.box.cy)) {
    const band = bands.find((b) => Math.abs(b[0].box.cy - cand.box.cy) < 0.032);
    if (band) band.push(cand);
    else bands.push([cand]);
  }

  bands.sort((a, b) => {
    const score = (arr: typeof a) => {
      const roles = new Set(arr.map((i) => i.role));
      let s = roles.size;
      if (roles.has('daily_profit')) s += 1.3;
      if (roles.has('hold_profit')) s += 1.5;
      if (roles.has('total_profit')) s += 1.3;
      if (roles.has('name')) s += 0.8;
      if (roles.has('hold_amount')) s += 1.0;
      return s;
    };
    return score(b) - score(a);
  });

  const bestBand = bands[0];
  if (!bestBand || bestBand.length < 2) return null;

  const byRole = new Map<HeaderColumnRole, DetectedHeaderColumn>();
  for (const item of bestBand) {
    const col: DetectedHeaderColumn = {
      role: item.role,
      label: item.box.text,
      cx: item.box.cx,
      cy: item.box.cy,
      nx1: item.box.nx1,
      nx2: item.box.nx2,
    };
    const prev = byRole.get(item.role);
    if (!prev || (item.role !== 'name' && col.cx > prev.cx)) {
      byRole.set(item.role, col);
    }
  }

  const columns = Array.from(byRole.values()).sort((a, b) => a.cx - b.cx);
  const headerY = Math.max(...bestBand.map((b) => b.box.ny2));

  return {
    headerY,
    columns,
    hasHoldProfitCol: byRole.has('hold_profit'),
    hasDailyProfitCol: byRole.has('daily_profit'),
    hasTotalProfitCol: byRole.has('total_profit'),
    hasAmountCol: byRole.has('hold_amount'),
  };
}

/**
 * Derive 4 fixed X bucket boundaries from header columns,
 * or fall back to exact Alipay 「全部持有」 normalized buckets when header is missing/cropped.
 */
function buildColumnBuckets(header: DetectedHeader | null): {
  buckets: ColumnBuckets;
  usedFallbackBuckets: boolean;
} {
  if (!header) {
    return { buckets: { ...DEFAULT_ALIPAY_BUCKETS }, usedFallbackBuckets: true };
  }
  const daily = header.columns.find((c) => c.role === 'daily_profit');
  const hold = header.columns.find((c) => c.role === 'hold_profit');
  const total = header.columns.find((c) => c.role === 'total_profit');

  if (daily && hold && total) {
    // Use midpoints between adjacent profit column centers, with left edge of daily as amount boundary
    const amountMaxX = Math.max(0.24, Math.min(0.36, daily.nx1 - 0.03));
    const dailyMaxX = (daily.cx + hold.cx) / 2;
    const holdMaxX = (hold.cx + total.cx) / 2;
    return {
      buckets: { amountMaxX, dailyMaxX, holdMaxX },
      usedFallbackBuckets: false,
    };
  }

  return { buckets: { ...DEFAULT_ALIPAY_BUCKETS }, usedFallbackBuckets: true };
}

function getBucketIndex(cx: number, buckets: ColumnBuckets): 0 | 1 | 2 | 3 {
  if (cx < buckets.amountMaxX) return 0; // hold_amount
  if (cx < buckets.dailyMaxX) return 1;  // daily_profit
  if (cx < buckets.holdMaxX) return 2;   // hold_profit
  return 3;                              // total_profit
}

interface VisualLine {
  boxes: NormalizedOcrBox[];
  topY: number;
  bottomY: number;
  cy: number;
  maxH: number;
}

/**
 * Group boxes into visual horizontal lines:
 * same line if vertical interval overlaps OR |cy1 - cy2| <= max(h1, h2) * 0.85.
 */
function groupIntoVisualLines(boxes: NormalizedOcrBox[]): VisualLine[] {
  const sorted = [...boxes].sort((a, b) => a.cy - b.cy || a.nx1 - b.nx1);
  const lines: VisualLine[] = [];

  for (const box of sorted) {
    const bh = Math.max(0.008, box.nh);
    const match = lines.find((line) => {
      const overlaps = Math.min(line.bottomY, box.ny2) > Math.max(line.topY, box.ny1);
      const centerClose = Math.abs(line.cy - box.cy) <= Math.max(line.maxH, bh) * 0.85;
      return overlaps || centerClose;
    });
    if (match) {
      match.boxes.push(box);
      match.topY = Math.min(match.topY, box.ny1);
      match.bottomY = Math.max(match.bottomY, box.ny2);
      match.maxH = Math.max(match.maxH, bh);
      match.cy = (match.topY + match.bottomY) / 2;
    } else {
      lines.push({
        boxes: [box],
        topY: box.ny1,
        bottomY: box.ny2,
        cy: box.cy,
        maxH: bh,
      });
    }
  }

  for (const l of lines) {
    l.boxes.sort((a, b) => a.nx1 - b.nx1);
  }
  return lines.sort((a, b) => a.cy - b.cy);
}

/**
 * Pure-local 4-column Alipay 「全部持有」 screenshot parser:
 * - Zero API Key, zero cloud LLM calls
 * - Drops everything above `名称/金额` header (status bar, nav bar, half-clipped icons)
 * - Uses 4 fixed X buckets (NEVER left-to-right array counting!), so empty columns like 余额宝 stay `null`
 * - Clusters fixed 4-layer card: `名称行 -> 标签行 -> 数值行 -> 占比/更新/收益率行`
 * - Cleans `QDIDC` / `QDIDA` / `(DII)A` typos without inventing missing A/C suffixes
 */
export function parseOcrLayout(
  rawBoxes: OcrTextBox[],
  imageWidth: number,
  imageHeight: number
): LayoutParseResult {
  const normalized = normalizeBoxes(rawBoxes, imageWidth, imageHeight);
  const header = detectHeaderColumns(normalized);
  const { buckets, usedFallbackBuckets } = buildColumnBuckets(header);

  // Drop EVERYTHING strictly above the header row (status bar, nav bar, clipped top text!)
  let removedCount = 0;
  const bodyBoxes: NormalizedOcrBox[] = [];
  for (const b of normalized) {
    if (header) {
      if (b.cy <= header.headerY + 0.004) {
        removedCount += 1;
        continue;
      }
    } else {
      if (b.cy < 0.08 || b.cy > 0.94) {
        removedCount += 1;
        continue;
      }
    }
    bodyBoxes.push(b);
  }

  if (bodyBoxes.length === 0) {
    return {
      header,
      buckets,
      usedFallbackBuckets,
      normalizedBoxes: normalized,
      rows: [],
      filteredNoiseCount: removedCount,
    };
  }

  const lines = groupIntoVisualLines(bodyBoxes);

  // Identify numeric anchor rows strictly using the 4 fixed X buckets:
  // Must have an unsigned positive number (not %) in Bucket 1 [0, amountMaxX)
  // AND at least one monetary token (number or `--`) in Buckets 2..4.
  const anchorMeta = new Map<
    number,
    {
      amount: number;
      daily: number | null;
      hold: number | null;
      total: number | null;
      numBoxes: NormalizedOcrBox[];
    }
  >();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let amount: number | null = null;
    let daily: number | null = null;
    let hold: number | null = null;
    let total: number | null = null;
    let hasRightToken = false;
    const numBoxes: NormalizedOcrBox[] = [];

    for (const b of line.boxes) {
      const compact = b.text.replace(/\s+/g, '');
      if (compact.includes('%')) continue; // strictly exclude percentages from numeric buckets
      if (/^占比/.test(compact)) continue;

      const bucket = getBucketIndex(b.cx, buckets);
      const val = parseNumberStrict(b.text);
      const isDash = /^--+$/.test(compact);

      if (bucket === 0) {
        if (val !== null && val > 0 && !hasExplicitSign(b.text) && !/^\d{6}$/.test(compact)) {
          amount = val;
          numBoxes.push(b);
        }
      } else if (val !== null || isDash) {
        hasRightToken = true;
        numBoxes.push(b);
        if (val !== null) {
          if (bucket === 1 && daily === null) daily = val;
          else if (bucket === 2 && hold === null) hold = val;
          else if (bucket === 3 && total === null) total = val;
        }
      }
    }

    if (amount !== null && amount > 0 && hasRightToken) {
      anchorMeta.set(i, { amount, daily, hold, total, numBoxes });
    }
  }

  const anchorIndices = Array.from(anchorMeta.keys()).sort((a, b) => a - b);
  const rows: ParsedOcrFundRow[] = [];

  for (let idx = 0; idx < anchorIndices.length; idx++) {
    const anchorIdx = anchorIndices[idx];
    const prevAnchorIdx = idx > 0 ? anchorIndices[idx - 1] : -1;
    const nextAnchorIdx = idx + 1 < anchorIndices.length ? anchorIndices[idx + 1] : lines.length;
    const meta = anchorMeta.get(anchorIdx)!;
    const anchorLine = lines[anchorIdx];

    // Step A: Walk UPWARD to skip & record tag lines, then bind the nearest fund name line
    const tags: string[] = [];
    const nameBoxes: NormalizedOcrBox[] = [];

    for (let k = anchorIdx - 1; k > prevAnchorIdx; k--) {
      const upper = lines[k];
      if (anchorLine.topY - upper.bottomY > 0.14) break;
      const joined = upper.boxes.map((b) => b.text).join(' ').trim();
      const compact = joined.replace(/\s+/g, '');

      if (PROMO_BANNER_RE.test(compact)) continue;
      if (/^占比/.test(compact) || AUX_BELOW_ANCHOR_RE.test(compact)) continue;
      if (/^[+-]?\d+(?:\.\d+)?%$/.test(compact)) continue;
      if (NOISE_EXACT_OR_PATTERN.test(compact)) continue;

      if (isTagLine(compact)) {
        tags.push(joined);
        continue;
      }

      const leftNameCandidates = upper.boxes.filter((b) => b.nx1 < 0.55 && looksLikeFundNameText(b.text));
      if (leftNameCandidates.length > 0) {
        nameBoxes.push(...leftNameCandidates);
        break;
      }
    }

    if (nameBoxes.length === 0) continue; // Discard orphan numeric rows with no fund name

    // Step B: Downward absorb aux row (`占比 X.XX%`, `今日收益更新`, `%` return rate under hold_profit)
    const auxBoxes: NormalizedOcrBox[] = [];
    let holdProfitRate: string | null = null;
    for (let m = anchorIdx + 1; m < nextAnchorIdx; m++) {
      const below = lines[m];
      if (below.topY - anchorLine.bottomY > 0.045) break;
      const joined = below.boxes.map((b) => b.text).join(' ').replace(/\s+/g, '');
      if (
        /^占比/.test(joined) ||
        AUX_BELOW_ANCHOR_RE.test(joined) ||
        below.boxes.every((b) => /占比|更新|%/.test(b.text))
      ) {
        auxBoxes.push(...below.boxes);
        for (const bx of below.boxes) {
          const pctMatch = bx.text.replace(/\s+/g, '').match(/^([+-]?\d+(?:\.\d+)?%)$/);
          if (pctMatch && getBucketIndex(bx.cx, buckets) === 2) {
            holdProfitRate = pctMatch[1];
          }
        }
      }
    }

    // Step C: Clean fund name (fix QDIDC / QDIDA / (DII)A, preserve suffix-less funds!)
    const rawName = nameBoxes.map((b) => b.text.trim()).join('');
    let fundCode = '';
    const codeMatch = rawName.match(FUND_CODE_RE);
    if (codeMatch) fundCode = codeMatch[1];
    const cleanedName = cleanOcrFundName(rawName.replace(FUND_CODE_RE, ''));
    const shareClass = extractShareClass(cleanedName);

    // Step D: Cash detection (`余额宝` or tag containing `灵活取用`)
    const isCash =
      CASH_TAG_OR_NAME_RE.test(cleanedName) ||
      tags.some((t) => CASH_TAG_OR_NAME_RE.test(t));
    const assetType: 'fund' | 'cash' = isCash ? 'cash' : 'fund';

    const confSources = [...nameBoxes, ...meta.numBoxes];
    const confValues = confSources.map((b) => b.confidence).filter((c) => Number.isFinite(c));
    const minConf = confValues.length > 0 ? Math.min(...confValues) : 0.85;
    const avgConf = confValues.length > 0 ? confValues.reduce((a, b) => a + b, 0) / confValues.length : 0.85;
    const finalConf = Number((minConf * 0.6 + avgConf * 0.4).toFixed(2));

    rows.push({
      fund_name: cleanedName,
      fund_code: fundCode,
      share_class: shareClass,
      asset_type: assetType,
      hold_amount: meta.amount,
      daily_profit: meta.daily,
      hold_profit: meta.hold, // Strictly null when Bucket 3 is empty (e.g. 余额宝)!
      total_profit: meta.total,
      hold_profit_rate: holdProfitRate,
      shares: null,
      avg_cost: null,
      confidence: finalConf,
      lowConfidence: finalConf < 0.78,
      profitMissing: meta.hold === null,
      amountMissing: meta.amount <= 0,
      tags,
      rawTexts: [...nameBoxes, ...meta.numBoxes, ...auxBoxes].map((b) => b.text),
    });
  }

  return {
    header,
    buckets,
    usedFallbackBuckets,
    normalizedBoxes: normalized,
    rows,
    filteredNoiseCount: removedCount,
  };
}
