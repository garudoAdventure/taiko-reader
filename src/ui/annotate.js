import { makeMeasureNote, makeRange, cycleHand, RANGE_COLORS } from '../model/annotations.js';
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

const COLOR_NAMES = ['紫', '橘', '綠', '藍', '粉'];

// getMarks/setMarks：閱讀器持有的 marks 陣列；host：放提示與錯誤訊息的容器
export function createAnnotator({ repo, songId, strip, undo, onChange, getMarks, setMarks, getView, host }) {
  const sel = createRangeSelect();
  let dialogOpen = false;
  let hint = null;
  let dragRange = null, dragWait = false;

  // ── 訊息（頁面內，不用 alert）
  const msgBar = el('div', 'annot-msg', null, { role: 'status', 'aria-live': 'polite' });
  msgBar.hidden = true;
  host.append(msgBar);
  let msgTimer = 0;
  function showMsg(text, { cancel, error } = {}) {
    clearTimeout(msgTimer);
    msgBar.replaceChildren(el('span', 'annot-msg-text', text));
    if (cancel) {
      const b = el('button', 'btn', '取消', { type: 'button' });
      b.addEventListener('click', cancel);
      msgBar.append(b);
    }
    msgBar.classList.toggle('error', !!error);
    msgBar.hidden = false;
    if (!cancel) msgTimer = setTimeout(hideMsg, 6000);
  }
  function hideMsg() { clearTimeout(msgTimer); msgBar.hidden = true; msgBar.replaceChildren(); }
  const reportError = (e) => showMsg(`儲存失敗：${e && e.message ? e.message : e}`, { error: true });

  // ── 單一項目寫入（失敗時還原本地，這裡負責顯示錯誤）
  const writer = createMarkWriter({ repo, getMarks, setMarks, onLocalChange: () => { strip.render(); onChange(); } });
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

  async function editRangeDialog(existing, m0, m1) {
    const body = el('div', 'annot-form');
    const colorRow = el('div', 'annot-colors', null, { role: 'radiogroup', 'aria-label': '顏色' });
    let color = existing ? existing.color : RANGE_COLORS[0];
    RANGE_COLORS.forEach((c, i) => {
      const lab = el('label', 'annot-swatch');
      const inp = el('input', null, null, { type: 'radio', name: 'annot-color', value: c, 'aria-label': COLOR_NAMES[i] });
      inp.checked = c === color;
      inp.addEventListener('change', () => { color = c; });
      const dot = el('span', 'annot-dot');
      dot.style.background = c;
      lab.append(inp, dot);
      colorRow.append(lab);
    });
    const text = el('input', 'annot-input', null, { type: 'text', 'aria-label': '說明', placeholder: '說明（可留空）' });
    text.value = existing ? existing.text : '';
    const pLab = el('label', 'annot-check');
    const pChk = el('input', null, null, { type: 'checkbox' });
    pChk.checked = !!(existing && existing.practice);
    pLab.append(pChk, el('span', null, '設為練習段'));
    body.append(colorRow, text, pLab);
    const actions = [{ label: '取消', value: null }];
    if (existing) actions.push({ label: '刪除', value: 'del' });
    actions.push({ label: '儲存', value: 'save', primary: true });
    const a = existing ? existing.m0 : m0, b = existing ? existing.m1 : m1;
    const title = a === b ? `第 ${a + 1} 小節範圍標記` : `第 ${a + 1}–${b + 1} 小節範圍標記`;
    const r = await dialog({ title, body, actions });
    if (r === 'del') { if (existing) await safe(commit(existing, null)); return; }
    if (r !== 'save') return;
    const opts = { color, text: text.value.trim(), practice: pChk.checked };
    if (!existing) await safe(commit(null, makeRange(songId, m0, m1, opts)));
    else if (existing.color !== opts.color || existing.text !== opts.text || existing.practice !== opts.practice) {
      await safe(commit(existing, { ...existing, ...opts, updatedAt: localStamp() }));
    }
  }

  // ── 手機：長按起點 → 提示 → 點終點
  function endSelect() {
    sel.cancel();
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
    if (r) setTimeout(() => editRangeDialog(null, r.m0, r.m1), 0);
  }
  function onDragCancel() { endDragWatch(); dragRange = null; }

  const api = {
    handleTap(hit) {
      if (dialogOpen) return;
      if (sel.isActive()) {
        const r = sel.tap(hit);
        if (r) {
          endSelect();
          editRangeDialog(null, r.m0, r.m1);
        }
        return;
      }
      if (!hit) return;
      if (hit.kind === 'number') editMeasureNote(hit.m);
      else if (hit.kind === 'note' && getView().handMode) api.cycleHandAt(hit.m, hit.t);
    },
    handleLongPress(hit) {
      if (dialogOpen || sel.isActive() || !hit || (hit.kind !== 'number' && hit.kind !== 'lane')) return;
      sel.begin(hit.m);
      showMsg('請點結束小節', { cancel: cancelSelect });
      document.addEventListener('keydown', onSelectKey, true);
    },
    handleDragNumbers(m0, m1) {
      if (dialogOpen || sel.isActive()) return;
      dragRange = { m0, m1 };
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
    editMeasureNote,
    editRange(id) {
      const r = find(id);
      if (r && r.kind === 'range') return editRangeDialog(r, r.m0, r.m1);
    },
    setStatus(id, status) {
      const r = find(id);
      if (!r || r.kind !== 'range' || r.status === status) return Promise.resolve();
      return safe(commit(r, { ...r, status, updatedAt: localStamp() }));
    },
    removeMark(id) { const k = find(id); return k ? safe(commit(k, null)) : Promise.resolve(); },
    showError: reportError,
    showText: (text) => showMsg(text, { error: true }),
    destroy() { cancelSelect(); clearTimeout(msgTimer); endDragWatch(); msgBar.remove(); },
  };
  return api;
}
