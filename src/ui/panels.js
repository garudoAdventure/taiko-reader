import { computeStats } from '../model/stats.js';

export const TABS = [
  { id: 'practice', label: '練習段' },
  { id: 'notes', label: '筆記' },
  { id: 'stats', label: '統計' },
];

export function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const fmtBpm = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function statRow(label, value) {
  const row = document.createElement('div');
  row.className = 'stat';
  const k = document.createElement('span');
  k.className = 'stat-k';
  k.textContent = label;
  const v = document.createElement('b');
  v.className = 'stat-v';
  v.textContent = value;
  row.append(k, v);
  return row;
}

function renderStats(el, chart) {
  const s = computeStats(chart);
  const grid = document.createElement('div');
  grid.className = 'stats';
  grid.append(
    statRow('總音符', String(s.total)),
    statRow('咚', `${s.don}（${Math.round(s.donRatio * 100)}%）`),
    statRow('咔', `${s.ka}（${s.total ? 100 - Math.round(s.donRatio * 100) : 0}%）`),
    statRow('最長連段', s.longest.count ? `${s.longest.count} 連（第 ${s.longest.startMeasure} 小節起）` : '—'),
    statRow('BPM', s.bpmMin === s.bpmMax ? fmtBpm(s.bpmMin) : `${fmtBpm(s.bpmMin)}–${fmtBpm(s.bpmMax)}`),
    statRow('演奏時間', formatDuration(s.duration)),
  );
  el.replaceChildren(grid);
}

function placeholder(el, text) {
  const p = document.createElement('p');
  p.className = 'panel-empty';
  p.textContent = text;
  el.replaceChildren(p);
}

export function renderPanel(el, tab, ctx) {
  if (tab === 'stats') {
    if (ctx && ctx.chart) renderStats(el, ctx.chart);
    else placeholder(el, '沒有譜面資料。');
  } else if (tab === 'notes') placeholder(el, '小節筆記會顯示在這裡。');
  else placeholder(el, '練習段會顯示在這裡。');
}
