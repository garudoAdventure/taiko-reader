// 單一小節修正：純函式（有單元測試）＋ 修正面板
import { TPB, GRIDS, FINE_GRIDS, measureTicks, cycleNote, getNote } from '../model/chart.js';
import { pruneHands } from '../model/annotations.js';

// ---- 純函式 ----

const stepOf = (grid) => TPB / grid;

// 依 拍數×格數 產生的格線位置（tick）
export function gridTicks(measure) {
  const step = stepOf(measure.grid), n = Math.round(measure.beats * measure.grid), out = [];
  for (let i = 0; i < n; i++) out.push(i * step);
  return out;
}

// 格線位置，再加上不在格線上的音符位置（讓它們也點得到）
export function cellTicks(measure) {
  const set = new Set(gridTicks(measure));
  for (const n of measure.notes || []) set.add(n.t);
  return [...set].sort((a, b) => a - b);
}

export function tickLabel(t) {
  const beat = Math.floor(t / TPB) + 1, rem = t % TPB;
  return rem ? `第 ${beat} 拍＋${rem}/${TPB}` : `第 ${beat} 拍`;
}

const absOf = (chart, m, t) => {
  let a = 0;
  for (let i = 0; i < m; i++) a += measureTicks(chart.measures[i]);
  return a + t;
};

// 位置可能越過小節尾端：往後面的小節進位。小節尾端（最後一小節）可以停在 t = 小節長度。
export function normalizePos(chart, m, t) {
  const n = chart.measures.length;
  if (!Number.isFinite(t) || !Number.isInteger(m) || m < 0 || m >= n) return null;
  t = Math.max(0, t);
  for (;;) {
    const len = measureTicks(chart.measures[m]);
    if (t < len) return { m, t };
    if (m + 1 < n) { t -= len; m++; continue; }
    return t === len ? { m, t } : null;
  }
}

export function spansOfMeasure(chart, m) {
  const s0 = absOf(chart, m, 0), s1 = s0 + measureTicks(chart.measures[m]), out = [];
  chart.spans.forEach((sp, i) => {
    if (absOf(chart, sp.m0, sp.t0) < s1 && absOf(chart, sp.m1, sp.t1) > s0) out.push(i);
  });
  return out;
}

export function addSpan(chart, type, m, t) {
  const start = normalizePos(chart, m, t);
  if (!start || start.t >= measureTicks(chart.measures[start.m])) return -1;
  const a = absOf(chart, start.m, start.t);
  const end = normalizePos(chart, start.m, start.t + TPB) || normalizePos(chart, chart.measures.length - 1, measureTicks(chart.measures.at(-1)));
  if (!end || absOf(chart, end.m, end.t) <= a) return -1;
  const sp = { type, m0: start.m, t0: start.t, m1: end.m, t1: end.t };
  if (type === 'balloon') sp.count = 5;
  chart.spans.push(sp);
  return chart.spans.length - 1;
}

// which: 'start' | 'end'。結果必須起點在前；失敗回傳 false 且不改動。
export function setSpanPos(chart, idx, which, m, t) {
  const sp = chart.spans[idx];
  const p = normalizePos(chart, m, t);
  if (!sp || !p) return false;
  const a = absOf(chart, p.m, p.t);
  if (which === 'start') {
    if (a >= absOf(chart, sp.m1, sp.t1)) return false;
    sp.m0 = p.m; sp.t0 = p.t;
  } else {
    if (a <= absOf(chart, sp.m0, sp.t0)) return false;
    sp.m1 = p.m; sp.t1 = p.t;
  }
  return true;
}

export function removeSpan(chart, idx) { chart.spans.splice(idx, 1); }

export function setSpanType(span, type) {
  span.type = type;
  if (type === 'balloon') { if (!(span.count >= 1)) span.count = 5; } else delete span.count;
}

export function setSpanCount(span, value) {
  if (String(value).trim() === '') return;
  const v = Math.floor(Number(value));
  if (!Number.isFinite(v)) return;
  span.count = Math.max(1, v);
}

export function eventsOfMeasure(chart, m) { return chart.events.filter((e) => e.m === m); }

const evCmp = (a, b) => a.m - b.m || a.t - b.t;
const isFirst = (m, t) => m === 0 && t === 0;

// patch 的欄位值為 undefined／非數字 → 移除該欄位；兩欄都沒有（且不是第一個事件）→ 移除事件
export function upsertEvent(chart, m, t, patch) {
  let e = chart.events.find((x) => x.m === m && x.t === t);
  if (!e) { e = { m, t }; chart.events.push(e); chart.events.sort(evCmp); }
  for (const k of ['bpm', 'hs']) {
    if (!(k in patch)) continue;
    if (typeof patch[k] === 'number' && Number.isFinite(patch[k])) e[k] = patch[k]; else delete e[k];
  }
  if (!('bpm' in e) && !('hs' in e) && !isFirst(m, t)) chart.events.splice(chart.events.indexOf(e), 1);
  return e;
}

export function removeEvent(chart, m, t) {
  if (isFirst(m, t)) return false;
  const i = chart.events.findIndex((x) => x.m === m && x.t === t);
  if (i < 0) return false;
  chart.events.splice(i, 1);
  return true;
}

export function moveEvent(chart, m, t, m2, t2) {
  if (isFirst(m, t) || isFirst(m2, t2)) return false;
  const e = chart.events.find((x) => x.m === m && x.t === t);
  if (!e || chart.events.some((x) => x.m === m2 && x.t === t2)) return false;
  e.m = m2; e.t = t2;
  chart.events.sort(evCmp);
  return true;
}

// 某位置當時生效的 BPM／HS
export function effectiveAt(chart, m, t) {
  let bpm = null, hs = 1;
  for (const e of chart.events) {
    if (evCmp(e, { m, t }) > 0) break;
    if (e.bpm > 0) bpm = e.bpm;
    if (typeof e.hs === 'number') hs = e.hs;
  }
  return { bpm, hs };
}

export const MAX_BEATS = 16;

// 拍數以 0.5 為單位、最多 16。縮短時：超出的音符移除、事件移到下一小節開頭（或刪除）、長條終點夾到小節尾端。
export function setBeats(chart, m, beats) {
  const measure = chart.measures[m];
  if (!measure || !(beats > 0) || beats > MAX_BEATS || !Number.isInteger(beats * 2)) return null;
  measure.beats = beats;
  const len = measureTicks(measure), lastM = m === chart.measures.length - 1;
  const before = measure.notes.length;
  measure.notes = measure.notes.filter((n) => n.t < len);
  // 超出的事件：移到下一小節開頭；該位置已有事件（或沒有下一小節）就刪除，絕不合併覆蓋
  const moved = chart.events.filter((e) => e.m === m && e.t >= len);
  let movedEvents = 0, droppedEvents = 0;
  for (const e of moved) {
    removeEvent(chart, e.m, e.t);
    if (lastM || chart.events.some((x) => x.m === m + 1 && x.t === 0)) { droppedEvents++; continue; }
    e.m = m + 1; e.t = 0;
    chart.events.push(e); chart.events.sort(evCmp);
    movedEvents++;
  }
  const clamp = (sp, a, b, key) => {
    if (sp[a] !== m || sp[key] < len) return;
    if (lastM) { if (key === 't1') sp[key] = len; } else { sp[a] = m + 1; sp[key] = 0; }
  };
  let removedSpans = 0;
  chart.spans = chart.spans.filter((sp) => {
    clamp(sp, 'm0', 'm1', 't0'); clamp(sp, 'm1', 'm0', 't1');
    if (lastM && sp.m0 === m && sp.t0 >= len) { removedSpans++; return false; }
    if (absOf(chart, sp.m0, sp.t0) >= absOf(chart, sp.m1, sp.t1)) { removedSpans++; return false; }
    return true;
  });
  return { removedNotes: before - measure.notes.length, removedSpans, movedEvents, droppedEvents };
}

// 格子選單：平常只列 GRIDS；這個小節辨識出 16／24 格時額外列出目前的值，選單才不會空白
export function gridOptions(grid) {
  return GRIDS.includes(grid) || !FINE_GRIDS.includes(grid) ? GRIDS : [...GRIDS, grid];
}

export function setGrid(chart, m, grid) {
  if (!chart.measures[m] || !FINE_GRIDS.includes(grid)) return false;
  chart.measures[m].grid = grid;
  return true;
}

// 修改後清除該小節旗標；「缺 BPM」要等 BPM 補上、「氣球打數」要等打數填好才會消失
export function clearMeasureFlags(chart, m) {
  const fl = chart.flags && chart.flags[m];
  if (!fl) return;
  const noBpm = !(chart.events[0] && chart.events[0].bpm > 0);
  const noCount = (chart.spans || []).some((s) => s.type === 'balloon' && s.m0 === m && !(s.count >= 1));
  const keep = fl.filter((f) => (f === 'nobpm' && noBpm) || (f === 'count' && noCount));
  if (keep.length) chart.flags[m] = keep; else delete chart.flags[m];
}

// 儲存前：音符被移除後修剪手順；回傳要寫入與要刪除的文件
export function handWrites(handDocs, chart) {
  const put = [], del = [];
  for (const d of pruneHands(handDocs, chart)) {
    if (Object.keys(d.map).length) put.push(d); else del.push(d.id);
  }
  return { put, del };
}

// ---- 畫面 ----

const PADX = 24;          // 格子與原圖兩側的留白，讓最左／最右的格子不被切掉
const MIN_CELL = 28;      // 每格最小寬度；不夠寬時橫向捲動
const CROP_PAD_TOP = 36, CROP_PAD_BOTTOM = 14; // 與匯入總覽的裁切邊界一致
const SPAN_LABEL = { roll: '連打', bigroll: '大連打', balloon: '氣球' };
const NOTE_LABEL = { d: '咚', k: '咔', D: '大咚', K: '大咔' };

function el(tag, cls, text, attrs) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}
const button = (label, cls, attrs) => el('button', `btn ${cls || ''}`.trim(), label, { type: 'button', ...attrs });
function numInput(value, label, attrs) {
  const i = el('input', 'imp-input med-num', null, { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': label, ...attrs });
  i.value = value == null ? '' : String(value);
  return i;
}
function select(options, value, label) {
  const s = el('select', 'imp-input', null, { 'aria-label': label });
  for (const [v, text] of options) { const o = el('option', null, text); o.value = String(v); s.append(o); }
  s.value = String(value);
  return s;
}

const posText = (chart, m, t) => `第 ${m + 1} 小節 ${tickLabel(t)}`;

export function openMeasureEditor(host, { chart, m, imageCanvas = null, onChange = () => {}, onNavigate = () => {}, onClose = () => {} }) {
  let cur = m, pick = null, notice = '', closed = false;
  const root = el('div', 'med', null, { role: 'dialog', 'aria-modal': 'true', 'aria-label': '修正小節', tabindex: '-1' });
  const bar = el('div', 'toolbar med-bar');
  const bPrev = button('←', '', { 'aria-label': '上一小節' });
  const title = el('strong', 'med-title', '', { 'aria-live': 'polite' });
  const bNext = button('→', '', { 'aria-label': '下一小節' });
  const bClose = button('完成修正', 'primary med-close');
  bar.append(bPrev, title, bNext, bClose);
  const body = el('div', 'med-body');
  root.append(bar, body);
  host.append(root);

  const measure = () => chart.measures[cur];
  const changed = () => { clearMeasureFlags(chart, cur); onChange(cur); render(); };
  function show(next) {
    if (next < 0 || next >= chart.measures.length || closed) return;
    cur = next; notice = '';
    onNavigate(cur);
    render();
  }
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    onClose();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (pick) { pick = null; render(); } else close(); return; }
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(cur - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); show(cur + 1); }
  }
  document.addEventListener('keydown', onKey, true);
  bPrev.addEventListener('click', () => show(cur - 1));
  bNext.addEventListener('click', () => show(cur + 1));
  bClose.addEventListener('click', close);

  function drawCrop(canvas, cssW, cssH) {
    const b = chart.source && chart.source.boxes && chart.source.boxes[cur];
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`; canvas.style.height = `${cssH}px`;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const sy = Math.max(0, Math.floor(b[1] - CROP_PAD_TOP)), ey = Math.min(imageCanvas.height, Math.ceil(b[3] + CROP_PAD_BOTTOM));
    ctx.drawImage(imageCanvas, b[0], sy, b[2] - b[0], ey - sy, PADX * dpr, 0, (cssW - PADX * 2) * dpr, canvas.height);
  }

  function render() {
    if (closed) return;
    const keepY = body.scrollTop, oldScroll = body.querySelector('.med-scroll'), keepX = oldScroll ? oldScroll.scrollLeft : 0;
    const me = measure(), len = measureTicks(me), ticks = cellTicks(me);
    title.textContent = `第 ${cur + 1} / ${chart.measures.length} 小節`;
    bPrev.disabled = cur <= 0; bNext.disabled = cur >= chart.measures.length - 1;

    const nodes = [];
    const hint = el('p', 'imp-note med-hint', '', { role: 'status' });
    if (pick) {
      hint.textContent = `點格子設定第 ${pick.idx + 1} 個長條的${pick.which === 'start' ? '起點' : '終點'}（可用 ← → 換小節）${notice ? `。${notice}` : ''}`;
      const cancel = button('取消', '', { 'aria-label': '取消設定位置' });
      cancel.addEventListener('click', () => { pick = null; render(); });
      hint.append(' ', cancel);
    } else if (notice) hint.textContent = notice;
    hint.hidden = !hint.textContent;
    nodes.push(hint);

    // 格子寬度：至少每格 MIN_CELL，視窗較寬就撐滿；不夠寬就橫向捲動
    const stepW = Math.max(MIN_CELL, Math.floor(((body.clientWidth || 360) - 24 - PADX * 2) / Math.max(1, me.beats * me.grid)));
    const W = stepW * me.beats * me.grid, innerW = W + PADX * 2;
    const X = (t) => PADX + (t / len) * W;

    const hasCrop = !!(imageCanvas && chart.source && chart.source.boxes && chart.source.boxes[cur]);
    if (!hasCrop) nodes.push(el('p', 'imp-note med-nocrop', '沒有原圖可對照'));
    const scroll = el('div', 'med-scroll');
    const inner = el('div', 'med-inner');
    inner.style.width = `${innerW}px`;
    if (hasCrop) {
      const b = chart.source.boxes[cur];
      const h = Math.min(96, Math.max(56, Math.round((b[3] - b[1] + CROP_PAD_TOP + CROP_PAD_BOTTOM) * W / Math.max(1, b[2] - b[0]))));
      const canvas = el('canvas', 'med-crop', null, { 'aria-hidden': 'true' });
      inner.append(canvas);
      drawCrop(canvas, innerW, h);
    }

    // 長條橫條
    const idxs = spansOfMeasure(chart, cur);
    const s0 = absOf(chart, cur, 0);
    const spanBox = el('div', 'med-spans');
    spanBox.style.height = `${Math.max(0, idxs.length) * 24}px`;
    idxs.forEach((i, row) => {
      const sp = chart.spans[i];
      const a = Math.max(0, absOf(chart, sp.m0, sp.t0) - s0), z = Math.min(len, absOf(chart, sp.m1, sp.t1) - s0);
      const bar2 = el('div', `med-span ${sp.type}`, `${i + 1}．${SPAN_LABEL[sp.type] || sp.type}${sp.type === 'balloon' ? ` ${sp.count ?? '？'}` : ''}${sp.m0 < cur ? ' ◀' : ''}${sp.m1 > cur ? ' ▶' : ''}`, { 'aria-hidden': 'true' });
      bar2.style.left = `${X(a)}px`; bar2.style.width = `${Math.max(6, X(z) - X(a))}px`; bar2.style.top = `${row * 24}px`;
      spanBox.append(bar2);
    });
    inner.append(spanBox);

    // 格子
    const grid = el('div', 'med-grid');
    for (let t = 0; t <= len; t += TPB / me.grid) {
      if (t > len + 0.001) break;
      const line = el('div', `med-tick${t % TPB === 0 ? ' beat' : ''}`, null, { 'aria-hidden': 'true' });
      line.style.left = `${X(t)}px`;
      grid.append(line);
    }
    const onGrid = new Set(gridTicks(me));
    for (const t of ticks) {
      const type = getNote(chart, cur, t);
      const w = onGrid.has(t) ? stepW : Math.min(stepW, 20);
      const c = el('button', `med-cell${type ? ` n-${type === type.toLowerCase() ? 's' : 'b'} ${type === 'd' || type === 'D' ? 'don' : 'ka'}` : ''}${onGrid.has(t) ? '' : ' off'}`, null, {
        type: 'button', 'aria-label': `${tickLabel(t)} ${type ? NOTE_LABEL[type] : '空'}${onGrid.has(t) ? '' : '（偏離格線）'}`,
      });
      c.style.left = `${X(t) - w / 2}px`; c.style.width = `${w}px`;
      if (type) c.append(el('span', 'med-dot', null, { 'aria-hidden': 'true' }));
      c.addEventListener('click', () => {
        if (pick) {
          if (!setSpanPos(chart, pick.idx, pick.which, cur, t)) { notice = '起點必須在終點之前'; render(); return; }
          pick = null; notice = ''; changed();
          return;
        }
        cycleNote(chart, cur, t); changed();
      });
      grid.append(c);
    }
    inner.append(grid);
    scroll.append(inner);
    nodes.push(scroll);

    // 小節設定
    const row = el('div', 'med-row');
    const fBeats = numInput(me.beats, '拍數（0.5 為單位）', { inputmode: 'decimal' });
    fBeats.addEventListener('change', () => {
      const r = setBeats(chart, cur, Number(fBeats.value));
      if (!r) { notice = `拍數必須大於 0、最多 ${MAX_BEATS}，且以 0.5 為單位`; render(); return; }
      pick = null; // 長條可能被移除或重新編號
      const parts = [];
      if (r.removedNotes) parts.push(`移除 ${r.removedNotes} 個音符`);
      if (r.removedSpans) parts.push(`移除 ${r.removedSpans} 個長條`);
      if (r.movedEvents) parts.push(`${r.movedEvents} 個變速事件移到下一小節`);
      if (r.droppedEvents) parts.push(`${r.droppedEvents} 個變速事件刪除`);
      notice = parts.length ? `縮短小節：${parts.join('、')}` : '';
      changed();
    });
    const fGrid = select(gridOptions(me.grid).map((g) => [g, `${g * 4} 分`]), me.grid, '格子密度');
    fGrid.addEventListener('change', () => { setGrid(chart, cur, Number(fGrid.value)); changed(); });
    const gogoLabel = el('label', 'med-check');
    const gogo = el('input', null, null, { type: 'checkbox' });
    gogo.checked = !!me.gogo;
    gogo.addEventListener('change', () => { me.gogo = gogo.checked; changed(); });
    gogoLabel.append(gogo, el('span', null, 'GOGO'));
    row.append(labelled('拍數', fBeats), labelled('格子密度', fGrid), gogoLabel);
    nodes.push(row);

    // 長條
    const sec = el('section', 'med-sec', null, { 'aria-label': '連打與氣球' });
    sec.append(el('h2', 'med-h', '連打／氣球'));
    if (!idxs.length) sec.append(el('p', 'imp-hint', '這個小節沒有長條'));
    for (const i of idxs) {
      const sp = chart.spans[i];
      const r = el('div', 'med-item');
      const type = select(Object.entries(SPAN_LABEL), sp.type, `長條 ${i + 1} 種類`);
      type.addEventListener('change', () => { setSpanType(sp, type.value); changed(); });
      r.append(el('span', 'med-idx', `${i + 1}`), type);
      if (sp.type === 'balloon') {
        const cnt = numInput(sp.count, `長條 ${i + 1} 打數`, { inputmode: 'numeric' });
        cnt.addEventListener('change', () => { setSpanCount(sp, cnt.value); if (sp.m0 !== cur) clearMeasureFlags(chart, sp.m0); changed(); });
        r.append(labelled('打數', cnt));
      }
      for (const [which, name] of [['start', '起點'], ['end', '終點']]) {
        const on = pick && pick.idx === i && pick.which === which;
        const b = button(`${name}：${posText(chart, which === 'start' ? sp.m0 : sp.m1, which === 'start' ? sp.t0 : sp.t1)}`, on ? 'on' : '', { 'aria-pressed': String(!!on), 'aria-label': `設定長條 ${i + 1} 的${name}` });
        b.addEventListener('click', () => { pick = on ? null : { idx: i, which }; notice = ''; render(); if (pick) body.scrollTop = 0; });
        r.append(b);
      }
      const del = button('刪除', '', { 'aria-label': `刪除長條 ${i + 1}` });
      del.addEventListener('click', () => { removeSpan(chart, i); pick = null; changed(); });
      r.append(del);
      sec.append(r);
    }
    const addRow = el('div', 'med-item');
    const addType = select(Object.entries(SPAN_LABEL), 'roll', '新增長條的種類');
    const add = button('新增長條', '');
    add.addEventListener('click', () => {
      const i = addSpan(chart, addType.value, cur, 0);
      if (i < 0) { notice = '這裡放不下長條'; render(); return; }
      pick = { idx: i, which: 'end' }; notice = '';
      changed(); body.scrollTop = 0;
    });
    addRow.append(addType, add);
    sec.append(addRow);
    nodes.push(sec);

    // HS／BPM 事件
    const evSec = el('section', 'med-sec', null, { 'aria-label': 'HS 與 BPM 事件' });
    evSec.append(el('h2', 'med-h', 'HS／BPM 事件'));
    const evs = eventsOfMeasure(chart, cur);
    for (const e of evs) {
      const first = isFirst(e.m, e.t);
      const r = el('div', 'med-item');
      const opts = gridTicks(me);
      if (!opts.includes(e.t)) opts.push(e.t);
      opts.sort((a, b) => a - b);
      const pos = select(opts.map((t) => [t, tickLabel(t)]), e.t, '事件位置');
      pos.disabled = first;
      pos.addEventListener('change', () => {
        if (!moveEvent(chart, cur, e.t, cur, Number(pos.value))) { notice = '那個位置已經有事件'; render(); return; }
        changed();
      });
      const bpm = numInput(e.bpm, 'BPM', { placeholder: '沿用' });
      const hs = numInput(e.hs, 'HS', { placeholder: '沿用' });
      const commit = (field, input) => () => {
        const txt = input.value.trim(), v = Number(txt);
        if (txt !== '' && !(v > 0)) { notice = `${field === 'bpm' ? 'BPM' : 'HS'} 必須大於 0`; render(); return; }
        upsertEvent(chart, cur, e.t, { [field]: txt === '' ? undefined : v });
        changed();
      };
      bpm.addEventListener('change', commit('bpm', bpm));
      hs.addEventListener('change', commit('hs', hs));
      const del = button('刪除', '', { 'aria-label': `刪除 ${tickLabel(e.t)} 的事件` });
      del.disabled = first;
      del.addEventListener('click', () => { removeEvent(chart, cur, e.t); changed(); });
      r.append(pos, labelled('BPM', bpm), labelled('HS', hs), del);
      evSec.append(r);
    }
    const addEv = button('新增事件', '');
    addEv.addEventListener('click', () => {
      const used = new Set(evs.map((e) => e.t));
      const t = gridTicks(me).find((x) => !used.has(x));
      if (t === undefined) { notice = '每一格都已經有事件'; render(); return; }
      const eff = effectiveAt(chart, cur, t);
      upsertEvent(chart, cur, t, { hs: eff.hs });
      changed();
    });
    evSec.append(addEv);
    nodes.push(evSec);

    body.replaceChildren(...nodes);
    body.scrollTop = keepY;
    scroll.scrollLeft = keepX;
  }

  function labelled(text, input) {
    const l = el('label', 'imp-field');
    l.append(el('span', 'imp-label', text), input);
    return l;
  }

  render();
  bClose.focus();
  return { close, show, get m() { return cur; } };
}
