// recognize()：圖片 → { measures, spans, events, flags, boxes }。不使用 DOM，瀏覽器與 Node 通用。
import { TPB } from '../model/chart.js';
import { findRows, findMeasures, estimateBeats, detectGogo } from './layout.js';
import { findNotes, findSpans } from './notes.js';
import { quantizeMeasure, clampToMeasure, freeTick, gridsFor, snapToGrid } from './quantize.js';
import { readMarkers } from './markers.js';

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

  // 變速標記：先讀，才知道每個小節的 BPM（BPM 比主 BPM 慢的小節可用更細的格子）
  const { marks, failed } = readMarkers(img, boxes);
  for (const m of failed) addFlag(m, 'marker');
  const marksOf = boxes.map(() => []);
  for (const k of marks) marksOf[k.b].push(k);
  const bpm0 = marks.find((k) => k.b === 0 && k.x === 0 && 'bpm' in k)?.bpm;
  const gridsOf = [];
  let cur = bpm0;
  boxes.forEach((_, m) => {
    // 取小節內最慢的 BPM（開頭沿用前面的，小節中途的變化也算）
    let slow = marksOf[m].some((k) => k.x === 0 && 'bpm' in k) ? Infinity : cur;
    for (const k of marksOf[m]) if ('bpm' in k) { slow = Math.min(slow, k.bpm); cur = k.bpm; }
    gridsOf[m] = gridsFor(slow, bpm0);
  });
  const events = [];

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
      const q = quantizeMeasure(pts, beats[m], gridsOf[m]);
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
      marksOf[m].forEach((k) => {
        // 事件只依音符選好的格子對齊，不參與選格子（普通小節的量化才會跟以前一樣）
        const e = { m, t: snapToGrid(k.x, beats[m], q.grid) };
        if ('bpm' in k) e.bpm = k.bpm;
        if ('hs' in k) e.hs = k.hs;
        events.push(e);
      });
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
  const merged = mergeEvents(events);
  for (const m of merged.conflicts) addFlag(m, 'marker');
  return { measures, spans, events: merged.events, flags, boxes };
}

// 對齊後落在同一位置 (m, t) 的事件合併成一筆（編輯器假設位置唯一）。
// 同一欄位讀到不同的值 → 捨棄該欄、回報小節（讀錯比沒讀更糟）。回傳依 m、t 排序。
export function mergeEvents(events) {
  const byKey = new Map(), conflicts = new Set();
  for (const e of events) {
    const key = `${e.m}:${e.t}`;
    const cur = byKey.get(key);
    if (!cur) { byKey.set(key, { ...e, bad: new Set() }); continue; }
    for (const f of ['bpm', 'hs']) {
      if (!(f in e)) continue;
      if (cur.bad.has(f)) continue;
      if (f in cur && cur[f] !== e[f]) { delete cur[f]; cur.bad.add(f); conflicts.add(e.m); }
      else cur[f] = e[f];
    }
  }
  const out = [...byKey.values()]
    .map(({ bad, ...e }) => e)
    .filter((e) => 'bpm' in e || 'hs' in e)
    .sort((a, b) => a.m - b.m || a.t - b.t);
  return { events: out, conflicts: [...conflicts].sort((a, b) => a - b) };
}
