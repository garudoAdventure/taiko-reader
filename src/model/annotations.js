import { newId, localStamp, getNote } from './chart.js';

export const RANGE_COLORS = ['#9b7bff', '#ff8a00', '#2fbf71', '#3fa7ff', '#ff5fa2'];
export const STATUSES = ['todo', 'doing', 'done'];

export function makeMeasureNote(songId, m, text) {
  return { id: newId(), songId, kind: 'mnote', m, text, updatedAt: localStamp() };
}

export function makeRange(songId, a, b, { color, text = '', practice = false } = {}) {
  return {
    id: newId(), songId, kind: 'range',
    m0: Math.min(a, b), m1: Math.max(a, b),
    color, text, practice, status: 'todo', updatedAt: localStamp(),
  };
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
    .sort((a, b) => a.m0 - b.m0);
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
