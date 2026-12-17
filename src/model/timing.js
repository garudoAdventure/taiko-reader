import { TPB } from './chart.js';

const effHs = (hs) => Math.max(0.1, Math.abs(hs));

export function buildTimeline(chart) {
  const measureTick0 = [];
  let total = 0;
  for (const m of chart.measures) { measureTick0.push(total); total += m.beats * TPB; }
  const totalTicks = total;
  const evs = (chart.events || [])
    .filter((e) => e.m >= 0 && e.m < chart.measures.length)
    .map((e) => ({ tick: measureTick0[e.m] + Math.min(Math.max(e.t || 0, 0), chart.measures[e.m].beats * TPB), bpm: e.bpm, hs: e.hs }))
    .sort((a, b) => a.tick - b.tick);
  const cuts = new Set([...measureTick0, ...evs.map((e) => e.tick)]);
  const ticks = [...cuts].filter((t) => t < totalTicks).sort((a, b) => a - b);
  const segs = [];
  let bpm = 120, hs = 1, ei = 0, time = 0, gx = 0;
  for (let i = 0; i < ticks.length; i++) {
    const tick0 = ticks[i], tick1 = i + 1 < ticks.length ? ticks[i + 1] : totalTicks;
    while (ei < evs.length && evs[ei].tick <= tick0) {
      if (evs[ei].bpm > 0) bpm = evs[ei].bpm;
      if (typeof evs[ei].hs === 'number' && Number.isFinite(evs[ei].hs)) hs = evs[ei].hs;
      ei++;
    }
    segs.push({ tick0, tick1, bpm, hs, time0: time, gx0: gx });
    const beats = (tick1 - tick0) / TPB;
    time += beats * (60 / bpm);
    gx += beats * effHs(hs);
  }
  return { measureTick0, totalTicks, segs, duration: time };
}

export function absTick(tl, m, t) { return tl.measureTick0[m] + t; }

function findSeg(segs, key, tick) {
  let lo = 0, hi = segs.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (segs[mid][key] <= tick) lo = mid; else hi = mid - 1; }
  return segs[lo];
}

export function measureAtTick(tl, tick) {
  const a = tl.measureTick0;
  if (!a.length) return 0;
  let lo = 0, hi = a.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a[mid] <= tick) lo = mid; else hi = mid - 1; }
  return lo;
}

const clampTick = (tl, tick) => Math.min(Math.max(tick, 0), tl.totalTicks);

export function timeAt(tl, tick) {
  if (!tl.segs.length) return 0;
  const k = clampTick(tl, tick), s = findSeg(tl.segs, 'tick0', k);
  return s.time0 + ((k - s.tick0) / TPB) * (60 / s.bpm);
}

export function tickAtTime(tl, sec) {
  if (!tl.segs.length) return 0;
  const s = findSeg(tl.segs, 'time0', Math.max(sec, 0));
  return clampTick(tl, s.tick0 + ((Math.max(sec, 0) - s.time0) / (60 / s.bpm)) * TPB);
}

export function xAt(tl, tick, mode, ppb) {
  if (!tl.segs.length) return 0;
  const k = clampTick(tl, tick);
  if (mode === 'even') return (k / TPB) * ppb;
  const s = findSeg(tl.segs, 'tick0', k);
  return (s.gx0 + ((k - s.tick0) / TPB) * effHs(s.hs)) * ppb;
}

export function tickAtX(tl, x, mode, ppb) {
  if (!tl.segs.length) return 0;
  if (mode === 'even') return clampTick(tl, (x / ppb) * TPB);
  const g = Math.max(x, 0) / ppb;
  const s = findSeg(tl.segs, 'gx0', g);
  return clampTick(tl, s.tick0 + ((g - s.gx0) / effHs(s.hs)) * TPB);
}
