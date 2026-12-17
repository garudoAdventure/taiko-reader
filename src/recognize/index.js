// recognize()：圖片 → { measures, spans, flags, boxes }。不使用 DOM，瀏覽器與 Node 通用。
import { TPB } from '../model/chart.js';
import { findRows, findMeasures, estimateBeats, detectGogo } from './layout.js';
import { findNotes, findSpans } from './notes.js';
import { quantizeMeasure, clampToMeasure, freeTick } from './quantize.js';

const OFFGRID = 0.25;

export async function recognize(img, onProgress) {
  const rows = findRows(img);
  const boxes = findMeasures(img, rows);
  const beats = estimateBeats(boxes);
  const rawSpans = findSpans(img, boxes);
  const measures = [];
  const flags = {};
  const addFlag = (m, f) => { (flags[m] ||= []); if (!flags[m].includes(f)) flags[m].push(f); };
  // 每個小節要對齊的點：音符與落在該小節的長條端點，一起決定格子。
  const spanTicks = rawSpans.map(() => ({}));

  const nRows = rows.length;
  for (let r = 0; r < nRows; r++) {
    boxes.forEach((box, m) => {
      if (box.row !== r) return;
      const notes = findNotes(img, box);
      const pts = notes.map((n) => n.x);
      const refs = [];
      rawSpans.forEach((s, si) => {
        if (s.b0 === m) { refs.push([si, 'start']); pts.push(s.x0); }
        if (s.b1 === m) { refs.push([si, 'end']); pts.push(s.x1); }
      });
      const q = quantizeMeasure(pts, beats[m]);
      const len = beats[m] * TPB, step = TPB / q.grid;
      if (q.maxErr > OFFGRID) addFlag(m, 'offgrid');
      const used = new Set();
      const outNotes = [];
      notes.forEach((n, i) => {
        const c = clampToMeasure(q.ticks[i], beats[m], q.grid);
        let t = c.t;
        if (c.clamped) addFlag(m, 'offgrid');
        if (used.has(t)) {
          addFlag(m, 'overlap');
          const alt = freeTick(t, used, len, step);
          if (alt === null) return;
          t = alt;
        }
        used.add(t);
        if (n.overlap) addFlag(m, 'overlap');
        outNotes.push({ t, type: n.type });
      });
      outNotes.sort((a, b) => a.t - b.t);
      refs.forEach(([si, which], k) => { spanTicks[si][which] = { m, t: q.ticks[notes.length + k] }; });
      measures[m] = { beats: beats[m], grid: q.grid, gogo: detectGogo(img, box), notes: outNotes };
    });
    onProgress?.((r + 1) / nRows);
    await new Promise((res) => setTimeout(res, 0));
  }

  const spans = rawSpans.map((s, i) => {
    let { m: m0, t: t0 } = spanTicks[i].start;
    let { m: m1, t: t1 } = spanTicks[i].end;
    // 終點剛好在小節尾端 → 算下一小節的開頭
    if (m1 + 1 < measures.length && t1 >= measures[m1].beats * TPB) { m1++; t1 = 0; }
    t1 = Math.min(t1, measures[m1].beats * TPB);
    if (t0 >= measures[m0].beats * TPB && m0 + 1 < measures.length) { m0++; t0 = 0; }
    const out = { type: s.type, m0, t0, m1, t1 };
    if (s.type === 'balloon') out.count = null;
    return out;
  });
  return { measures, spans, flags, boxes };
}
