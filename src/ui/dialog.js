// 自製對話框：焦點鎖在框內，Esc／點背景回傳 null（改過內容後點背景不關，只提醒）
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const open = new Set();

// 換畫面時呼叫：關掉所有開著的對話框（以 null 結案），免得孤兒背景擋住下一個畫面的按鍵
export function closeAllDialogs() { for (const close of [...open]) close(null); }

export function openDialog({ title, body, actions = [] }) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'dlg-backdrop';
    const box = document.createElement('div');
    box.className = 'dlg';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const h = document.createElement('h2');
    h.className = 'dlg-title';
    h.id = `dlg-${Math.random().toString(36).slice(2)}`;
    h.textContent = title || '';
    box.setAttribute('aria-labelledby', h.id);
    const content = document.createElement('div');
    content.className = 'dlg-body';
    if (body) content.append(body);
    const bar = document.createElement('div');
    bar.className = 'dlg-actions';
    let done = false, dirty = false;
    const warn = document.createElement('p');
    warn.className = 'dlg-warn'; warn.hidden = true; warn.setAttribute('role', 'status');
    warn.textContent = '內容還沒儲存。要放棄請按「取消」。';
    const close = (value) => {
      if (done) return;
      done = true;
      open.delete(close);
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      if (prev && prev.focus) prev.focus();
      resolve(value);
    };
    open.add(close);
    for (const a of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = a.primary ? 'btn primary' : a.danger ? 'btn danger' : 'btn';
      b.textContent = a.label;
      b.addEventListener('click', () => close(a.value));
      bar.append(b);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); return; }
      if (e.key !== 'Tab') return;
      const items = [...box.querySelectorAll(FOCUSABLE)];
      if (!items.length) { e.preventDefault(); box.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    backdrop.addEventListener('pointerdown', (e) => {
      if (e.target !== backdrop) return;
      if (!dirty) { close(null); return; }
      e.preventDefault(); warn.hidden = false;
    });
    content.addEventListener('input', () => { dirty = true; });
    content.addEventListener('click', (e) => { if (e.target.closest('button')) dirty = true; });
    box.tabIndex = -1;
    box.append(h, content, warn, bar);
    backdrop.append(box);
    document.body.append(backdrop);
    document.addEventListener('keydown', onKey, true);
    (box.querySelector('.btn.primary') || box.querySelector(FOCUSABLE) || box).focus();
  });
}
