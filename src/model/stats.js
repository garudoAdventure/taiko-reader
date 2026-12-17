import { TPB } from './chart.js';
import { buildTimeline, absTick } from './timing.js';

export function computeStats(chart) {
  const tl = buildTimeline(chart);
  const all = [];
  chart.measures.forEach((measure, m) => {
    for (const n of measure.notes) all.push({ abs: absTick(tl, m, n.t), m, type: n.type });
  });
  all.sort((a, b) => a.abs - b.abs);
  const total = all.length;
  const don = all.filter((n) => n.type === 'd' || n.type === 'D').length;
  const ka = total - don;
  let longest = { count: 0, startMeasure: 0 };
  let runStart = 0;
  for (let i = 0; i < total; i++) {
    if (i > 0 && all[i].abs - all[i - 1].abs > TPB / 4) runStart = i;
    const count = i - runStart + 1;
    if (count > longest.count) longest = { count, startMeasure: all[runStart].m + 1 };
  }
  const bpms = tl.segs.map((s) => s.bpm);
  return {
    total, don, ka,
    donRatio: total ? don / total : 0,
    longest,
    bpmMin: bpms.length ? Math.min(...bpms) : 0,
    bpmMax: bpms.length ? Math.max(...bpms) : 0,
    duration: tl.duration,
  };
}
