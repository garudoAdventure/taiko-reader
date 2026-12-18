import { computeStats } from '../model/stats.js';
import { clampRanges, filterPractice, rangeLabel, STATUSES, summarizeLogs, historyOf, isRetractable } from '../model/annotations.js';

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
    const where = isRange ? rangeLabel(k, ctx.chart) : `第 ${k.m + 1} 小節`;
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

export const STATUS_LABEL = { todo: '待練', doing: '練習中', done: '已熟練' };
const FILTERS = [['all', '全部'], ...STATUSES.map((s) => [s, STATUS_LABEL[s]])];


const div = (cls, text) => { const d = document.createElement('div'); d.className = cls; if (text != null) d.textContent = text; return d; };

// 練習段分頁。ctx.practice＝{ filter, expanded:Set, recent:Map(可撤銷的紀錄 id→時間), }
function renderPractice(el, ctx) {
  const ui = ctx.practice;
  const n = ctx.chart ? ctx.chart.measures.length : 0;
  const all = clampRanges((ctx.marks || []).filter((x) => x.kind === 'range' && x.practice), n);
  const bar = document.createElement('div');
  bar.className = 'prac-filter';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '篩選狀態');
  for (const [id, label] of FILTERS) {
    const b = rowBtn(label, `seg-btn${ui.filter === id ? ' on' : ''}`, null, () => { ui.filter = id; ctx.rerender(); });
    b.setAttribute('aria-pressed', String(ui.filter === id));
    bar.append(b);
  }
  const list = filterPractice(all, ui.filter).map((r) => all.find((x) => x.id === r.id));
  if (!all.length) { const p = document.createElement('p'); p.className = 'panel-empty'; p.textContent = '還沒有練習段。選取小節範圍時勾選「設為練習段」。'; el.replaceChildren(bar, p); return; }
  if (!list.length) { const p = document.createElement('p'); p.className = 'panel-empty'; p.textContent = '這個狀態下沒有練習段。'; el.replaceChildren(bar, p); return; }
  const ul = document.createElement('ul');
  ul.className = 'note-list prac-list';
  const logs = ctx.logs || [];
  for (const k of list) {
    const out = k.outOfRange;
    const status = STATUSES.includes(k.status) ? k.status : 'todo';
    const sum = summarizeLogs(logs, k.id);
    const hist = historyOf(logs, k.id);
    const open = ui.expanded.has(k.id);
    const li = document.createElement('li');
    li.className = `note-item prac-item${out ? ' out' : ''}`;
    const head = document.createElement('div');
    head.className = 'prac-head';
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'note-main';
    main.disabled = out;
    const dot = document.createElement('span'); dot.className = 'annot-dot'; dot.style.background = k.color; main.append(dot);
    // 有名稱就以名稱為主、位置為輔；沒有名稱就顯示位置
    const w = document.createElement('b'); w.className = 'prac-name'; w.textContent = k.text || rangeLabel(k, ctx.chart); main.append(w);
    if (out) { const t = document.createElement('span'); t.className = 'note-tag warn'; t.textContent = '超出譜面'; main.append(t); }
    const txt = document.createElement('span'); txt.className = 'note-text'; txt.textContent = k.text ? rangeLabel(k, ctx.chart) : ''; main.append(txt);
    main.addEventListener('click', () => ctx.onJump && ctx.onJump(k.m0));
    const stat = document.createElement('span');
    stat.className = 'prac-sum';
    stat.textContent = sum.count ? `${sum.count} 次・上次${sum.last.ok ? '可' : '不可'}` : '尚未練習';
    head.append(main, stat);

    const act = document.createElement('div');
    act.className = 'prac-actions';
    const seg = document.createElement('div');
    seg.className = 'seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', `${rangeLabel(k, ctx.chart)}狀態`);
    for (const s of STATUSES) {
      const b = rowBtn(STATUS_LABEL[s], `seg-btn${s === status ? ' on' : ''}`, null, () => ctx.onStatus(k.id, s));
      b.setAttribute('aria-pressed', String(s === status));
      seg.append(b);
    }
    act.append(seg);
    if (!out) {
      act.append(rowBtn('可', 'prac-ok', `${rangeLabel(k, ctx.chart)}記錄：可`, () => ctx.onLog(k.id, true)));
      act.append(rowBtn('不可', 'prac-ng', `${rangeLabel(k, ctx.chart)}記錄：不可`, () => ctx.onLog(k.id, false)));
    }
    // 「已記錄」與「撤銷」在整個撤銷視窗內一起顯示（以紀錄時間判斷）
    const now = Date.now();
    const fresh = [...ui.recent.entries()].filter(([, e]) => e.rangeId === k.id && isRetractable(e.addedAt, now)).sort((a, b) => b[1].addedAt - a[1].addedAt)[0];
    if (fresh) {
      const f = document.createElement('span'); f.className = 'prac-flash'; f.setAttribute('role', 'status'); f.textContent = '已記錄'; act.append(f);
      const u = rowBtn('撤銷', 'prac-undo', `${rangeLabel(k, ctx.chart)}撤銷剛記錄的結果`, () => ctx.onRetract(fresh[0]));
      u.disabled = !fresh[1].saved;
      act.append(u);
    }
    const tg = rowBtn(open ? '收起' : `歷史（${sum.count}）`, '', `${open ? '收起' : '展開'}${rangeLabel(k, ctx.chart)}歷史`, () => {
      if (open) ui.expanded.delete(k.id); else ui.expanded.add(k.id);
      ctx.rerender();
    });
    tg.setAttribute('aria-expanded', String(open));
    act.append(tg);
    if (!out && ctx.onEditRange) act.append(rowBtn('編輯', '', `編輯${k.text || rangeLabel(k, ctx.chart)}`, () => ctx.onEditRange(k.id)));
    li.append(head, act);

    if (open) {
      const box = document.createElement('div');
      box.className = 'prac-detail';
      const memo = document.createElement('textarea');
      memo.className = 'annot-text prac-memo';
      memo.rows = 2;
      memo.setAttribute('aria-label', `${rangeLabel(k, ctx.chart)}備註（附在最新一筆）`);
      if (hist.length) {
        memo.placeholder = '備註（附在最新一筆）';
        memo.value = hist[0].memo || '';
        memo.addEventListener('change', () => ctx.onMemo(hist[0].id, memo.value.trim()));
        memo.addEventListener('blur', () => ctx.later(ctx.rerender, 300));
      } else { memo.placeholder = '先記錄一次才能寫備註'; memo.disabled = true; }
      box.append(memo);
      const hl = document.createElement('ul');
      hl.className = 'prac-hist';
      for (const l of hist) {
        const row = document.createElement('li');
        const res = document.createElement('b'); res.className = l.ok ? 'ok' : 'ng'; res.textContent = l.ok ? '可' : '不可';
        const at = document.createElement('span'); at.textContent = l.at;
        row.append(res, at);
        if (l.memo) { const m = document.createElement('span'); m.className = 'prac-memo-text'; m.textContent = l.memo; row.append(m); }
        hl.append(row);
      }
      if (!hist.length) { const e = document.createElement('li'); e.className = 'panel-empty'; e.textContent = '還沒有紀錄'; hl.append(e); }
      box.append(hl);
      li.append(box);
    }
    ul.append(li);
  }
  el.replaceChildren(bar, ul);
}

export function renderPanel(el, tab, ctx) {
  if (tab === 'stats') {
    if (ctx && ctx.chart) renderStats(el, ctx.chart);
    else placeholder(el, '沒有譜面資料。');
  } else if (tab === 'notes') renderNotes(el, ctx || {});
  else if (ctx && ctx.practice) renderPractice(el, ctx);
  else placeholder(el, '沒有譜面資料。');
}
