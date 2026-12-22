import type { OcrTextBox } from '../services/offlineOcr';

export interface NormalizedCoordLine {
  text: string;
  x: number; // normalized left [0..1]
  y: number; // normalized top [0..1]
  cx: number;
  cy: number;
  nx2: number;
  ny2: number;
  confidence: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function fmt2(v: number): string {
  return v.toFixed(2);
}

/**
 * Normalize ML Kit line-level pixel bounding boxes into [0.00..1.00] relative coordinates,
 * sorted top-to-bottom (y) then left-to-right (x).
 */
export function normalizeOcrLines(
  boxes: OcrTextBox[],
  imageWidth: number,
  imageHeight: number
): NormalizedCoordLine[] {
  const w = Math.max(1, imageWidth);
  const h = Math.max(1, imageHeight);

  return boxes
    .filter((b) => b.text && b.text.trim().length > 0)
    .map((b) => {
      const x1 = clamp01(b.left / w);
      const y1 = clamp01(b.top / h);
      const x2 = clamp01(b.right / w);
      const y2 = clamp01(b.bottom / h);
      return {
        text: b.text.replace(/\s+/g, ' ').trim(),
        x: x1,
        y: y1,
        nx2: x2,
        ny2: y2,
        cx: (x1 + x2) / 2,
        cy: (y1 + y2) / 2,
        confidence: Number.isFinite(b.confidence) ? b.confidence : 0.85,
      };
    })
    .sort((a, b) => a.cy - b.cy || a.x - b.x);
}

/**
 * Serialize ML Kit line-level normalized boxes into compact coordinate text for text-only LLMs.
 * Lines sharing a similar vertical center (`|Δcy| <= rowTol`) are joined with ` | `.
 *
 * Example:
 * `[y=0.22, x=0.06] 名称/金额`
 * `[y=0.27, x=0.06] 南方纳斯达克100指数(QDII)C`
 * `[y=0.35, x=0.06] 316.59 | [y=0.35, x=0.41] +0.82 | [y=0.35, x=0.66] +1.59 | [y=0.35, x=0.88] +12.46`
 */
export function serializeOcrLinesToCoordText(
  boxes: OcrTextBox[],
  imageWidth: number,
  imageHeight: number,
  rowTol = 0.015
): string {
  const lines = normalizeOcrLines(boxes, imageWidth, imageHeight);
  if (lines.length === 0) return '';

  const rows: NormalizedCoordLine[][] = [];
  for (const item of lines) {
    const matchRow = rows.find((r) => {
      const avgCy = r.reduce((sum, it) => sum + it.cy, 0) / r.length;
      return Math.abs(avgCy - item.cy) <= rowTol;
    });
    if (matchRow) {
      matchRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  return rows
    .sort((a, b) => a[0].cy - b[0].cy)
    .map((row) =>
      row
        .sort((a, b) => a.x - b.x)
        .map((it) => `[y=${fmt2(it.cy)}, x=${fmt2(it.x)}] ${it.text}`)
        .join(' | ')
    )
    .join('\n');
}
