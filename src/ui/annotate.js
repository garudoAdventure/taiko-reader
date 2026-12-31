import { cycleDot, makeMeasureNote, makeRange, makeDivider, makeCount, countNotesIn, COUNT_MAX, noteTicks, countPos, stepNote, countLabel, nextPracticeName, cycleHand, PRIORITIES, PRIORITY_LABEL, PRIORITY_COLOR, priorityOf, RANGE_STEP, rangeSpan, rangeFromTicks, rangeLabel } from '../model/annotations.js';
import { localStamp } from '../model/chart.js';
import { createRangeSelect, createMarkWriter } from './annotateState.js';
import { openDialog } from './dialog.js';

function el(tag, cls, text, attrs) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}


// getMarks/setMarks：閱讀器持有的 marks 陣列；host：放提示與錯誤訊息的容器
export function createAnnotator({ repo, songId, strip, undo, onChange, getMarks, setMarks, getView, getChart, getTimeline, host, requestUndo }) {
  const sel = createRangeSelect();
  let dialogOpen = false;
  let hint = null;
  let dragRange = null, dragWait = false;

  // ── 訊息（頁面內，不用 alert）
  const msgBar = el('div', 'annot-msg', null, { role: 'status', 'aria-live': 'polite' });
  msgBar.hidden = true;
  host.append(msgBar);
  let msgTimer = 0, undoShown = false; // undoShown：正在顯示「已刪除・復原」
  function showMsg(text, { cancel, error, undoable } = {}) {
    clearTimeout(msgTimer);
    msgBar.replaceChildren(el('span', 'annot-msg-text', text));
    if (cancel) {
      const b = el('button', 'btn', '取消', { type: 'button' });
      b.addEventListener('click', cancel);
      msgBar.append(b);
    }
    if (undoable) {
      const b = el('button', 'btn', '復原', { type: 'button' });
      b.addEventListener('click', () => { hideMsg(); requestUndo(); });
      msgBar.append(b);
    }
    undoShown = !!undoable;
    msgBar.classList.toggle('error', !!error);
    msgBar.hidden = false;
    if (!cancel) msgTimer = setTimeout(hideMsg, 6000);
  }
  function hideMsg() { clearTimeout(msgTimer); undoShown = false; msgBar.hidden = true; msgBar.replaceChildren(); }
  const reportError = (e) => showMsg(`儲存失敗：${e && e.message ? e.message : e}`, { error: true });

  // ── 單一項目寫入（失敗時還原本地，這裡負責顯示錯誤）
  const writer = createMarkWriter({ repo, getMarks, setMarks, onLocalChange: () => { if (undoShown) hideMsg(); strip.render(); onChange(); } });
  const find = writer.find;
  async function write(id, doc) {
    try { await writer.write(id, doc); } catch (e) { reportError(e); throw e; }
  }
  // 一次操作＝一筆復原紀錄（before／after 為整份文件或 null）
  async function commit(before, after) {
    const id = (after || before).id;
    await write(id, after);
    undo.push({ undo: () => write(id, before), redo: () => write(id, after) });
    onChange();
  }
  const safe = (p) => p.catch(() => {}); // write 已顯示錯誤

  // ── 對話框
  async function dialog(opts) {
    if (dialogOpen) return null;
    dialogOpen = true;
    try { return await openDialog(opts); } finally { dialogOpen = false; }
  }

  async function editMeasureNote(m) {
    const existing = getMarks().find((k) => k.kind === 'mnote' && k.m === m) || null;
    const ta = el('textarea', 'annot-text', null, { rows: '5', 'aria-label': `第 ${m + 1} 小節筆記` });
    ta.value = existing ? existing.text : '';
    const actions = [{ label: '取消', value: null }];
    if (existing) actions.push({ label: '刪除', value: 'del' });
    actions.push({ label: '儲存', value: 'save', primary: true });
    const r = await dialog({ title: `第 ${m + 1} 小節筆記`, body: ta, actions });
    if (r === 'del' || (r === 'save' && !ta.value.trim())) {
      if (existing) await safe(commit(existing, null));
    } else if (r === 'save') {
      const text = ta.value.trim();
      if (!existing) await safe(commit(null, makeMeasureNote(songId, m, text)));
      else if (existing.text !== text) await safe(commit(existing, { ...existing, text, updatedAt: localStamp() }));
    }
  }

  const preview = (r) => { if (strip.setPreview) strip.setPreview(r); };
  const sameSpan = (tl, a, b) => { const x = rangeSpan(tl, a), y = rangeSpan(tl, b); return !!x && !!y && x.s === y.s && x.e === y.e; };

  // 起點／終點各一組「◀ ▶」，一次移動一格（64 分音符）（手機調整範圍長度用）
  function spanNudger(tl, init, onMove) {
    const sp = rangeSpan(tl, init) || { s: 0, e: RANGE_STEP };
    let s = sp.s, e = sp.e;
    const row = el('div', 'annot-span');
    const label = el('div', 'annot-span-label', rangeLabel(init, getChart()), { 'aria-live': 'polite' });
    const cur = () => rangeFromTicks(tl, s, e);
    const move = (which, d) => {
      if (which === 's') s = Math.min(Math.max(0, s + d), e - RANGE_STEP);
      else e = Math.max(Math.min(tl.totalTicks, e + d), s + RANGE_STEP);
      const r = cur();
      label.textContent = rangeLabel(r, getChart());
      onMove(r);
    };
    const grp = (name, which) => {
      const g = el('div', 'annot-nudge', null, { role: 'group', 'aria-label': name });
      const back = el('button', 'btn', '◀', { type: 'button', 'aria-label': `${name}往前一格` });
      const fwd = el('button', 'btn', '▶', { type: 'button', 'aria-label': `${name}往後一格` });
      back.addEventListener('click', () => move(which, -RANGE_STEP));
      fwd.addEventListener('click', () => move(which, RANGE_STEP));
      g.append(el('span', null, name), back, fwd);
      return g;
    };
    row.append(grp('起點', 's'), grp('終點', 'e'));
    return { label, row };
  }

  // 範圍標記一律是練習段（舊資料沒勾練習段的也當成練習段）
  async function editRangeDialog(existing, init) {
    const tl = getTimeline();
    const body = el('div', 'annot-form');
    let span = existing || init, moved = false;
    const nudger = spanNudger(tl, span, (r) => { span = r; moved = true; preview(r); });
    // 難易度（顏色跟著難易度）
    const prioRow = el('div', 'annot-colors', null, { role: 'radiogroup', 'aria-label': '難易度' });
    let priority = existing ? priorityOf(existing) : 'mid';
    prioRow.append(el('span', 'annot-prio-k', '難易度'));
    for (const p of PRIORITIES) {
      const lab = el('label', 'annot-swatch annot-prio');
      const inp = el('input', null, null, { type: 'radio', name: 'annot-prio', value: p });
      inp.checked = p === priority;
      inp.addEventListener('change', () => { priority = p; });
      const dot = el('span', 'annot-dot');
      dot.style.background = PRIORITY_COLOR[p];
      lab.append(inp, dot, el('span', null, PRIORITY_LABEL[p]));
      prioRow.append(lab);
    }
    const text = el('input', 'annot-input', null, { type: 'text', 'aria-label': '名稱', placeholder: '名稱（可留空）', maxlength: '40' });
    text.value = existing ? existing.text : nextPracticeName(getMarks().filter((k) => k.kind === 'range'));
    body.append(nudger.label, nudger.row, prioRow, text);
    const actions = [{ label: '取消', value: null }];
    if (existing) actions.push({ label: '刪除', value: 'del' });
    actions.push({ label: '儲存', value: 'save', primary: true });
    const title = existing ? '編輯練習段' : '新增練習段';
    preview(span);
    let r;
    try { r = await dialog({ title, body, actions }); } finally { preview(null); }
    if (r === 'del') {
      // 之後有別的修改時，「復原」提示會先收掉（見 onLocalChange），不會復原到別的動作
      if (existing) await safe(commit(existing, null).then(() => showMsg(`已刪除「${existing.text || rangeLabel(existing, getChart())}」`, { undoable: true })));
      return;
    }
    if (r !== 'save') return;
    const opts = { priority, text: text.value.trim(), practice: true };
    // 有微調過才寫入拍子位置；舊的整小節範圍沒動就維持原樣
    const pos = moved || !existing ? rangeFromTicks(tl, rangeSpan(tl, span).s, rangeSpan(tl, span).e) : null;
    if (!existing) await safe(commit(null, makeRange(songId, pos.m0, pos.m1, { ...opts, t0: pos.t0, t1: pos.t1 })));
    else {
      const spanChanged = !!pos && !sameSpan(tl, existing, pos);
      if (spanChanged || priorityOf(existing) !== opts.priority || existing.text !== opts.text) {
        // 舊版的 color 欄位存檔時順便拿掉
        const { color: _oldColor, ...rest } = existing;
        await safe(commit(existing, { ...rest, ...opts, ...(spanChanged ? pos : {}), updatedAt: localStamp() }));
      }
    }
  }

  // 數字標記：範圍微調＋數字（新增時預設帶入範圍內的音符數）
  // again：數字不合法時重開，保留剛才的範圍與輸入 { span, moved, value }
  // 起點／終點的 ◀ ▶ 一次跳一顆音符；span 為絕對 tick { s, e }，e 是最後一顆音符的位置
  async function countDialog(existing, init, again = null) {
    const tl = getTimeline(), chart = getChart(), ticks = noteTicks(chart, tl);
    const sp0 = rangeSpan(tl, existing || init) || { s: 0, e: 1 };
    let span = (again && again.span) || sp0, moved = !!(again && again.moved);
    const body = el('div', 'annot-form');
    const label = el('div', 'annot-span-label', '', { 'aria-live': 'polite' });
    const show = () => { label.textContent = countLabel(chart, tl, span); preview({ ...countPos(tl, span), label: label.textContent }); };
    const move = (which, dir) => {
      let { s, e } = span;
      if (which === 's') { const t = stepNote(ticks, s, dir); if (t < e) s = t; }
      else { const t = stepNote(ticks, e - s <= 1 ? s : e, dir); if (t > s) e = t; else if (t === s) e = s + 1; }
      if (s === span.s && e === span.e) return;
      span = { s, e }; moved = true; show();
      // 還沒自己改過數字：跟著新範圍更新預設的音符數
      if (auto) num.value = String(countNotesIn(chart, tl, span));
    };
    const row = el('div', 'annot-span');
    for (const [name, which] of [['起點', 's'], ['終點', 'e']]) {
      const g = el('div', 'annot-nudge', null, { role: 'group', 'aria-label': name });
      const back = el('button', 'btn', '◀', { type: 'button', 'aria-label': `${name}往前一顆音符` });
      const fwd = el('button', 'btn', '▶', { type: 'button', 'aria-label': `${name}往後一顆音符` });
      back.addEventListener('click', () => move(which, -1));
      fwd.addEventListener('click', () => move(which, 1));
      g.append(el('span', null, name), back, fwd);
      row.append(g);
    }
    const num = el('input', 'annot-input', null, { type: 'number', inputmode: 'numeric', min: '1', max: String(COUNT_MAX), step: '1', 'aria-label': '音符數', placeholder: '音符數' });
    if (again) num.value = again.value;
    else if (existing) num.value = String(existing.n);
    else { const c = countNotesIn(chart, tl, span); if (c > 0) num.value = String(c); }
    let auto = !existing && !again;
    num.addEventListener('input', () => { auto = false; });
    body.append(label, row, num);
    const actions = [{ label: '取消', value: null }];
    if (existing) actions.push({ label: '刪除', value: 'del' });
    actions.push({ label: '儲存', value: 'save', primary: true });
    show();
    let r;
    try { r = await dialog({ title: existing ? '編輯數字標記' : '新增數字標記', body, actions }); } finally { preview(null); }
    if (r === 'del') { if (existing) await safe(commit(existing, null)); return; }
    if (r !== 'save') return;
    const n = Number(num.value);
    if (num.value.trim() === '' || !Number.isInteger(n) || n < 1 || n > COUNT_MAX) {
      showMsg(`請輸入 1–${COUNT_MAX} 的整數`, { error: true });
      return countDialog(existing, init, { span, moved, value: num.value });
    }
    const pos = moved || !existing ? countPos(tl, span) : null;
    if (!existing) await safe(commit(null, makeCount(songId, pos, n)));
    else {
      const spanChanged = !!pos && !sameSpan(tl, existing, pos);
      if (spanChanged || existing.n !== n) await safe(commit(existing, { ...existing, ...(spanChanged ? pos : {}), n, updatedAt: localStamp() }));
    }
  }

  // ── 手機：長按起點 → 提示 → 點終點
  function endSelect() {
    sel.cancel();
    if (strip.setPreview) strip.setPreview(null);
    hideMsg();
    document.removeEventListener('keydown', onSelectKey, true);
  }
  function cancelSelect() { if (sel.isActive()) endSelect(); }
  function onSelectKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelSelect(); } }

  // ── 電腦：拖曳號碼列，放開才開對話框
  function endDragWatch() {
    window.removeEventListener('pointerup', onDragUp, true);
    window.removeEventListener('pointercancel', onDragCancel, true);
    window.removeEventListener('blur', onDragCancel);
    dragWait = false;
  }
  function onDragUp() {
    endDragWatch();
    const r = dragRange;
    dragRange = null;
    if (r) setTimeout(() => (r.count ? countDialog(null, r.range) : editRangeDialog(null, r.range)), 0);
  }
  function onDragCancel() { endDragWatch(); dragRange = null; preview(null); }

  const api = {
    handleTap(hit) {
      if (dialogOpen) return;
      if (sel.isActive()) {
        const r = sel.tap(hit);
        if (r) {
          endSelect();
          editRangeDialog(null, r);
        }
        return;
      }
      if (!hit) return;
      // 紅藍點工具：只處理點到音符
      if (getView().tool === 'dots') { if (hit.kind === 'note') api.cycleDotAt(hit.m, hit.t); return; }
      if (hit.kind === 'number') editMeasureNote(hit.m);
      else if (hit.kind === 'note') api.cycleHandAt(hit.m, hit.t); // 手順列永遠顯示，點音符即可標 L／R
    },
    handleLongPress(hit) {
      if (dialogOpen || sel.isActive() || !hit || (hit.kind !== 'number' && hit.kind !== 'lane')) return;
      sel.begin(hit.m);
      if (strip.setPreview) strip.setPreview({ m0: hit.m, m1: hit.m });
      showMsg('請點結束小節', { cancel: cancelSelect });
      document.addEventListener('keydown', onSelectKey, true);
    },
    handleDragNumbers(range) {
      if (dialogOpen || sel.isActive()) return;
      dragRange = { range };
      preview(range);
      if (!dragWait) {
        dragWait = true;
        window.addEventListener('pointerup', onDragUp, true);
        window.addEventListener('pointercancel', onDragCancel, true);
        window.addEventListener('blur', onDragCancel);
      }
    },
    cycleHandAt(m, t) {
      const id = `${songId}-h${m}`;
      const before = find(id);
      const doc = cycleHand(before, songId, m, t);
      const after = Object.keys(doc.map).length ? doc : null;
      return safe(commit(before, after));
    },
    cycleDotAt(m, t) {
      const id = `${songId}-o${m}`;
      const before = find(id);
      const doc = cycleDot(before, songId, m, t);
      return safe(commit(before, Object.keys(doc.map).length ? doc : null));
    },
    editRange(id) {
      const r = find(id);
      if (r && r.kind === 'range') return editRangeDialog(r);
    },
    // 練習段模式：在軌道上拖曳（手機也可），放開後開對話框，帶預設名稱
    handleDragPractice(range) {
      if (dialogOpen || sel.isActive()) return;
      api.handleDragNumbers(range);
    },
    // 數字模式：在軌道上拖過一段，放開後開對話框；點括號＝編輯
    handleDragCount(range) {
      if (dialogOpen || sel.isActive()) return;
      api.handleDragNumbers(range);
      if (!dragRange) return;
      dragRange.count = true;
      const tl = getTimeline(), sp = rangeSpan(tl, range);
      if (sp) preview({ ...range, label: countLabel(getChart(), tl, sp) });
    },
    cancelCountDrag() { onDragCancel(); },
    editCount(id) {
      const k = find(id);
      if (!dialogOpen && k && k.kind === 'count') return countDialog(k);
    },
    // 分隔線模式：點到線＝刪除；點空白＝在該位置新增
    toggleDivider({ near, pos }) {
      if (dialogOpen) return Promise.resolve();
      if (near) { const k = find(near.id); return k ? safe(commit(k, null)) : Promise.resolve(); }
      if (!pos || getMarks().some((k) => k.kind === 'divider' && k.m === pos.m && k.t === pos.t)) return Promise.resolve();
      return safe(commit(null, makeDivider(songId, pos.m, pos.t)));
    },
    moveDivider(id, pos) { if (strip.setGhost) strip.setGhost(pos); },
    moveDividerEnd(id, pos) {
      if (strip.setGhost) strip.setGhost(null);
      const k = find(id);
      if (!k || !pos || (k.m === pos.m && k.t === pos.t)) return Promise.resolve();
      return safe(commit(k, { ...k, m: pos.m, t: pos.t, updatedAt: localStamp() }));
    },
    // 電腦：拖範圍兩端把手伸縮，拖曳中只預覽，放開才寫入（一筆復原）
    handleResize(id, range) { if (!dialogOpen && find(id)) preview(range); },
    handleResizeEnd(id, range) {
      preview(null);
      const k = find(id);
      if (dialogOpen || !range || !k || k.kind !== 'range' || sameSpan(getTimeline(), k, range)) return Promise.resolve();
      return safe(commit(k, { ...k, ...range, updatedAt: localStamp() }));
    },
    setStatus(id, status) {
      const r = find(id);
      if (!r || r.kind !== 'range' || r.status === status) return Promise.resolve();
      return safe(commit(r, { ...r, status, updatedAt: localStamp() }));
    },
    setPriority(id, priority) {
      const r = find(id);
      if (!r || r.kind !== 'range' || !PRIORITIES.includes(priority) || priorityOf(r) === priority) return Promise.resolve();
      const { color: _oldColor, ...rest } = r;
      return safe(commit(r, { ...rest, priority, updatedAt: localStamp() }));
    },
    rename(id, text) {
      const r = find(id);
      const t = String(text || '').trim().slice(0, 40);
      if (!r || r.kind !== 'range' || (r.text || '') === t) return Promise.resolve();
      return safe(commit(r, { ...r, text: t, updatedAt: localStamp() }));
    },
    showError: reportError,
    destroy() { cancelSelect(); clearTimeout(msgTimer); endDragWatch(); msgBar.remove(); },
  };
  return api;
}
