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

export interface ParsedOcrFundRow {
  fund_name: string;
  fund_code: string; // 6 digits if printed in screenshot, else ''
  share_class: string; // 'A' | 'C' | 'E' | 'H' | 'I' | 'Y' | ''
  hold_amount: number | null;
  hold_profit: number | null; // STRICTLY null when screenshot only shows daily_profit
  daily_profit: number | null;
  total_profit: number | null; // Cumulative profit (累计收益), NEVER overwrites hold_profit
  shares: number | null;
  avg_cost: number | null;
  confidence: number;
  lowConfidence: boolean;
  profitMissing: boolean;
  amountMissing: boolean;
  rawTexts: string[];
}

export interface LayoutParseResult {
  header: DetectedHeader | null;
  rows: ParsedOcrFundRow[];
  filteredNoiseCount: number;
}

// Single UI button / chrome words
const NOISE_EXACT_OR_PATTERN =
  /^(排序|筛选|加仓|减仓|展开|收起|全部|更多|定投|买入|卖出|转换|赎回|查看|详情|持有|行情|收益|工具|我的|发现|理财|自选|基金|更新于|已收盘|净值|去看看|开启|管理|说明|提示|编辑|隐藏|显示|按金额|按收益|收益率|默认排序|总资产|持有总金额|收益明细|交易记录|消息|搜索|返回|关闭|完成|园|荐|热|\+|\s*)$/;

// Tag / badge words (also matches concatenated OCR tag lines like "基金进阶理财定投金选指数基金园")
const TAG_LINE_STRIP_RE =
  /(金选指数基金|指数基金|进阶理财|昨日收益更新|今日收益更新|金额\/占比排序|金额占比排序|占比排序|基金|定投|金选|理财|指数|进阶|稳健|热点|新发|限购|去看看|园|>|›)/g;

// Marketing / promo banner phrases (skipped when no numeric anchor row is present)
const PROMO_BANNER_RE =
  /(起伏|震荡市|看看什么好|正收益|平滑波动|去看看|猜你喜欢|精选好基|大家都在买|新手入门|理财小课堂|立即查看|一键配置)/;

// Auxiliary lines directly BELOW a numeric anchor row (never fund names!)
const AUX_BELOW_ANCHOR_RE = /^(占比|昨日收益更新|今日收益更新|收益已更新|净值已更新|更新中|T\+\d|待确认|在途)/;

// Strictly separate daily_profit / hold_profit / total_profit!
const HEADER_KEYWORDS: Array<{ role: HeaderColumnRole; re: RegExp }> = [
  { role: 'hold_amount', re: /(持有金额|持仓金额|当前金额|资产金额|市值|金额)/ },
  { role: 'daily_profit', re: /(昨日收益|当日收益|日收益|今日收益|昨日盈亏|当日盈亏|今日盈亏)/ },
  { role: 'hold_profit', re: /(持有收益|持仓收益|持有盈亏|持仓盈亏)/ },
  { role: 'total_profit', re: /(累计收益|累计盈亏|总收益)/ },
  { role: 'shares', re: /(持有份额|持仓份额|份额)/ },
  { role: 'avg_cost', re: /(成本价|持仓均价|持仓成本|均价|成本)/ },
  { role: 'name', re: /(名称|产品|基金名称)/ },
];

const SHARE_CLASS_RE = /([ACEHIY])(?:\s*类)?$/i;
const FUND_CODE_RE = /\b(\d{6})\b/;

/**
 * 1. Normalize pixel bounding boxes into [0, 1] relative image coordinates.
 */
export function normalizeBoxes(
  boxes: OcrTextBox[],
  imageWidth: number,
  imageHeight: number
): NormalizedOcrBox[] {
  const w = Math.max(1, imageWidth);
  const h = Math.max(1, imageHeight);
  return boxes
    .filter((b) => b.text && b.text.trim().length > 0)
    .map((b) => {
      const nx1 = clamp01(b.left / w);
      const ny1 = clamp01(b.top / h);
      const nx2 = clamp01(b.right / w);
      const ny2 = clamp01(b.bottom / h);
      return {
        ...b,
        text: b.text.trim(),
        nx1,
        ny1,
        nx2,
        ny2,
        cx: (nx1 + nx2) / 2,
        cy: (ny1 + ny2) / 2,
        nw: Math.max(0, nx2 - nx1),
        nh: Math.max(0, ny2 - ny1),
      };
    });
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

/**
 * Returns true if the text is a tag/badge/sort/aux noise line (including concatenated tags).
 */
export function isTagOrPromoNoise(text: string): boolean {
  const t = text.replace(/\s+/g, '');
  if (!t) return true;
  if (NOISE_EXACT_OR_PATTERN.test(t)) return true;
  if (AUX_BELOW_ANCHOR_RE.test(t)) return true;
  if (PROMO_BANNER_RE.test(t)) return true;
  if (/^占比\s*[\d.]*%?/.test(t)) return true;

  // Concatenated tag line check: e.g. "基金进阶理财定投金选指数基金园"
  const remainder = t.replace(TAG_LINE_STRIP_RE, '');
  if (remainder.length === 0) return true;
  // Ignore stray punctuation / 1-char OCR artifacts next to known tags
  if (remainder.length <= 1 && t.length >= 4 && TAG_LINE_STRIP_RE.test(t)) {
    return true;
  }
  TAG_LINE_STRIP_RE.lastIndex = 0;

  return false;
}

/**
 * 2. Filter top status bar (y < 0.08), bottom nav bar (y > 0.91), and common UI noise buttons.
 */
export function filterNoiseBoxes(boxes: NormalizedOcrBox[]): {
  kept: NormalizedOcrBox[];
  removedCount: number;
} {
  const kept: NormalizedOcrBox[] = [];
  let removedCount = 0;

  for (const box of boxes) {
    const t = box.text.replace(/\s+/g, '');
    if (box.cy < 0.08 || box.cy > 0.91) {
      removedCount += 1;
      continue;
    }
    if (box.cy < 0.11 && (/^\d{1,2}:\d{2}$/.test(t) || /^\d{1,3}%$/.test(t) || /^(4G|5G|Wi-?Fi)$/i.test(t))) {
      removedCount += 1;
      continue;
    }
    if (isTagOrPromoNoise(t)) {
      removedCount += 1;
      continue;
    }
    kept.push(box);
  }

  return { kept, removedCount };
}

/**
 * Repair common ML Kit OCR typos in fund names (especially QDII parentheses and A/C suffixes)
 * BEFORE sending to Eastmoney FundSearch.
 */
export function cleanOcrFundName(raw: string): string {
  let s = raw
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/[·•|丨]+/g, '')
    .replace(/\s+/g, '')
    .trim();

  // Common ML Kit QDII misrecognitions:
  // (QDIDC / QDIDC -> (QDII)C, (QDIDA / QDIDA -> (QDII)A, (DII)A -> (QDII)A, (DII)C -> (QDII)C
  s = s.replace(/\(?\s*QDID\s*\)?\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(?\s*QDII[I1l|]*\s*\)?\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(\s*Q?DII\s*\)\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(\s*DII\s*\)\s*([ACEHIY])/gi, '(QDII)$1');
  s = s.replace(/\(QDII\)\s*-\s*LOF/gi, '(QDII-LOF)');
  // Ensure unclosed "(QDII" before A/C/E gets closed
  s = s.replace(/\(QDII([ACEHIY])$/i, '(QDII)$1');
  // Normalize accidental double parens
  s = s.replace(/\(\(QDII\)\)/gi, '(QDII)');

  return s.trim();
}

/**
 * Parse a monetary/profit number strictly:
 * - Strips currency symbols (¥/￥), commas, spaces, leading `+`
 * - Handles full-width minus `－`
 * - STRICTLY EXCLUDES percentage values (contains `%`)
 */
export function parseNumberStrict(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('%')) return null;
  if (/^--+$/.test(trimmed)) return null;

  const cleaned = trimmed
    .replace(/－/g, '-')
    .replace(/[¥￥,\s]/g, '')
    .replace(/元$/g, '')
    .replace(/^\+/, '');

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

function hasExplicitSign(raw: string): boolean {
  const t = raw.trim().replace(/－/g, '-');
  return /^[+-]\s*[¥￥]?\d/.test(t);
}

/**
 * Extract trailing fund share class (`A`, `C`, `E`, `H`, `I`, `Y`) without losing it during cleanup.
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
  const t = text.trim().replace(/－/g, '-').replace(/[¥￥,\s]/g, '');
  return /^[+-]?\d+(?:\.\d+)?%?$/.test(t) || /^--+$/.test(t) || /^\d{6}$/.test(t);
}

function isSuffixContinuationToken(text: string): boolean {
  const compact = text.replace(/[\s()（）]/g, '');
  return (
    compact.length > 0 &&
    compact.length <= 8 &&
    /^(ETF|LOF|QDII|QDI[A-Z]|FOF|联接)?[ACEHIY]?类?$/i.test(compact)
  );
}

function looksLikeFundNameText(text: string): boolean {
  const t = text.trim();
  if (t.length < 2) return false;
  if (isPureNumericOrPct(t)) return false;
  if (isTagOrPromoNoise(t)) return false;
  if (HEADER_KEYWORDS.some((h) => h.re.test(t) && t.length <= 6)) return false;
  if (/^(昨日|今日|当日|累计|更新|净值|已更新|限购|在途|占比)/.test(t)) return false;
  return /[\u4e00-\u9fa5]/.test(t);
}

/**
 * 3. Detect table header row and determine each column's X center and semantic role.
 * Strictly separates `daily_profit` (日收益), `hold_profit` (持有收益), and `total_profit` (累计收益)!
 */
export function detectHeaderColumns(boxes: NormalizedOcrBox[]): DetectedHeader | null {
  const candidateBoxes: Array<{ box: NormalizedOcrBox; role: HeaderColumnRole }> = [];

  for (const box of boxes) {
    const t = box.text.replace(/\s+/g, '');
    if (t.length > 10) continue;
    for (const kw of HEADER_KEYWORDS) {
      if (kw.re.test(t)) {
        candidateBoxes.push({ box, role: kw.role });
        break;
      }
    }
  }

  if (candidateBoxes.length === 0) return null;

  // Group header keyword boxes into horizontal bands by Y similarity
  const bands: Array<Array<{ box: NormalizedOcrBox; role: HeaderColumnRole }>> = [];
  for (const cand of candidateBoxes.sort((a, b) => a.box.cy - b.box.cy)) {
    const band = bands.find((b) => Math.abs(b[0].box.cy - cand.box.cy) < 0.032);
    if (band) band.push(cand);
    else bands.push([cand]);
  }

  // Pick the band with the richest set of distinct header columns
  bands.sort((a, b) => {
    const score = (arr: typeof a) => {
      const roles = new Set(arr.map((i) => i.role));
      let s = roles.size;
      if (roles.has('hold_amount')) s += 1.5;
      if (roles.has('hold_profit')) s += 1.4;
      if (roles.has('daily_profit')) s += 1.2;
      if (roles.has('total_profit')) s += 1.2;
      if (roles.has('name')) s += 0.6;
      return s;
    };
    return score(b) - score(a);
  });

  const bestBand = bands[0];
  if (!bestBand) return null;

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

interface VisualLine {
  boxes: NormalizedOcrBox[];
  topY: number;
  bottomY: number;
  cy: number;
  numericItems: Array<{ box: NormalizedOcrBox; value: number; signed: boolean }>;
  nameBoxes: NormalizedOcrBox[];
}

function groupIntoVisualLines(boxes: NormalizedOcrBox[]): VisualLine[] {
  const sorted = [...boxes].sort((a, b) => a.cy - b.cy || a.nx1 - b.nx1);
  const lines: VisualLine[] = [];

  for (const box of sorted) {
    // Same line if vertical center distance is within 0.014 (roughly half a text line height)
    const match = lines.find((l) => Math.abs(l.cy - box.cy) < 0.014);
    if (match) {
      match.boxes.push(box);
      match.topY = Math.min(match.topY, box.ny1);
      match.bottomY = Math.max(match.bottomY, box.ny2);
      match.cy = (match.topY + match.bottomY) / 2;
    } else {
      lines.push({
        boxes: [box],
        topY: box.ny1,
        bottomY: box.ny2,
        cy: box.cy,
        numericItems: [],
        nameBoxes: [],
      });
    }
  }

  for (const line of lines) {
    line.boxes.sort((a, b) => a.nx1 - b.nx1);
    line.numericItems = line.boxes
      .map((box) => {
        const value = parseNumberStrict(box.text);
        if (value === null) return null;
        if (box.nx1 < 0.45 && /^\d{6}$/.test(box.text.trim())) return null;
        return { box, value, signed: hasExplicitSign(box.text) };
      })
      .filter((x): x is { box: NormalizedOcrBox; value: number; signed: boolean } => x !== null);

    line.nameBoxes = line.boxes.filter(
      (b) =>
        b.nx1 < 0.52 &&
        (looksLikeFundNameText(b.text) ||
          (!isPureNumericOrPct(b.text) && isSuffixContinuationToken(b.text)))
    );
  }

  return lines.sort((a, b) => a.cy - b.cy);
}

/**
 * 4. Anchor-based row clustering:
 * - Primary anchor = horizontal numeric row containing a left unsigned positive amount + 1~3 right profit numbers.
 * - Downward: absorbs auxiliary rows (`占比 X.XX%`, `今日收益更新`, pure `%` rates).
 * - Upward: binds the nearest valid fund name line (skipping tag lines & promo banners).
 * - Strictly discards orphan text blocks without a valid numeric anchor row (ZERO amount=0 cards!).
 * - Also preserves compatibility for single-X right-side stacked numbers (legacy layout).
 */
export function parseOcrLayout(
  rawBoxes: OcrTextBox[],
  imageWidth: number,
  imageHeight: number
): LayoutParseResult {
  const normalized = normalizeBoxes(rawBoxes, imageWidth, imageHeight);
  const { kept, removedCount } = filterNoiseBoxes(normalized);
  const header = detectHeaderColumns(kept);

  const bodyBoxes = kept
    .filter((b) => !header || b.cy > header.headerY + 0.005)
    .sort((a, b) => a.cy - b.cy || a.nx1 - b.nx1);

  if (bodyBoxes.length === 0) {
    return { header, rows: [], filteredNoiseCount: removedCount };
  }

  const lines = groupIntoVisualLines(bodyBoxes);
  const numericCols = header ? header.columns.filter((c) => c.role !== 'name') : [];

  // Identify horizontal numeric anchor lines:
  // Contains >= 2 monetary numbers (not %), with at least 1 unsigned positive number (amount)
  // OR aligned under header profit/amount columns.
  const anchorLineIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const nums = lines[i].numericItems;
    if (nums.length >= 2) {
      const hasUnsignedPositive = nums.some((n) => !n.signed && n.value > 0);
      const hasSignedOrRightCol = nums.some((n) => n.signed || n.box.cx > 0.48);
      if (hasUnsignedPositive && hasSignedOrRightCol) {
        anchorLineIndices.push(i);
      }
    }
  }

  const rows: ParsedOcrFundRow[] = [];

  if (anchorLineIndices.length > 0) {
    const consumedNameLineIndices = new Set<number>();

    for (let idx = 0; idx < anchorLineIndices.length; idx++) {
      const anchorIdx = anchorLineIndices[idx];
      const anchorLine = lines[anchorIdx];
      const prevAnchorIdx = idx > 0 ? anchorLineIndices[idx - 1] : -1;

      // Step A: Collect name boxes — prefer inline name on the anchor line itself (side-by-side table),
      // otherwise walk UPWARD to the nearest valid fund name line (Alipay card layout).
      let boundNameBoxes: NormalizedOcrBox[] = [];
      if (anchorLine.nameBoxes.length > 0) {
        boundNameBoxes = [...anchorLine.nameBoxes];
        // Also check immediately preceding line for wrapped 2-line fund name (e.g. "广发纳斯达克100ETF" / "联接C")
        if (anchorIdx - 1 > prevAnchorIdx && !consumedNameLineIndices.has(anchorIdx - 1)) {
          const prevLine = lines[anchorIdx - 1];
          const gap = anchorLine.topY - prevLine.bottomY;
          if (
            gap < 0.025 &&
            prevLine.numericItems.length === 0 &&
            prevLine.nameBoxes.length > 0
          ) {
            boundNameBoxes = [...prevLine.nameBoxes, ...boundNameBoxes];
            consumedNameLineIndices.add(anchorIdx - 1);
          }
        }
        // And check immediately following line if it's purely a short wrapped suffix (e.g. "联接C" / "LOFE")
        if (anchorIdx + 1 < lines.length && !anchorLineIndices.includes(anchorIdx + 1)) {
          const nextLine = lines[anchorIdx + 1];
          const gap = nextLine.topY - anchorLine.bottomY;
          if (
            gap < 0.02 &&
            nextLine.numericItems.length === 0 &&
            nextLine.nameBoxes.length > 0 &&
            nextLine.nameBoxes.every((b) => isSuffixContinuationToken(b.text) || b.text.length <= 5)
          ) {
            boundNameBoxes = [...boundNameBoxes, ...nextLine.nameBoxes];
            consumedNameLineIndices.add(anchorIdx + 1);
          }
        }
      } else {
        // Walk UPWARD from anchor row (stopping right after previous anchor row)
        for (let k = anchorIdx - 1; k > prevAnchorIdx; k--) {
          if (consumedNameLineIndices.has(k)) break;
          const candLine = lines[k];
          if (candLine.numericItems.length > 0) continue;
          const joined = candLine.boxes.map((b) => b.text).join('');
          if (isTagOrPromoNoise(joined) || /^占比/.test(joined)) continue;
          if (candLine.nameBoxes.length === 0) continue;
          // If this line is too far up (> 0.14 normalized height above anchor), stop
          if (anchorLine.topY - candLine.bottomY > 0.14) break;

          boundNameBoxes = [...candLine.nameBoxes];
          consumedNameLineIndices.add(k);

          // Check if the line immediately above this one is the first line of a wrapped fund name
          if (k - 1 > prevAnchorIdx && !consumedNameLineIndices.has(k - 1)) {
            const upperLine = lines[k - 1];
            const upperJoined = upperLine.boxes.map((b) => b.text).join('');
            const gap = candLine.topY - upperLine.bottomY;
            const curText = candLine.nameBoxes.map((b) => b.text).join('');
            const isWrap =
              gap < 0.018 &&
              upperLine.numericItems.length === 0 &&
              !isTagOrPromoNoise(upperJoined) &&
              upperLine.nameBoxes.length > 0 &&
              (isSuffixContinuationToken(curText) ||
                /^(联接|指数|混合|债券|发起|精选|成长|增强|优选|ETF|QDII|LOF|\(?DII|\(?QDID)/i.test(curText));
            if (isWrap) {
              boundNameBoxes = [...upperLine.nameBoxes, ...boundNameBoxes];
              consumedNameLineIndices.add(k - 1);
            }
          }
          break;
        }
      }

      // Discard orphan numeric anchor rows that have no valid bound fund name
      if (boundNameBoxes.length === 0) continue;

      // Step B: Downward absorb auxiliary lines (e.g. 占比 X.XX%, 今日收益更新, % return rates)
      const auxBoxes: NormalizedOcrBox[] = [];
      const nextAnchorIdx = idx + 1 < anchorLineIndices.length ? anchorLineIndices[idx + 1] : lines.length;
      for (let m = anchorIdx + 1; m < nextAnchorIdx; m++) {
        const below = lines[m];
        if (below.topY - anchorLine.bottomY > 0.04) break;
        const txt = below.boxes.map((b) => b.text).join('').replace(/\s+/g, '');
        if (/^占比/.test(txt) || AUX_BELOW_ANCHOR_RE.test(txt) || /^[+-]?\d+(?:\.\d+)?%$/.test(txt)) {
          auxBoxes.push(...below.boxes);
          consumedNameLineIndices.add(m);
        }
      }

      // Step C: Extract and clean fund name + share class + optional 6-digit code
      const rawNameJoined = boundNameBoxes.map((b) => b.text.trim()).join('').replace(/\s+/g, '');
      let fundCode = '';
      const inlineCodeMatch = rawNameJoined.match(FUND_CODE_RE);
      if (inlineCodeMatch) {
        fundCode = inlineCodeMatch[1];
      }
      const cleanedName = cleanOcrFundName(rawNameJoined.replace(FUND_CODE_RE, ''));
      const shareClass = extractShareClass(cleanedName);

      // Step D: Map numeric values strictly by column semantics (NEVER overwrite hold_profit with total_profit!)
      let holdAmount: number | null = null;
      let dailyProfit: number | null = null;
      let holdProfit: number | null = null;
      let totalProfit: number | null = null;
      let shares: number | null = null;
      let avgCost: number | null = null;

      const sortedNums = [...anchorLine.numericItems].sort((a, b) => a.box.cx - b.box.cx);

      // If no explicit hold_amount header column exists (e.g. Alipay 4-col header: 名称 | 日收益 | 持有收益 | 累计收益),
      // take the leftmost unsigned positive number as hold_amount and map the rest to profit columns by X distance.
      const remainingNums = [...sortedNums];
      if (!header?.hasAmountCol && remainingNums.length >= 2) {
        const amtIdx = remainingNums.findIndex((n) => !n.signed && n.value > 0);
        if (amtIdx >= 0) {
          holdAmount = remainingNums[amtIdx].value;
          remainingNums.splice(amtIdx, 1);
        }
      }

      const profitOrValueCols = numericCols.filter((c) =>
        holdAmount !== null ? c.role !== 'hold_amount' : true
      );

      if (profitOrValueCols.length > 0) {
        for (const item of remainingNums) {
          let bestCol = profitOrValueCols[0];
          let bestDist = Math.abs(item.box.cx - bestCol.cx);
          for (let c = 1; c < profitOrValueCols.length; c++) {
            const d = Math.abs(item.box.cx - profitOrValueCols[c].cx);
            if (d < bestDist) {
              bestDist = d;
              bestCol = profitOrValueCols[c];
            }
          }
          if (bestCol.role === 'hold_amount' && holdAmount === null) holdAmount = item.value;
          else if (bestCol.role === 'daily_profit' && dailyProfit === null) dailyProfit = item.value;
          else if (bestCol.role === 'hold_profit' && holdProfit === null) holdProfit = item.value;
          else if (bestCol.role === 'total_profit' && totalProfit === null) totalProfit = item.value;
          else if (bestCol.role === 'shares' && shares === null) shares = item.value;
          else if (bestCol.role === 'avg_cost' && avgCost === null) avgCost = item.value;
        }
      } else if (remainingNums.length > 0) {
        // Fallback when header is completely absent: left-most unsigned is amount; leave hold_profit null for safety
        if (holdAmount === null) {
          holdAmount = remainingNums[0].value;
          if (remainingNums.length >= 2) dailyProfit = remainingNums[1].value;
        } else {
          dailyProfit = remainingNums[0].value;
        }
      }

      if (holdAmount === null || holdAmount <= 0) continue;

      const allRowBoxes = [...boundNameBoxes, ...anchorLine.boxes, ...auxBoxes];
      const confValues = [...boundNameBoxes, ...anchorLine.boxes]
        .map((b) => b.confidence)
        .filter((c) => Number.isFinite(c));
      const minConf = confValues.length > 0 ? Math.min(...confValues) : 0.8;
      const avgConf = confValues.length > 0 ? confValues.reduce((a, b) => a + b, 0) / confValues.length : 0.8;
      const finalConf = Number((minConf * 0.6 + avgConf * 0.4).toFixed(2));

      rows.push({
        fund_name: cleanedName,
        fund_code: fundCode,
        share_class: shareClass,
        hold_amount: holdAmount,
        hold_profit: holdProfit,
        daily_profit: dailyProfit,
        total_profit: totalProfit,
        shares,
        avg_cost: avgCost,
        confidence: finalConf,
        lowConfidence: finalConf < 0.78,
        profitMissing: holdProfit === null,
        amountMissing: holdAmount === null || holdAmount <= 0,
        rawTexts: allRowBoxes.map((b) => b.text),
      });
    }

    return {
      header,
      rows: rows.filter((r) => r.fund_name.length >= 2 && (r.hold_amount ?? 0) > 0),
      filteredNoiseCount: removedCount,
    };
  }

  // Fallback path ONLY for single-X vertically stacked numbers on the right side (e.g. Case 3)
  const stackedNameBoxes = bodyBoxes.filter((b) => b.nx1 < 0.48 && looksLikeFundNameText(b.text));
  for (let i = 0; i < stackedNameBoxes.length; i++) {
    const nb = stackedNameBoxes[i];
    const prevY = i > 0 ? stackedNameBoxes[i - 1].cy : -1;
    const nextY = i < stackedNameBoxes.length - 1 ? stackedNameBoxes[i + 1].cy : 2;
    const minB = prevY < 0 ? nb.ny1 - 0.04 : (prevY + nb.cy) / 2;
    const maxB = nextY > 1 ? nb.ny2 + 0.06 : (nb.cy + nextY) / 2;

    const nums = bodyBoxes
      .filter((b) => b.cx > 0.55 && b.cy >= minB && b.cy <= maxB)
      .map((box) => ({ box, value: parseNumberStrict(box.text) }))
      .filter((x): x is { box: NormalizedOcrBox; value: number } => x.value !== null)
      .sort((a, b) => a.box.cy - b.box.cy);

    if (nums.length === 0) continue;

    const cleanedName = cleanOcrFundName(nb.text.replace(FUND_CODE_RE, ''));
    const shareClass = extractShareClass(cleanedName);
    const holdAmount = nums[0].value;
    let dailyProfit: number | null = null;
    let holdProfit: number | null = null;

    if (header?.hasDailyProfitCol && header.hasHoldProfitCol) {
      if (nums.length >= 3) {
        dailyProfit = nums[1].value;
        holdProfit = nums[2].value;
      } else if (nums.length >= 2) {
        holdProfit = nums[1].value;
      }
    } else if (header?.hasHoldProfitCol && nums.length >= 2) {
      holdProfit = nums[nums.length - 1].value;
    } else if (header?.hasDailyProfitCol && nums.length >= 2) {
      dailyProfit = nums[nums.length - 1].value;
    }

    const confValues = [nb, ...nums.map((n) => n.box)].map((b) => b.confidence).filter((c) => Number.isFinite(c));
    const minConf = confValues.length > 0 ? Math.min(...confValues) : 0.8;
    const avgConf = confValues.length > 0 ? confValues.reduce((a, b) => a + b, 0) / confValues.length : 0.8;
    const finalConf = Number((minConf * 0.6 + avgConf * 0.4).toFixed(2));

    rows.push({
      fund_name: cleanedName,
      fund_code: '',
      share_class: shareClass,
      hold_amount: holdAmount,
      hold_profit: holdProfit,
      daily_profit: dailyProfit,
      total_profit: null,
      shares: null,
      avg_cost: null,
      confidence: finalConf,
      lowConfidence: finalConf < 0.78,
      profitMissing: holdProfit === null,
      amountMissing: holdAmount <= 0,
      rawTexts: [nb.text, ...nums.map((n) => n.box.text)],
    });
  }

  return {
    header,
    rows,
    filteredNoiseCount: removedCount,
  };
}
