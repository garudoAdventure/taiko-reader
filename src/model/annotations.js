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
  return { id: newId(), songId, rangeId, at: localStamp(), ok, memo };
}

export function summarizeLogs(logs, rangeId) {
  let count = 0;
  let okCount = 0;
  let last = null;
  for (const l of logs) {
    if (l.rangeId !== rangeId) continue;
    count++;
    if (l.ok) okCount++;
    if (!last || l.at >= last.at) last = l;
  }
  return { count, okCount, last };
}
