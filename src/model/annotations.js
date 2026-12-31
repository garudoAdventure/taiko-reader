import { newId, localStamp, getNote, TPB } from './chart.js';
import { measureAtTick } from './timing.js';

// 範圍標記的難易度，顏色由難易度決定（舊資料沒有 priority 的一律當「普」，舊的 color 欄位不再使用）
// 順序＝畫面上的選項順序與練習段排序：易 → 普 → 難
export const PRIORITIES = ['low', 'mid', 'high'];
export const PRIORITY_LABEL = { high: '難', mid: '普', low: '易' };
export const PRIORITY_COLOR = { high: '#c62828', mid: '#ff8a00', low: '#2fbf71' };
export const priorityOf = (k) => (PRIORITIES.includes(k && k.priority) ? k.priority : 'mid');
export const rangeColor = (k) => PRIORITY_COLOR[priorityOf(k)];
export const STATUSES = ['todo', 'doing', 'done'];
export const STATUS_LABEL = { todo: '生疏', doing: '穩定', done: '熟練' };

// 每首歌的練習段數量：Map<songId, { total, todo, doing, done }>；沒有練習段的歌不在裡面（狀態不明當「生疏」）
export function countPractice(marks) {
  const out = new Map();
  for (const k of marks || []) {
    if (!k || k.kind !== 'range') continue;
    if (!out.has(k.songId)) out.set(k.songId, { total: 0, todo: 0, doing: 0, done: 0 });
    const n = out.get(k.songId);
    n.total++;
    n[STATUSES.includes(k.status) ? k.status : 'todo']++;
  }
  return out;
}

export function makeMeasureNote(songId, m, text) {
  return { id: newId(), songId, kind: 'mnote', m, text, updatedAt: localStamp() };
}

// 範圍：m0／m1 是涵蓋到的小節；t0／t1（選填）是起點與終點在小節內的 tick。
// 剛好壓在起點線或終點線上的音符都不算在練習段內（見 practicePreview）。
// 沒有 t0／t1 的舊資料＝整小節（t0＝0、t1＝m1 小節長度）。
// practice 一律為 true（範圍標記都是練習段；欄位留著給還沒更新的舊版看）
export function makeRange(songId, a, b, { priority = 'mid', text = '', t0, t1 } = {}) {
  const r = {
    id: newId(), songId, kind: 'range',
    m0: Math.min(a, b), m1: Math.max(a, b),
    priority: PRIORITIES.includes(priority) ? priority : 'mid', text, practice: true, status: 'todo', updatedAt: localStamp(),
  };
  if (Number.isInteger(t0) && Number.isInteger(t1)) { r.t0 = t0; r.t1 = t1; }
  return r;
}

export const RANGE_STEP = TPB / 16; // 拖曳與微調的間格：64 分音符，線才放得進密集的音符之間
const RANGE_MIN = TPB / 4; // 起訖吸到同一格時給的長度：16 分音符

const measureLen = (tl, m) => (m + 1 < tl.measureTick0.length ? tl.measureTick0[m + 1] : tl.totalTicks) - tl.measureTick0[m];

// 範圍的絕對 tick 區間 [s, e)；起點小節不存在時回傳 null，終點超出譜面時截到結尾
export function rangeSpan(tl, r) {
  const n = tl.measureTick0.length;
  if (!(r.m0 >= 0) || r.m0 >= n || r.m1 < r.m0) return null;
  const s = Math.min(tl.measureTick0[r.m0] + (Number.isInteger(r.t0) ? r.t0 : 0), tl.totalTicks);
  const e = r.m1 >= n ? tl.totalTicks
    : Math.min(tl.totalTicks, tl.measureTick0[r.m1] + (Number.isInteger(r.t1) ? r.t1 : measureLen(tl, r.m1)));
  return e > s ? { s, e } : { s, e: Math.min(tl.totalTicks, s + RANGE_MIN) };
}

// 絕對 tick 吸附到所在小節的格子（預設 64 分音符）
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
// 數字標記的範圍：兩端各吸附到最近的音符；兩端同一顆時終點＝起點＋1 tick；沒有音符時退回範圍的格子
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

// 兩個絕對 tick（任意順序、未吸附）→ 正規化的 {m0,t0,m1,t1}；吸到同一格時給 16 分音符長
export function rangeFromTicks(tl, a, b) {
  const total = tl.totalTicks;
  let s = snapRangeTick(tl, Math.min(a, b)), e = snapRangeTick(tl, Math.max(a, b));
  if (e <= s) { e = Math.min(total, s + RANGE_MIN); if (e <= s) s = Math.max(0, e - RANGE_MIN); }
  const m0 = measureAtTick(tl, s), m1 = measureAtTick(tl, e - 1);
  return { m0, t0: s - tl.measureTick0[m0], m1, t1: e - tl.measureTick0[m1] };
}

const FRAC = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' };
function beatText(x) {
  const i = Math.floor(x + 1e-9), f = Math.round((x - i) * 4) / 4;
  return f in FRAC ? `${i}${FRAC[f]}` : String(Math.round(x * 100) / 100);
}

// 顯示用：整小節沿用「第 a–b 小節」。起訖都對齊拍子時寫含頭含尾的拍（第 2–3 拍）；
// 否則兩端都寫 16 分音符的位置（起點那一格、最後一格），如「第 2¼–3¾ 拍」。
// 線放在音符之間時，起訖先往後進到 16 分音符格，寫出來就是框到的第一格與最後一格
export function rangeLabel(r, chart) {
  const ms = (chart && chart.measures) || [];
  const whole = `第 ${r.m0 + 1}${r.m1 !== r.m0 ? `–${r.m1 + 1}` : ''} 小節`;
  if (!Number.isInteger(r.t0) || !Number.isInteger(r.t1) || !ms[r.m0] || !ms[r.m1]) return whole;
  const cell = TPB / 4, up = (t) => Math.ceil(t / cell) * cell;
  const len1 = ms[r.m1].beats * TPB;
  let m0 = r.m0, t0 = up(r.t0);
  const t1 = Math.min(up(r.t1), len1);
  if (m0 < r.m1 && t0 >= ms[m0].beats * TPB) { m0++; t0 = 0; }
  if (m0 === r.m1 && t0 >= t1) t0 = Math.max(0, t1 - cell);
  if (t0 === 0 && t1 >= len1) return `第 ${m0 + 1}${r.m1 !== m0 ? `–${r.m1 + 1}` : ''} 小節`;
  const aligned = t0 % TPB === 0 && t1 % TPB === 0;
  const b0 = beatText(1 + t0 / TPB), b1 = beatText(aligned ? t1 / TPB : 1 + (t1 - cell) / TPB);
  if (m0 === r.m1) return b0 === b1 ? `第 ${m0 + 1} 小節第 ${b0} 拍` : `第 ${m0 + 1} 小節第 ${b0}–${b1} 拍`;
  return `第 ${m0 + 1} 小節第 ${b0} 拍–第 ${r.m1 + 1} 小節第 ${b1} 拍`;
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

// 紅藍點：一下打掉的音符做記號（'d' 紅、'k' 藍、'dk' 左紅右藍、'kd' 左藍右紅）；存法同手順，每小節一筆
const NEXT_DOT = { d: 'k', k: 'dk', dk: 'kd', kd: null };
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

// 練習段預覽：範圍內的音符、長條（連打／氣球）與小節線，位置以 tick 計、從範圍起點算起
// 回傳 { start（範圍起點的絕對 tick）, len, items }；items：{ kind: 'note', type, x } / { kind: 'span', type, x, len } / { kind: 'bar', x }
// 範圍規則同 rangeSpan：沒有 t0／t1 就是整小節；終點超出譜面截到最後一小節結尾；起點不在譜面內回 null。
// 壓在起點線或終點線上的音符不算；只有整首歌最開頭例外（線沒辦法再往前移）
export function practicePreview(chart, r) {
  const ms = (chart && chart.measures) || [];
  const n = ms.length;
  if (!(r.m0 >= 0) || r.m0 >= n || !(r.m1 >= r.m0)) return null;
  const len = (m) => ms[m].beats * TPB;
  const start = [];
  for (let m = 0, acc = 0; m < n; m++) { start.push(acc); acc += len(m); }
  const abs = (m, t) => start[m] + t;
  const m1 = Math.min(r.m1, n - 1);
  const lo = abs(r.m0, Number.isInteger(r.t0) ? r.t0 : 0);
  const hi = abs(m1, r.m1 >= n || !Number.isInteger(r.t1) ? len(m1) : r.t1);
  const items = [];
  for (let m = r.m0; m <= m1; m++) {
    if (m > r.m0) items.push({ kind: 'bar', x: start[m] - lo });
    for (const x of [...(ms[m].notes || [])].sort((a, b) => a.t - b.t)) {
      const k = abs(m, x.t);
      if ((k > lo || (k === 0 && lo === 0)) && k < hi) items.push({ kind: 'note', type: x.type, x: k - lo });
    }
  }
  // 長條只要跟範圍有重疊就畫，超出範圍的部分截掉
  for (const sp of chart.spans || []) {
    if (!ms[sp.m0] || !ms[sp.m1]) continue;
    const s0 = Math.max(abs(sp.m0, sp.t0), lo), s1 = Math.min(abs(sp.m1, sp.t1), hi);
    if (s1 > s0 || (s0 === s1 && s0 > lo && s0 < hi)) items.push({ kind: 'span', type: sp.type, x: s0 - lo, len: s1 - s0 });
  }
  return { start: lo, len: hi - lo, items };
}

// 練習段排序：易 → 普 → 難，同難易度依譜面位置（不改動原陣列）
export function sortPractice(ranges) {
  return [...ranges]
    .sort((a, b) => PRIORITIES.indexOf(priorityOf(a)) - PRIORITIES.indexOf(priorityOf(b)) || a.m0 - b.m0 || (a.t0 || 0) - (b.t0 || 0));
}
