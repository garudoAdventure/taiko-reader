import { newId, localStamp, getNote, TPB } from './chart.js';
import { measureAtTick } from './timing.js';

export const RANGE_COLORS = ['#9b7bff', '#ff8a00', '#2fbf71', '#3fa7ff', '#ff5fa2'];
export const STATUSES = ['todo', 'doing', 'done'];

export function makeMeasureNote(songId, m, text) {
  return { id: newId(), songId, kind: 'mnote', m, text, updatedAt: localStamp() };
}

// 範圍：m0／m1 是涵蓋到的小節；t0／t1（選填）是起點與終點在小節內的 tick，終點不含。
// 沒有 t0／t1 的舊資料＝整小節（t0＝0、t1＝m1 小節長度）。
export function makeRange(songId, a, b, { color, text = '', practice = false, t0, t1 } = {}) {
  const r = {
    id: newId(), songId, kind: 'range',
    m0: Math.min(a, b), m1: Math.max(a, b),
    color, text, practice, status: 'todo', updatedAt: localStamp(),
  };
  if (Number.isInteger(t0) && Number.isInteger(t1)) { r.t0 = t0; r.t1 = t1; }
  return r;
}

export const RANGE_STEP = TPB / 4; // 16 分音符格

const measureLen = (tl, m) => (m + 1 < tl.measureTick0.length ? tl.measureTick0[m + 1] : tl.totalTicks) - tl.measureTick0[m];

// 範圍的絕對 tick 區間 [s, e)；起點小節不存在時回傳 null，終點超出譜面時截到結尾
export function rangeSpan(tl, r) {
  const n = tl.measureTick0.length;
  if (!(r.m0 >= 0) || r.m0 >= n || r.m1 < r.m0) return null;
  const s = Math.min(tl.measureTick0[r.m0] + (Number.isInteger(r.t0) ? r.t0 : 0), tl.totalTicks);
  const e = r.m1 >= n ? tl.totalTicks
    : Math.min(tl.totalTicks, tl.measureTick0[r.m1] + (Number.isInteger(r.t1) ? r.t1 : measureLen(tl, r.m1)));
  return e > s ? { s, e } : { s, e: Math.min(tl.totalTicks, s + RANGE_STEP) };
}

// 絕對 tick 吸附到所在小節的格子（預設 16 分音符）
export function snapRangeTick(tl, tick, step = RANGE_STEP) {
  const k = Math.min(Math.max(tick, 0), tl.totalTicks);
  if (k >= tl.totalTicks) return tl.totalTicks;
  const m = measureAtTick(tl, k), t0 = tl.measureTick0[m];
  return Math.min(t0 + Math.round((k - t0) / step) * step, t0 + measureLen(tl, m));
}

// ── 分隔線：筆記用的黑色虛線，位置對齊 32 分音符格；一條一筆文件
export const DIVIDER_STEP = TPB / 8;
export function makeDivider(songId, m, t) {
  return { id: newId(), songId, kind: 'divider', m, t, updatedAt: localStamp() };
}
// 絕對 tick → 分隔線位置 {m, t}（吸附 32 分音符；落在小節線上算下一小節的開頭）
export function dividerAt(tl, tick) {
  const k = snapRangeTick(tl, tick, DIVIDER_STEP), n = tl.measureTick0.length;
  const m = Math.min(measureAtTick(tl, k), n - 1);
  return { m, t: k - tl.measureTick0[m] };
}
export function dividerTick(tl, d) {
  return d.m >= 0 && d.m < tl.measureTick0.length ? tl.measureTick0[d.m] + d.t : null;
}

// ── 數字標記：一段音符共幾顆（數字由使用者填）；位置格式與範圍相同
export const COUNT_MAX = 999;
export function makeCount(songId, { m0, t0, m1, t1 }, n) {
  return { id: newId(), songId, kind: 'count', m0, t0, m1, t1, n, updatedAt: localStamp() };
}
// 絕對 tick 區間 [s, e]（含兩端）內的音符數
export function countNotesIn(chart, tl, { s, e }) {
  let n = 0;
  chart.measures.forEach((me, m) => {
    const t0 = tl.measureTick0[m];
    if (t0 == null) return;
    for (const note of me.notes) if (t0 + note.t >= s && t0 + note.t <= e) n++;
  });
  return n;
}

// 所有音符的絕對 tick（由小到大）
export function noteTicks(chart, tl) {
  const out = [];
  chart.measures.forEach((me, m) => {
    const t0 = tl.measureTick0[m];
    if (t0 != null) for (const note of me.notes) out.push(t0 + note.t);
  });
  return out.sort((a, b) => a - b);
}
// 絕對 tick 區間 [s, e) → {m0,t0,m1,t1}（不吸附；e 落在小節線上算前一小節的結尾）
function spanToPos(tl, s, e) {
  const m0 = measureAtTick(tl, s), m1 = measureAtTick(tl, e - 1);
  return { m0, t0: s - tl.measureTick0[m0], m1, t1: e - tl.measureTick0[m1] };
}
export const countPos = (tl, { s, e }) => spanToPos(tl, s, Math.max(e, s + 1));
// 數字標記的範圍：兩端各吸附到最近的音符；兩端同一顆時終點＝起點＋1 tick；沒有音符時退回 16 分格
export function countFromTicks(chart, tl, a, b) {
  const ticks = noteTicks(chart, tl);
  if (!ticks.length) return rangeFromTicks(tl, a, b);
  const near = (x) => ticks.reduce((best, t) => (Math.abs(t - x) < Math.abs(best - x) ? t : best), ticks[0]);
  const s = near(Math.min(a, b)), e = near(Math.max(a, b));
  return countPos(tl, { s, e });
}
// 從 cur 往前（-1）／往後（1）跳到下一顆音符；沒有了就停在原地
export function stepNote(ticks, cur, dir) {
  if (dir > 0) { const t = ticks.find((x) => x > cur); return t === undefined ? cur : t; }
  for (let i = ticks.length - 1; i >= 0; i--) if (ticks[i] < cur) return ticks[i];
  return cur;
}
const FRAC_N = [[0, ''], [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']];
function beatPos(x) {
  const i = Math.floor(x + 1e-9), f = x - i, hit = FRAC_N.find(([v]) => Math.abs(v - f) < 1e-6);
  return hit ? `${i}${hit[1]}` : String(Math.round(x * 100) / 100);
}
// 顯示用：起訖音符各自的位置（第幾小節第幾拍）
export function countLabel(chart, tl, { s, e }) {
  const at = (k) => { const m = measureAtTick(tl, k); return { m, b: beatPos(1 + (k - tl.measureTick0[m]) / TPB) }; };
  const p = at(s);
  if (e - s <= 1) return `第 ${p.m + 1} 小節第 ${p.b} 拍`;
  const q = at(e);
  return p.m === q.m ? `第 ${p.m + 1} 小節第 ${p.b}–${q.b} 拍` : `第 ${p.m + 1} 小節第 ${p.b} 拍–第 ${q.m + 1} 小節第 ${q.b} 拍`;
}

// 新練習段的預設名稱：練習段 N（N 取目前沒用到的最小號碼）
export function nextPracticeName(ranges) {
  const used = new Set(ranges.map((r) => /^練習段 (\d+)$/.exec(r.text || '')).filter(Boolean).map((x) => Number(x[1])));
  let i = 1;
  while (used.has(i)) i++;
  return `練習段 ${i}`;
}

// 兩個絕對 tick（任意順序、未吸附）→ 正規化的 {m0,t0,m1,t1}，至少一格長
export function rangeFromTicks(tl, a, b) {
  const total = tl.totalTicks;
  let s = snapRangeTick(tl, Math.min(a, b)), e = snapRangeTick(tl, Math.max(a, b));
  if (e <= s) { e = Math.min(total, s + RANGE_STEP); if (e <= s) s = Math.max(0, e - RANGE_STEP); }
  const m0 = measureAtTick(tl, s), m1 = measureAtTick(tl, e - 1);
  return { m0, t0: s - tl.measureTick0[m0], m1, t1: e - tl.measureTick0[m1] };
}

const FRAC = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' };
function beatText(x) {
  const i = Math.floor(x + 1e-9), f = Math.round((x - i) * 4) / 4;
  return f in FRAC ? `${i}${FRAC[f]}` : String(Math.round(x * 100) / 100);
}

// 顯示用：整小節沿用「第 a–b 小節」。起訖都對齊拍子時寫含頭含尾的拍（第 2–3 拍）；
// 否則兩端都寫 16 分音符的位置（起點那一格、最後一格），如「第 2¼–3¾ 拍」
export function rangeLabel(r, chart) {
  const ms = (chart && chart.measures) || [];
  const whole = `第 ${r.m0 + 1}${r.m1 !== r.m0 ? `–${r.m1 + 1}` : ''} 小節`;
  if (!Number.isInteger(r.t0) || !Number.isInteger(r.t1) || !ms[r.m0] || !ms[r.m1]) return whole;
  const len1 = ms[r.m1].beats * TPB;
  if (r.t0 === 0 && r.t1 >= len1) return whole;
  const aligned = r.t0 % TPB === 0 && r.t1 % TPB === 0;
  const b0 = beatText(1 + r.t0 / TPB), b1 = beatText(aligned ? r.t1 / TPB : 1 + (r.t1 - RANGE_STEP) / TPB);
  if (r.m0 === r.m1) return b0 === b1 ? `第 ${r.m0 + 1} 小節第 ${b0} 拍` : `第 ${r.m0 + 1} 小節第 ${b0}–${b1} 拍`;
  return `第 ${r.m0 + 1} 小節第 ${b0} 拍–第 ${r.m1 + 1} 小節第 ${b1} 拍`;
}

const NEXT_HAND = { L: 'R', R: null };

export function cycleHand(doc, songId, m, t) {
  const base = doc ?? { id: `${songId}-h${m}`, songId, kind: 'hands', m, map: {} };
  const map = { ...base.map };
  const next = t in map ? NEXT_HAND[map[t]] : 'L';
  if (next) map[t] = next;
  else delete map[t];
  return { ...base, map };
}

// 紅藍點：一下打掉的音符做記號（'d' 紅、'k' 藍）；存法同手順，每小節一筆
const NEXT_DOT = { d: 'k', k: null };
export function cycleDot(doc, songId, m, t) {
  const base = doc ?? { id: `${songId}-o${m}`, songId, kind: 'dots', m, map: {} };
  const map = { ...base.map };
  const next = t in map ? NEXT_DOT[map[t]] : 'd';
  if (next) map[t] = next;
  else delete map[t];
  return { ...base, map };
}

// 手順與紅藍點共用：音符被移除後，修剪對應的記號
export function pruneHands(handDocs, chart) {
  const out = [];
  for (const doc of handDocs) {
    const map = {};
    for (const [key, hand] of Object.entries(doc.map)) {
      if (doc.m < chart.measures.length && getNote(chart, doc.m, Number(key))) map[key] = hand;
    }
    if (Object.keys(map).length !== Object.keys(doc.map).length) out.push({ ...doc, map });
  }
  return out;
}

export function clampRanges(ranges, measureCount) {
  return ranges.map((r) => ({ ...r, outOfRange: r.m0 >= measureCount || r.m1 >= measureCount }));
}

export function filterPractice(ranges, status) {
  return ranges
    .filter((r) => r.practice && (status === 'all' || r.status === status))
    .sort((a, b) => a.m0 - b.m0 || (a.t0 || 0) - (b.t0 || 0));
}

export function makeLog(songId, rangeId, ok, memo = '') {
  return { id: newId(), songId, rangeId, at: localStamp(), ts: Date.now(), ok, memo };
}

// 新到舊的比較：兩筆都有 ts 就比 ts，否則比 at（分鐘精度）；回傳 >0 代表 a 比 b 舊
function olderThan(a, b) {
  if (typeof a.ts === 'number' && typeof b.ts === 'number' && a.ts !== b.ts) return b.ts - a.ts;
  return a.at < b.at ? 1 : a.at > b.at ? -1 : 0;
}

export function summarizeLogs(logs, rangeId) {
  let count = 0;
  let okCount = 0;
  let last = null;
  for (const l of logs) {
    if (l.rangeId !== rangeId) continue;
    count++;
    if (l.ok) okCount++;
    if (!last || olderThan(l, last) <= 0) last = l;
  }
  return { count, okCount, last };
}

// 某一段的練習歷史，新到舊；同一分鐘且沒有 ts 的以陣列中較後面者為新
export function historyOf(logs, rangeId) {
  return logs
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.rangeId === rangeId)
    .sort((a, b) => olderThan(a.l, b.l) || b.i - a.i)
    .map(({ l }) => l);
}

// 剛記錄的紀錄在這段時間內可以撤銷
export const RETRACT_MS = 5000;
export function isRetractable(addedAtMs, nowMs, windowMs = RETRACT_MS) {
  return nowMs - addedAtMs >= 0 && nowMs - addedAtMs < windowMs;
}
