import { TPB } from '../model/chart.js';
import { clampRanges, sortPractice, rangeLabel, STATUSES, STATUS_LABEL, practicePreview, rangeColor, PRIORITIES, PRIORITY_LABEL, PRIORITY_COLOR, priorityOf } from '../model/annotations.js';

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



const div = (cls, text) => { const d = document.createElement('div'); d.className = cls; if (text != null) d.textContent = text; return d; };

// 練習段預覽：照譜面位置排的紅藍點，大音符大一點，長條照實際長度，小節之間一條細線。
// 間距跟長帶一樣：xOf(絕對 tick) 回傳長帶上的位置（以 HS 1 的拍數計），會隨 HS 改變。
// 放不下的部分由 CSS 在右邊淡出
const SVG_NS = 'http://www.w3.org/2000/svg';
const PV = { h: 24, beat: 25, r: 3.9, R: 6 }; // beat：HS 1 時每拍幾 px；音符直徑對間距的比例跟長帶 100% 時一樣
const SPAN_FILL = { roll: 'var(--roll)', bigroll: 'var(--roll)', balloon: 'var(--balloon)' };
const evenBeats = (tick) => tick / TPB;
export function previewSvg({ start, len, items }, xOf = evenBeats) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const add = (tag, attrs) => { const e = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); svg.append(e); };
  const x0 = xOf(start);
  const cy = PV.h / 2, X = (x) => PV.R + (xOf(start + x) - x0) * PV.beat;
  for (const it of items) if (it.kind === 'bar') add('rect', { x: X(it.x) - 0.75, y: cy - 9, width: 1.5, height: 18, fill: 'var(--mute)', 'fill-opacity': 0.5 });
  for (const it of items) if (it.kind === 'span') {
    const r = it.type === 'bigroll' ? PV.R : PV.r, xs = X(it.x);
    add('rect', { x: xs - r, y: cy - r, width: X(it.x + it.len) - xs + r * 2, height: r * 2, rx: r, fill: SPAN_FILL[it.type] || 'var(--roll)', stroke: '#111', 'stroke-width': 0.75 });
  }
  // 跟長帶一樣：大音符先畫；同大小由後往前畫，前面的音符在上面
  const notes = items.filter((it) => it.kind === 'note');
  const isBig = (t) => t === 'D' || t === 'K';
  for (const big of [true, false]) for (let i = notes.length - 1; i >= 0; i--) {
    const it = notes[i];
    if (isBig(it.type) !== big) continue;
    add('circle', { cx: X(it.x), cy, r: big ? PV.R : PV.r, fill: it.type === 'k' || it.type === 'K' ? 'var(--ka)' : 'var(--don)', stroke: '#111', 'stroke-width': 0.75 });
  }
  const w = Math.max(1, Math.ceil(X(len) + PV.R));
  svg.setAttribute('width', w); svg.setAttribute('height', PV.h); svg.setAttribute('viewBox', `0 0 ${w} ${PV.h}`);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

// 難易度選單（點圓圈跳出）：易／普／難
function prioMenu(k, ctx, close) {
  const menu = document.createElement('div');
  menu.className = 'prac-prio-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '難易度');
  const cur = priorityOf(k);
  for (const p of PRIORITIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `prac-prio-opt${p === cur ? ' on' : ''}`;
    b.setAttribute('role', 'menuitemradio');
    b.setAttribute('aria-checked', String(p === cur));
    const d = document.createElement('span'); d.className = 'annot-dot'; d.style.background = PRIORITY_COLOR[p];
    b.append(d, document.createTextNode(PRIORITY_LABEL[p]));
    b.addEventListener('click', () => { close(); if (p !== cur && ctx.onPriority) ctx.onPriority(k.id, p); });
    menu.append(b);
  }
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  return menu;
}

// 改名：名稱換成輸入框，Enter／離開欄位＝存，Esc＝取消
function renameInput(k, ctx, done) {
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'annot-input prac-rename';
  inp.maxLength = 40;
  inp.value = k.text || '';
  inp.placeholder = rangeLabel(k, ctx.chart);
  inp.setAttribute('aria-label', '練習段名稱');
  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    done();
    const v = inp.value.trim();
    if (save && v !== (k.text || '') && ctx.onRename) ctx.onRename(k.id, v);
  };
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  inp.addEventListener('blur', () => finish(true));
  return inp;
}

// 練習段面板。ctx.practice＝{ prioOpen（開著難易度選單的 id）, renaming（正在改名的 id）, offMenu }
function renderPractice(el, ctx) {
  const ui = ctx.practice;
  if (ui.offMenu) { ui.offMenu(); ui.offMenu = null; }
  let focusAfter = null;
  const n = ctx.chart ? ctx.chart.measures.length : 0;
  const all = clampRanges((ctx.marks || []).filter((x) => x.kind === 'range'), n);
  if (!all.length) { placeholder(el, '還沒有練習段。按上方「編輯」，選「練習段」後在長帶上拖曳選取範圍。'); return; }
  const list = sortPractice(all);
  const ul = document.createElement('ul');
  ul.className = 'note-list prac-list';
  for (const k of list) {
    const out = k.outOfRange;
    const status = STATUSES.includes(k.status) ? k.status : 'todo';
    const li = document.createElement('li');
    li.className = `note-item prac-item${out ? ' out' : ''}`;
    const head = document.createElement('div');
    head.className = 'prac-head';
    const nameText = k.text || rangeLabel(k, ctx.chart);

    // 圓圈＝難易度，點了跳出選單
    const prio = document.createElement('button');
    prio.type = 'button';
    prio.className = 'prac-prio';
    prio.setAttribute('aria-label', `${nameText}難易度：${PRIORITY_LABEL[priorityOf(k)]}，按下變更`);
    prio.setAttribute('aria-haspopup', 'menu');
    const open = ui.prioOpen === k.id;
    prio.setAttribute('aria-expanded', String(open));
    const dot = document.createElement('span'); dot.className = 'annot-dot'; dot.style.background = rangeColor(k); prio.append(dot);
    prio.addEventListener('click', () => { ui.prioOpen = open ? null : k.id; ui.renaming = null; ctx.rerender(); });
    head.append(prio);
    if (open) {
      const close = () => { ui.prioOpen = null; ctx.rerender(); };
      const menu = prioMenu(k, ctx, close);
      head.append(menu);
      focusAfter = menu.querySelector('.on') || menu.firstChild;
      // 點選單以外的地方就關掉
      const onDown = (e) => { if (!menu.contains(e.target) && !prio.contains(e.target)) close(); };
      document.addEventListener('pointerdown', onDown, true);
      ui.offMenu = () => document.removeEventListener('pointerdown', onDown, true);
    }

    // 名稱：點了直接改名（沒有名稱的舊練習段顯示位置）
    if (ui.renaming === k.id) {
      const inp = renameInput(k, ctx, () => { ui.renaming = null; ctx.rerender(); });
      head.append(inp);
      focusAfter = inp;
    } else {
      const name = document.createElement('button');
      name.type = 'button';
      name.className = 'prac-name';
      name.textContent = nameText;
      name.setAttribute('aria-label', `${nameText}，按下改名`);
      name.addEventListener('click', () => { ui.renaming = k.id; ui.prioOpen = null; ctx.rerender(); });
      head.append(name);
    }
    if (out) { const t = document.createElement('span'); t.className = 'note-tag'; t.textContent = '超出譜面'; head.append(t); }

    // 預覽：點了跳到這一段
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'prac-pv';
    jump.disabled = out;
    jump.setAttribute('aria-label', `跳到${nameText}`);
    const preview = practicePreview(ctx.chart, k);
    if (preview) jump.append(previewSvg(preview, ctx.previewX));
    jump.addEventListener('click', () => ctx.onJump && ctx.onJump(k));
    head.append(jump);

    // ⋯：開完整的編輯視窗（微調範圍、刪除）
    if (!out && ctx.onEditRange) {
      const more = rowBtn('⋯', 'prac-more', `${nameText}更多設定（範圍、刪除）`, () => ctx.onEditRange(k.id));
      head.append(more);
    }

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
    li.append(head, act);
    ul.append(li);
  }
  el.replaceChildren(ul);
  if (focusAfter) focusAfter.focus();
}

export function renderPanel(el, ctx) {
  if (ctx && ctx.practice) renderPractice(el, ctx);
  else placeholder(el, '沒有譜面資料。');
}
