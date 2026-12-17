import { computeStats } from '../model/stats.js';
import { clampRanges } from '../model/annotations.js';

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

function rowBtn(label, cls, aria, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn ${cls}`;
  b.textContent = label;
  if (aria) b.setAttribute('aria-label', aria);
  b.addEventListener('click', onClick);
  return b;
}

// 筆記分頁：小節筆記＋範圍標記，依小節排序；超出譜面的只能刪除
export function noteItems(marks, measureCount) {
  const items = [];
  for (const k of clampRanges(marks.filter((x) => x.kind === 'range'), measureCount)) items.push({ mark: k, m: k.m0, out: k.outOfRange });
  for (const k of marks) if (k.kind === 'mnote') items.push({ mark: k, m: k.m, out: k.m >= measureCount });
  return items.sort((a, b) => a.m - b.m || (a.mark.kind === 'range' ? -1 : 1));
}

function renderNotes(el, ctx) {
  const n = ctx.chart ? ctx.chart.measures.length : 0;
  const items = noteItems(ctx.marks || [], n);
  if (!items.length) { placeholder(el, '還沒有筆記。點小節號碼寫筆記，在號碼列拖曳（手機：長按）選範圍。'); return; }
  const ul = document.createElement('ul');
  ul.className = 'note-list';
  for (const { mark: k, out } of items) {
    const li = document.createElement('li');
    li.className = `note-item${out ? ' out' : ''}`;
    const isRange = k.kind === 'range';
    const where = isRange ? (k.m0 === k.m1 ? `第 ${k.m0 + 1} 小節` : `第 ${k.m0 + 1}–${k.m1 + 1} 小節`) : `第 ${k.m + 1} 小節`;
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'note-main';
    main.disabled = out;
    if (isRange) {
      const dot = document.createElement('span');
      dot.className = 'annot-dot';
      dot.style.background = k.color;
      main.append(dot);
    }
    const w = document.createElement('b');
    w.textContent = where;
    main.append(w);
    if (isRange && k.practice) { const t = document.createElement('span'); t.className = 'note-tag'; t.textContent = '練習段'; main.append(t); }
    if (out) { const t = document.createElement('span'); t.className = 'note-tag warn'; t.textContent = '超出譜面'; main.append(t); }
    const txt = document.createElement('span');
    txt.className = 'note-text';
    txt.textContent = k.text || '';
    main.append(txt);
    main.addEventListener('click', () => ctx.onJump && ctx.onJump(isRange ? k.m0 : k.m));
    li.append(main);
    if (!out) li.append(rowBtn('編輯', '', `編輯${where}`, () => (isRange ? ctx.onEditRange(k.id) : ctx.onEditNote(k.m))));
    li.append(rowBtn('刪除', '', `刪除${where}`, () => ctx.onDelete(k.id)));
    ul.append(li);
  }
  el.replaceChildren(ul);
}

export function renderPanel(el, tab, ctx) {
  if (tab === 'stats') {
    if (ctx && ctx.chart) renderStats(el, ctx.chart);
    else placeholder(el, '沒有譜面資料。');
  } else if (tab === 'notes') renderNotes(el, ctx || {});
  else placeholder(el, '練習段會顯示在這裡。');
}
