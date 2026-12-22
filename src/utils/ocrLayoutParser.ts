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
  hasAmountCol: boolean;
}

export interface ParsedOcrFundRow {
  fund_name: string;
  fund_code: string; // 6 digits if printed in screenshot, else ''
  share_class: string; // 'A' | 'C' | 'E' | 'H' | 'I' | 'Y' | ''
  hold_amount: number | null;
  hold_profit: number | null; // STRICTLY null when screenshot only shows daily_profit
  daily_profit: number | null;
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

const NOISE_EXACT_OR_PATTERN =
  /^(排序|筛选|加仓|减仓|展开|收起|全部|更多|定投|买入|卖出|转换|赎回|查看|详情|持有|行情|收益|工具|我的|发现|理财|自选|基金|更新于|已收盘|净值|去看看|开启|管理|说明|提示|编辑|隐藏|显示|按金额|按收益|收益率|默认排序|总资产|昨日收益|持有总金额|累计收益|收益明细|交易记录|消息|搜索|返回|关闭|完成|\+|\s*)$/;

const HEADER_KEYWORDS: Array<{ role: HeaderColumnRole; re: RegExp }> = [
  { role: 'hold_amount', re: /(持有金额|持仓金额|当前金额|资产金额|市值|金额)/ },
  { role: 'daily_profit', re: /(昨日收益|当日收益|日收益|今日收益|昨日盈亏|当日盈亏|今日盈亏)/ },
  { role: 'hold_profit', re: /(持有收益|累计收益|累计盈亏|持仓收益|总收益)/ },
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
 * 2. Filter top status bar (y < 0.08), bottom nav bar (y > 0.91), and common UI noise buttons.
 */
export function filterNoiseBoxes(boxes: NormalizedOcrBox[]): {
  kept: NormalizedOcrBox[];
  removedCount: number;
} {
  const kept: NormalizedOcrFundNoiseBox[] = [];
  let removedCount = 0;

  for (const box of boxes) {
    const t = box.text.replace(/\s+/g, '');
    if (box.cy < 0.08 || box.cy > 0.91) {
      removedCount += 1;
      continue;
    }
    // Common status bar time/battery remnants near top
    if (box.cy < 0.11 && (/^\d{1,2}:\d{2}$/.test(t) || /^\d{1,3}%$/.test(t) || /^(4G|5G|Wi-?Fi)$/i.test(t))) {
      removedCount += 1;
      continue;
    }
    if (NOISE_EXACT_OR_PATTERN.test(t)) {
      removedCount += 1;
      continue;
    }
    kept.push(box);
  }

  return { kept, removedCount };
}

type NormalizedOcrFundNoiseBox = NormalizedOcrBox;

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

/**
 * Extract trailing fund share class (`A`, `C`, `E`, `H`, `I`, `Y`) without losing it during cleanup.
 */
export function extractShareClass(rawName: string): string {
  const cleaned = rawName
    .replace(/[（()）\[\]【】\s]+$/g, '')
    .replace(/[（(][^)）]*qdii[^)）]*[)）]/gi, '')
    .trim();
  const m = cleaned.match(SHARE_CLASS_RE);
  return m ? m[1].toUpperCase() : '';
}

function isPureNumericOrPct(text: string): boolean {
  const t = text.trim().replace(/－/g, '-').replace(/[¥￥,\s]/g, '');
  return /^[+-]?\d+(?:\.\d+)?%?$/.test(t) || /^--+$/.test(t) || /^\d{6}$/.test(t);
}

function looksLikeFundNameText(text: string): boolean {
  const t = text.trim();
  if (t.length < 2) return false;
  if (isPureNumericOrPct(t)) return false;
  if (HEADER_KEYWORDS.some((h) => h.re.test(t) && t.length <= 6)) return false;
  if (/^(昨日|今日|当日|累计|更新|净值|已更新|限购|在途)/.test(t)) return false;
  // Must contain at least one Chinese character or fund keyword
  return /[\u4e00-\u9fa5]/.test(t);
}

/**
 * 3. Detect table header row and determine each column's X center and semantic role.
 */
export function detectHeaderColumns(boxes: NormalizedOcrBox[]): DetectedHeader | null {
  const candidateBoxes: Array<{ box: NormalizedOcrBox; role: HeaderColumnRole }> = [];

  for (const box of boxes) {
    const t = box.text.replace(/\s+/g, '');
    if (t.length > 10) continue; // headers are concise labels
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

  // Pick the band with the richest set of distinct numeric columns
  bands.sort((a, b) => {
    const score = (arr: typeof a) => {
      const roles = new Set(arr.map((i) => i.role));
      let s = roles.size;
      if (roles.has('hold_amount')) s += 1.5;
      if (roles.has('hold_profit')) s += 1.2;
      if (roles.has('daily_profit')) s += 1.2;
      return s;
    };
    return score(b) - score(a);
  });

  const bestBand = bands[0];
  if (!bestBand) return null;

  // Deduplicate by role (keep rightmost for numeric columns if repeated)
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
    hasAmountCol: byRole.has('hold_amount'),
  };
}

/**
 * 4. Group OCR boxes into fund rows and extract name / code / share class / amount / daily_profit / hold_profit.
 * Strictly separates `daily_profit` and `hold_profit` — NEVER copies daily profit into hold_profit!
 */
export function parseOcrLayout(
  rawBoxes: OcrTextBox[],
  imageWidth: number,
  imageHeight: number
): LayoutParseResult {
  const normalized = normalizeBoxes(rawBoxes, imageWidth, imageHeight);
  const { kept, removedCount } = filterNoiseBoxes(normalized);
  const header = detectHeaderColumns(kept);

  // Only consider boxes strictly below the detected table header
  const bodyBoxes = kept
    .filter((b) => (!header || b.cy > header.headerY + 0.005))
    .sort((a, b) => a.cy - b.cy || a.nx1 - b.nx1);

  if (bodyBoxes.length === 0) {
    return { header, rows: [], filteredNoiseCount: removedCount };
  }

  // Split into horizontal row groups (each fund item = 1 group)
  // Anchor using left-column boxes (nx1 < 0.48) that contain Chinese fund name text
  // OR short Latin share-class / suffix continuations (e.g. "LOFE", "ETFC", "A", "C", "E")
  const isSuffixContinuationToken = (text: string) =>
    /^(ETF|LOF|QDII|FOF)?[ACEHIY]?类?$/i.test(text.replace(/[\s()（）]/g, '')) &&
    text.trim().length > 0 &&
    text.trim().length <= 6;

  const nameCandidates = bodyBoxes.filter(
    (b) =>
      b.nx1 < 0.48 &&
      (looksLikeFundNameText(b.text) ||
        (!isPureNumericOrPct(b.text) && isSuffixContinuationToken(b.text)))
  );

  // Merge wrapped multi-line fund names belonging to the same holding
  // e.g. "易方达沪深300ETF" (y=0.31) + "联接C" (y=0.335) -> same row!
  const rowClusters: Array<{
    nameBoxes: NormalizedOcrBox[];
    topY: number;
    bottomY: number;
    anchorY: number;
  }> = [];

  for (const nb of nameCandidates) {
    const prev = rowClusters[rowClusters.length - 1];
    if (prev) {
      const gap = nb.ny1 - prev.bottomY;
      const isContinuation =
        gap < 0.018 &&
        prev.nameBoxes.length === 1 &&
        (
          /^(联接|指数|混合|债券|发起|精选|成长|增强|优选|ETF|QDII|LOF|[ACEHIY]类?)/i.test(nb.text) ||
          nb.text.length <= 5 ||
          /(ETF|LOF|QDII|指数|联接|沪深|恒生|纳指|标普|黄金)$/i.test(prev.nameBoxes[0].text)
        );
      if (isContinuation) {
        prev.nameBoxes.push(nb);
        prev.bottomY = Math.max(prev.bottomY, nb.ny2);
        prev.anchorY = (prev.topY + prev.bottomY) / 2;
        continue;
      }
    }
    rowClusters.push({
      nameBoxes: [nb],
      topY: nb.ny1,
      bottomY: nb.ny2,
      anchorY: nb.cy,
    });
  }

  // Assign every remaining non-name box (numbers, 6-digit codes, etc.) to the nearest row cluster
  const usedIds = new Set(nameCandidates);
  const numericCols = header
    ? header.columns.filter((c) => c.role !== 'name')
    : [];

  const rows: ParsedOcrFundRow[] = [];

  for (let i = 0; i < rowClusters.length; i++) {
    const cluster = rowClusters[i];
    const prevAnchor = i > 0 ? rowClusters[i - 1].anchorY : -1;
    const nextAnchor = i < rowClusters.length - 1 ? rowClusters[i + 1].anchorY : 2;

    const minBound = prevAnchor < 0 ? cluster.topY - 0.035 : (prevAnchor + cluster.anchorY) / 2;
    const maxBound = nextAnchor > 1 ? cluster.bottomY + 0.055 : (cluster.anchorY + nextAnchor) / 2;

    const rowExtras = bodyBoxes.filter(
      (b) => !usedIds.has(b) && b.cy >= minBound && b.cy <= maxBound
    );

    const allRowBoxes = [...cluster.nameBoxes, ...rowExtras];
    const rawNameJoined = cluster.nameBoxes.map((b) => b.text.trim()).join('').replace(/\s+/g, '');

    // Check if a 6-digit code sits next to or below the name
    let fundCode = '';
    const inlineCodeMatch = rawNameJoined.match(FUND_CODE_RE);
    if (inlineCodeMatch) {
      fundCode = inlineCodeMatch[1];
    } else {
      const codeBox = rowExtras.find((b) => b.nx1 < 0.5 && FUND_CODE_RE.test(b.text));
      if (codeBox) {
        fundCode = codeBox.text.match(FUND_CODE_RE)?.[1] || '';
      }
    }

    const cleanedName = rawNameJoined
      .replace(FUND_CODE_RE, '')
      .replace(/[·•|丨]+/g, '')
      .replace(/\s+/g, '')
      .trim();
    const shareClass = extractShareClass(cleanedName);

    let holdAmount: number | null = null;
    let holdProfit: number | null = null;
    let dailyProfit: number | null = null;
    let shares: number | null = null;
    let avgCost: number | null = null;

    // Extract strictly non-percentage numeric boxes on the right/row
    const numericBoxes = rowExtras
      .map((b) => ({ box: b, value: parseNumberStrict(b.text) }))
      .filter((item): item is { box: NormalizedOcrBox; value: number } => item.value !== null)
      // Exclude 6-digit fund codes misparsed as numbers (e.g. "270042" in left column)
      .filter((item) => !(item.box.nx1 < 0.45 && /^\d{6}$/.test(item.box.text.trim())));

    if (numericCols.length >= 2) {
      // Check whether numbers are arranged horizontally across columns OR stacked vertically on the right
      const uniqueXs = new Set(numericBoxes.map((n) => Math.round(n.box.cx * 10)));
      const isStackedSingleCol =
        numericBoxes.length >= 2 &&
        uniqueXs.size === 1 &&
        numericBoxes.every((n) => n.box.cx > 0.55);

      if (isStackedSingleCol) {
        // Layout B: Left name + right numbers stacked vertically (top = amount, bottom = profit)
        const sortedByY = [...numericBoxes].sort((a, b) => a.box.cy - b.box.cy);
        holdAmount = sortedByY[0].value;
        const bottomVal = sortedByY[sortedByY.length - 1].value;
        if (header?.hasHoldProfitCol && !header.hasDailyProfitCol) {
          holdProfit = bottomVal;
        } else if (header?.hasDailyProfitCol && !header.hasHoldProfitCol) {
          dailyProfit = bottomVal;
          holdProfit = null; // STRICT: never copy daily_profit into hold_profit!
        } else if (header?.hasDailyProfitCol && header.hasHoldProfitCol) {
          if (sortedByY.length >= 3) {
            dailyProfit = sortedByY[1].value;
            holdProfit = sortedByY[2].value;
          } else {
            holdProfit = bottomVal;
          }
        }
      } else {
        // Layout A: Column-aligned by nearest header X center
        for (const item of numericBoxes) {
          let bestCol = numericCols[0];
          let bestDist = Math.abs(item.box.cx - bestCol.cx);
          for (let c = 1; c < numericCols.length; c++) {
            const d = Math.abs(item.box.cx - numericCols[c].cx);
            if (d < bestDist) {
              bestDist = d;
              bestCol = numericCols[c];
            }
          }
          if (bestCol.role === 'hold_amount' && holdAmount === null) holdAmount = item.value;
          else if (bestCol.role === 'daily_profit' && dailyProfit === null) dailyProfit = item.value;
          else if (bestCol.role === 'hold_profit' && holdProfit === null) holdProfit = item.value;
          else if (bestCol.role === 'shares' && shares === null) shares = item.value;
          else if (bestCol.role === 'avg_cost' && avgCost === null) avgCost = item.value;
        }
      }
    } else if (numericBoxes.length > 0) {
      // No clear multi-column header: treat top/left number as amount, leave hold_profit null for safety
      const sorted = [...numericBoxes].sort((a, b) => a.box.cx - b.box.cx || a.box.cy - b.box.cy);
      holdAmount = sorted[0].value;
      if (header?.hasHoldProfitCol && sorted.length >= 2) {
        holdProfit = sorted[sorted.length - 1].value;
      } else if (header?.hasDailyProfitCol && sorted.length >= 2) {
        dailyProfit = sorted[sorted.length - 1].value;
        holdProfit = null;
      }
    }

    // Confidence = minimum of key boxes (highlights low-confidence scans clearly)
    const confValues = allRowBoxes.map((b) => b.confidence).filter((c) => Number.isFinite(c));
    const minConf = confValues.length > 0 ? Math.min(...confValues) : 0.8;
    const avgConf = confValues.length > 0 ? confValues.reduce((a, b) => a + b, 0) / confValues.length : 0.8;
    const finalConf = Number(((minConf * 0.6 + avgConf * 0.4)).toFixed(2));

    rows.push({
      fund_name: cleanedName,
      fund_code: fundCode,
      share_class: shareClass,
      hold_amount: holdAmount,
      hold_profit: holdProfit,
      daily_profit: dailyProfit,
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
    rows: rows.filter((r) => r.fund_name.length >= 2),
    filteredNoiseCount: removedCount,
  };
}
