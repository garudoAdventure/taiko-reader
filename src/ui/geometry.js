import { TPB, snapTick } from '../model/chart.js';
import { measureAtTick, tickAtX, xAt, absTick } from '../model/timing.js';

export const STRIP = { height: 116, numberRow: [0, 18], lane: [20, 92], handRow: [96, 112], countRow: [112, 128], noteR: 14, bigR: 20, pad: 16 };

// 長條實際高度：手順列、數字標記列、範圍標籤列各自需要時才留；
// 數字列緊接在手順下面，範圍標籤永遠排在最下面，避免重疊
export const STRIP_COMPACT = 98;
export const RANGE_ROW = 18;
export const COUNT_ROW = 16;
export function stripHeight(showHands, hasRanges, hasCounts = false) {
  let h = showHands || hasRanges || hasCounts ? STRIP.height : STRIP_COMPACT;
  if (hasCounts) h += COUNT_ROW;
  if (hasRanges && (showHands || hasCounts)) h += RANGE_ROW;
  return h;
}

const MIN_HIT = 22;

// x 皆為時間軸座標（不含 STRIP.pad）
export function visibleMeasures(tl, scrollX, width, mode, ppb) {
  const n = tl.measureTick0.length;
  if (!n) return { m0: 0, m1: -1 };
  const m0 = measureAtTick(tl, tickAtX(tl, scrollX, mode, ppb));
  const m1 = measureAtTick(tl, tickAtX(tl, scrollX + width, mode, ppb));
  return { m0, m1: Math.max(m0, m1) };
}

export function hitTest(chart, tl, x, y, mode, ppb) {
  const n = chart.measures.length;
  if (!n || !(ppb > 0) || x < 0 || x > xAt(tl, tl.totalTicks, mode, ppb)) return null;
  const m = measureAtTick(tl, tickAtX(tl, x, mode, ppb));
  if (y >= STRIP.numberRow[0] && y <= STRIP.numberRow[1]) return { kind: 'number', m };
  if (y < STRIP.lane[0] || y > STRIP.lane[1]) return null;
  let best = null, bestD = Infinity;
  for (let mm = Math.max(0, m - 1); mm <= Math.min(n - 1, m + 1); mm++) {
    for (const note of chart.measures[mm].notes) {
      const r = Math.max(note.type === 'D' || note.type === 'K' ? STRIP.bigR : STRIP.noteR, MIN_HIT);
      const d = Math.abs(x - xAt(tl, absTick(tl, mm, note.t), mode, ppb));
      if (d <= r && d < bestD) { best = { kind: 'note', m: mm, t: note.t }; bestD = d; }
    }
  }
  if (best) return best;
  const me = chart.measures[m];
  const raw = tickAtX(tl, x, mode, ppb) - tl.measureTick0[m];
  const t = Math.min(snapTick(raw, me.grid), me.beats * TPB - TPB / me.grid);
  return { kind: 'lane', m, t: Math.max(0, t) };
}
