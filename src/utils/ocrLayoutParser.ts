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
  amountMaxX: number; // Bucket 0: [0, amountMaxX)
  dailyMaxX: number;  // Bucket 1: [amountMaxX, dailyMaxX)
  holdMaxX: number;   // Bucket 2: [dailyMaxX, holdMaxX)
  // Bucket 3: [holdMaxX, 1.0]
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
  hold_profit: number | null; // STRICTLY null when bucket 2 is empty (never shifted!)
  daily_profit: number | null;
  total_profit: number | null; // Bucket 3 cumulative profit (累计收益)
  hold_profit_rate: string | null; // e.g. "+0.51%" / "-2.91%"
  shares: number | null;
  avg_cost: number | null;
  confidence: number;
  lowConfidence: boolean;
  profitMissing: boolean;
  amountMissing: boolean;
  tags: string[];
  rawTexts: string[];
}

export interface SliceDebugEntry {
  index: number;
  topY: number;
  bottomY: number;
  anchorText: string;
  status: 'fund' | 'cash_skipped' | 'empty_skipped';
  fundName?: string;
  numbers?: {
    amount: number | null;
    daily: number | null;
    hold: number | null;
    total: number | null;
    rate: string | null;
  };
  reason?: string;
}

export interface LayoutParseResult {
  header: DetectedHeader | null;
  buckets: ColumnBuckets;
  usedFallbackBuckets: boolean;
  normalizedBoxes: NormalizedOcrBox[];
  rows: ParsedOcrFundRow[];
  filteredNoiseCount: number;
  sliceCount: number;
  skippedCashCount: number;
  discardedTailBoxCount: number;
  sliceLogs: SliceDebugEntry[];
  sliceDebugText: string;
}

// Single UI button / chrome words (do NOT include header keywords like 累计收益 / 日收益 / 持有收益!)
const NOISE_EXACT_OR_PATTERN =
  /^(排序|筛选|加仓|减仓|展开|收起|全部|更多|定投|买入|卖出|转换|赎回|查看|详情|持有|行情|收益|工具|我的|发现|理财|自选|基金|更新于|已收盘|净值|去看看|开启|管理|说明|提示|编辑|隐藏|显示|按金额|按收益|收益率|默认排序|总资产|持有总金额|收益明细|交易记录|消息|搜索|返回|关闭|完成|园|荐|热|\+|\s*)$/;

// Tag / badge words (including concatenated tags & ML Kit typos like "基金进阶理财定投金进指数基金@" & "灵活取用")
const TAG_LINE_STRIP_RE =
  /(金选指数基金|金进指数基金|指数基金@?|基金进阶|进阶理财|昨日收益更新|今日收益更新|金额\/占比排序|金额占比排序|占比排序|灵活取用|基金|定投|金选|金进|理财|指数|进阶|稳健|热点|新发|限购|去看看|园|>|›|@|®|©|🎯|◎)/g;

const PROMO_BANNER_RE =
  /(起伏|震荡市|看看什么好|正收益|平滑波动|去看看|猜你喜欢|精选好基|大家都在买|新手入门|理财小课堂|立即查看|一键配置|本页面非任何法律文件|投资前请阅读)/;

const AUX_BELOW_ANCHOR_RE =
  /^(占比|占此|昨日收益更新|今日收益更新|收益已更新|净值已更新|更新中|T\+\d|待确认|在途)/;

const CASH_TAG_OR_NAME_RE = /(灵活取用|余额宝|零钱通|朝朝宝|天天宝|小金库|现金宝)/;

/**
 * Matches card bottom-edge ratio anchor lines like:
 * `占比 10.30%`, `占比10.30%`, `占此 10.30%`, `古比10.30%`, etc.
 */
const RATIO_ANCHOR_RE = /[占古店]\s*[比此]\s*\d+(?:[.,。]\d+)?\s*%?/i;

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
  if (remainder.length <= 2 && t.length >= 4 && /(基金|进阶|定投|金选|金进|指数|理财)/.test(t)) {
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
  if (RATIO_ANCHOR_RE.test(t)) return true;
  if (isTagLine(t)) return true;
  return false;
}

/**
 * Clean common ML Kit QDII OCR typos WITHOUT inventing suffixes for suffix-less funds!
 */
export function cleanOcrFundName(raw: string): string {
  let s = raw
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/[·•|丨]+/g, '')
    .replace(/\s+/g, '')
    .trim();

  // Fix (QDIDC / QDIDC / (QDI)C / QDI)C -> (QDII)C, (QDIDA / (QDI)A / QDI)A -> (QDII)A, (DII)A -> (QDII)A
  // Guard: never let QDI eat the second 'I' of an already-valid '(QDII)'.
  s = s.replace(/\(?\s*QDID\s*\)?\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(?\s*QDII[1l|]*\s*\)?\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(?\s*QDI\s*\)\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(?\s*QDI\s*([ACEHY])/gi, '(QDII)$1');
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
  if (/^(昨日|今日|当日|累计|更新|净值|已更新|限购|在途|占比|占此|名称\/金额|金额\/占比)/.test(t)) return false;
  return /[\u4e00-\u9fa5]/.test(t);
}

/**
 * Filter noise boxes (helper for callers/tests inspecting filtered counts).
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

function computeMedianRowHeight(boxes: NormalizedOcrBox[]): number {
  const heights = boxes
    .map((b) => b.nh)
    .filter((h) => h > 0.005 && h < 0.08)
    .sort((a, b) => a - b);
  if (heights.length === 0) return 0.02;
  const mid = Math.floor(heights.length / 2);
  return heights.length % 2 === 0 ? (heights[mid - 1] + heights[mid]) / 2 : heights[mid];
}

function formatSliceDebugText(slices: SliceDebugEntry[], discardedTailCount: number): string {
  const lines = slices.map((s) => {
    const range = `[y=${s.topY.toFixed(3)}..${s.bottomY.toFixed(3)}]`;
    if (s.status === 'cash_skipped') {
      return `切片#${s.index} ${range} (${s.anchorText}) -> 已跳过现金类: ${s.fundName || s.reason || ''}`;
    }
    if (s.status === 'empty_skipped') {
      return `切片#${s.index} ${range} (${s.anchorText}) -> 跳过(${s.reason || '无有效字段'})`;
    }
    const n = s.numbers;
    const numsStr = n
      ? `金额=${n.amount ?? 'null'} | 日=${n.daily ?? 'null'} | 持=${n.hold ?? 'null'} | 累=${n.total ?? 'null'}${n.rate ? ` (${n.rate})` : ''}`
      : '';
    return `切片#${s.index} ${range} (${s.anchorText}) -> ${s.fundName} | ${numsStr}`;
  });
  if (discardedTailCount > 0) {
    lines.push(`底部丢弃: 最后一个「占比」锚点以下共丢弃 ${discardedTailCount} 个残余框`);
  }
  return lines.join('\n');
}

/**
 * Pure-local Alipay 「全部持有」 screenshot parser using `占比 X.XX%` bottom-edge horizontal slicing:
 * 1. Lock `headerBottomY` from the table header row; discard everything above it.
 * 2. Find every left-aligned (`nx1 < 0.35`) `占比 X.XX%` anchor line below `headerBottomY`,
 *    slice vertically into strictly non-overlapping cards `(prevBottomY, anchorY[i] + medianRowH * 0.6]`,
 *    and discard ALL residual text below the last `占比` anchor (half-clipped bottom titles / legal footer).
 * 3. Inside each slice independently:
 *    - If any text contains `余额宝` / `灵活取用`, skip the ENTIRE slice as cash (zero leaking!).
 *    - Top-down lock fund name (first valid non-numeric, non-tag line; joins wrapped 2nd title line).
 *    - Extract numeric row above `占比` strictly using the 4 fixed X buckets (never left-to-right shifting).
 */
export function parseOcrLayout(
  rawBoxes: OcrTextBox[],
  imageWidth: number,
  imageHeight: number
): LayoutParseResult {
  const normalized = normalizeBoxes(rawBoxes, imageWidth, imageHeight);
  const header = detectHeaderColumns(normalized);
  const { buckets, usedFallbackBuckets } = buildColumnBuckets(header);

  const headerBottomY = header ? header.headerY + 0.004 : 0.08;

  // Step 1A: Discard everything above headerBottomY
  let removedCount = 0;
  const bodyBoxes: NormalizedOcrBox[] = [];
  for (const b of normalized) {
    if (b.cy <= headerBottomY) {
      removedCount += 1;
      continue;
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
      sliceCount: 0,
      skippedCashCount: 0,
      discardedTailBoxCount: 0,
      sliceLogs: [],
      sliceDebugText: '表头以下无有效识别框',
    };
  }

  // Step 1B: Find left-aligned (`nx1 < 0.35`) `占比 X.XX%` bottom-edge card anchors
  const rawAnchors = bodyBoxes
    .filter((b) => b.nx1 < 0.35 && RATIO_ANCHOR_RE.test(b.text.replace(/\s+/g, '')))
    .sort((a, b) => a.cy - b.cy);

  const anchors: NormalizedOcrBox[] = [];
  for (const cand of rawAnchors) {
    const prev = anchors[anchors.length - 1];
    if (prev && Math.abs(cand.cy - prev.cy) < 0.025) {
      if (cand.confidence > prev.confidence || cand.text.length > prev.text.length) {
        anchors[anchors.length - 1] = cand;
      }
      continue;
    }
    anchors.push(cand);
  }

  const medianRowH = computeMedianRowHeight(bodyBoxes);

  if (anchors.length === 0) {
    return {
      header,
      buckets,
      usedFallbackBuckets,
      normalizedBoxes: normalized,
      rows: [],
      filteredNoiseCount: removedCount,
      sliceCount: 0,
      skippedCashCount: 0,
      discardedTailBoxCount: bodyBoxes.length,
      sliceLogs: [],
      sliceDebugText: '未检测到「占比 X.XX%」卡片底边锚点',
    };
  }

  // Build strictly non-overlapping vertical slices
  const slicesDef = anchors.map((anchor, i) => {
    const rawBottom = anchor.ny2 + medianRowH * 0.6;
    const nextAnchor = anchors[i + 1];
    const bottomY = nextAnchor
      ? Math.min(rawBottom, Math.max(anchor.ny2, nextAnchor.ny1 - 0.015))
      : rawBottom;
    return {
      index: i,
      anchor,
      topY: headerBottomY,
      bottomY,
    };
  });
  for (let i = 1; i < slicesDef.length; i++) {
    slicesDef[i].topY = slicesDef[i - 1].bottomY;
  }

  const lastSliceBottomY = slicesDef[slicesDef.length - 1].bottomY;
  const discardedTailBoxCount = bodyBoxes.filter((b) => b.cy > lastSliceBottomY).length;
  removedCount += discardedTailBoxCount;

  const rows: ParsedOcrFundRow[] = [];
  const sliceLogs: SliceDebugEntry[] = [];
  let skippedCashCount = 0;

  // Step 2: Parse each slice completely independently
  for (const sdef of slicesDef) {
    const sliceBoxes = bodyBoxes.filter((b) => b.cy > sdef.topY && b.cy <= sdef.bottomY);
    if (sliceBoxes.length === 0) {
      sliceLogs.push({
        index: sdef.index,
        topY: sdef.topY,
        bottomY: sdef.bottomY,
        anchorText: sdef.anchor.text,
        status: 'empty_skipped',
        reason: '切片内无文字框',
      });
      continue;
    }

    // Whole-slice cash filter: `余额宝` or `灵活取用` anywhere in this slice -> drop ENTIRE slice!
    const cashHit = sliceBoxes.find((b) => CASH_TAG_OR_NAME_RE.test(b.text.replace(/\s+/g, '')));
    if (cashHit) {
      skippedCashCount += 1;
      const cashLabel = sliceBoxes.find((b) => /余额宝|零钱通|朝朝宝|天天宝|小金库|现金宝/.test(b.text))?.text || cashHit.text;
      sliceLogs.push({
        index: sdef.index,
        topY: sdef.topY,
        bottomY: sdef.bottomY,
        anchorText: sdef.anchor.text,
        status: 'cash_skipped',
        fundName: cashLabel.trim(),
        reason: '现金类整片跳过',
      });
      continue;
    }

    const lines = groupIntoVisualLines(sliceBoxes);

    // Find the `占比` anchor visual line inside this slice
    const anchorLineIdx = lines.findIndex((l) =>
      l.boxes.some((b) => b === sdef.anchor || (b.nx1 < 0.35 && RATIO_ANCHOR_RE.test(b.text.replace(/\s+/g, ''))))
    );
    const ratioLine = anchorLineIdx >= 0 ? lines[anchorLineIdx] : null;

    // Extract optional holding return rate (`%` token inside Bucket 2 on the ratio line or right below numeric row)
    let holdProfitRate: string | null = null;
    if (ratioLine) {
      for (const bx of ratioLine.boxes) {
        const pctMatch = bx.text.replace(/\s+/g, '').match(/^([+-]?\d+(?:\.\d+)?%)$/);
        if (pctMatch && getBucketIndex(bx.cx, buckets) === 2) {
          holdProfitRate = pctMatch[1];
        }
      }
    }

    // Step 2B: Find numeric row strictly above the `占比` line (excluding `%` and `占比`)
    let numericLineIdx = -1;
    let amount: number | null = null;
    let daily: number | null = null;
    let hold: number | null = null;
    let total: number | null = null;
    let numBoxes: NormalizedOcrBox[] = [];

    const searchEnd = anchorLineIdx >= 0 ? anchorLineIdx : lines.length;
    for (let li = searchEnd - 1; li >= 0; li--) {
      const line = lines[li];
      let candAmount: number | null = null;
      let candDaily: number | null = null;
      let candHold: number | null = null;
      let candTotal: number | null = null;
      let hasRightToken = false;
      const candBoxes: NormalizedOcrBox[] = [];

      for (const b of line.boxes) {
        const compact = b.text.replace(/\s+/g, '');
        if (compact.includes('%')) continue;
        if (RATIO_ANCHOR_RE.test(compact)) continue;

        const bucket = getBucketIndex(b.cx, buckets);
        const val = parseNumberStrict(b.text);
        const isDash = /^--+$/.test(compact);

        if (bucket === 0) {
          if (val !== null && val > 0 && !hasExplicitSign(b.text) && !/^\d{6}$/.test(compact)) {
            candAmount = val;
            candBoxes.push(b);
          }
        } else if (val !== null || isDash) {
          hasRightToken = true;
          candBoxes.push(b);
          if (val !== null) {
            if (bucket === 1 && candDaily === null) candDaily = val;
            else if (bucket === 2 && candHold === null) candHold = val;
            else if (bucket === 3 && candTotal === null) candTotal = val;
          }
        }
      }

      if (candAmount !== null && candAmount > 0 && (hasRightToken || candBoxes.length >= 2)) {
        numericLineIdx = li;
        amount = candAmount;
        daily = candDaily;
        hold = candHold;
        total = candTotal;
        numBoxes = candBoxes;
        break;
      }
    }

    if (amount === null || amount <= 0) {
      sliceLogs.push({
        index: sdef.index,
        topY: sdef.topY,
        bottomY: sdef.bottomY,
        anchorText: sdef.anchor.text,
        status: 'empty_skipped',
        reason: '切片内未找到有效金额数值行',
      });
      continue;
    }

    // Also check lines between numericLineIdx and ratioLine for holdProfitRate if not on ratioLine
    if (!holdProfitRate && numericLineIdx >= 0) {
      for (let li = numericLineIdx + 1; li < lines.length; li++) {
        for (const bx of lines[li].boxes) {
          const pctMatch = bx.text.replace(/\s+/g, '').match(/^([+-]?\d+(?:\.\d+)?%)$/);
          if (pctMatch && getBucketIndex(bx.cx, buckets) === 2) {
            holdProfitRate = pctMatch[1];
          }
        }
      }
    }

    // Step 2C: Top-down fund name lock (completely bypasses badge typos like 金选指数基金🎯!)
    const upperLimit = numericLineIdx >= 0 ? numericLineIdx : searchEnd;
    const tags: string[] = [];
    const nameBoxes: NormalizedOcrBox[] = [];

    for (let li = 0; li < upperLimit; li++) {
      const line = lines[li];
      const joined = line.boxes.map((b) => b.text).join(' ').trim();
      const compact = joined.replace(/\s+/g, '');

      if (PROMO_BANNER_RE.test(compact)) continue;
      if (isTagLine(compact)) {
        tags.push(joined);
        continue;
      }
      if (isPureNumericOrPct(compact)) continue;

      const leftNameCandidates = line.boxes.filter((b) => b.nx1 < 0.65 && looksLikeFundNameText(b.text));
      if (leftNameCandidates.length > 0) {
        if (nameBoxes.length === 0) {
          nameBoxes.push(...leftNameCandidates);
          // Optional: join wrapped 2nd title line if it appears BEFORE any tag line and looks like fund name continuation
          continue;
        }
        // Only concatenate a 2nd line if NO tag line has been seen yet and it has no tag keywords
        if (
          tags.length === 0 &&
          !/(基金|进阶|定投|金选|金进|指数基金)/.test(compact) &&
          leftNameCandidates.every((b) => b.nx1 < 0.55)
        ) {
          nameBoxes.push(...leftNameCandidates);
          break;
        }
        break;
      }
    }

    if (nameBoxes.length === 0) {
      sliceLogs.push({
        index: sdef.index,
        topY: sdef.topY,
        bottomY: sdef.bottomY,
        anchorText: sdef.anchor.text,
        status: 'empty_skipped',
        reason: '切片内未锁定有效基金名称',
      });
      continue;
    }

    const rawName = nameBoxes.map((b) => b.text.trim()).join('');
    let fundCode = '';
    const codeMatch = rawName.match(FUND_CODE_RE);
    if (codeMatch) fundCode = codeMatch[1];
    const cleanedName = cleanOcrFundName(rawName.replace(FUND_CODE_RE, ''));
    const shareClass = extractShareClass(cleanedName);

    const confSources = [...nameBoxes, ...numBoxes];
    const confValues = confSources.map((b) => b.confidence).filter((c) => Number.isFinite(c));
    const minConf = confValues.length > 0 ? Math.min(...confValues) : 0.85;
    const avgConf = confValues.length > 0 ? confValues.reduce((a, b) => a + b, 0) / confValues.length : 0.85;
    const finalConf = Number((minConf * 0.6 + avgConf * 0.4).toFixed(2));

    rows.push({
      fund_name: cleanedName,
      fund_code: fundCode,
      share_class: shareClass,
      asset_type: 'fund',
      hold_amount: amount,
      daily_profit: daily,
      hold_profit: hold, // Strictly null when Bucket 2 is empty
      total_profit: total,
      hold_profit_rate: holdProfitRate,
      shares: null,
      avg_cost: null,
      confidence: finalConf,
      lowConfidence: finalConf < 0.78,
      profitMissing: hold === null,
      amountMissing: amount <= 0,
      tags,
      rawTexts: [...nameBoxes, ...numBoxes, ...(ratioLine?.boxes || [])].map((b) => b.text),
    });

    sliceLogs.push({
      index: sdef.index,
      topY: sdef.topY,
      bottomY: sdef.bottomY,
      anchorText: sdef.anchor.text,
      status: 'fund',
      fundName: cleanedName,
      numbers: { amount, daily, hold, total, rate: holdProfitRate },
    });
  }

  return {
    header,
    buckets,
    usedFallbackBuckets,
    normalizedBoxes: normalized,
    rows,
    filteredNoiseCount: removedCount,
    sliceCount: slicesDef.length,
    skippedCashCount,
    discardedTailBoxCount,
    sliceLogs,
    sliceDebugText: formatSliceDebugText(sliceLogs, discardedTailBoxCount),
  };
}
