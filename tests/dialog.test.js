import test from 'node:test';
import assert from 'node:assert/strict';

// 極簡假 DOM：只夠 openDialog 用
function fakeEl() {
  const el = { children: [], attrs: {}, listeners: {}, removed: false, className: '', textContent: '', style: {},
    setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); },
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, focus() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    remove() { this.removed = true; }, contains() { return false; } };
  return el;
}
const docListeners = new Set();
const bodyKids = [];
globalThis.document = {
  activeElement: null,
  createElement: () => fakeEl(),
  body: { append: (n) => bodyKids.push(n) },
  addEventListener: (t, f) => docListeners.add(f),
  removeEventListener: (t, f) => docListeners.delete(f),
};
const { openDialog, closeAllDialogs } = await import('../src/ui/dialog.js');

test('F1：closeAllDialogs 以 null 結案、移除背景與鍵盤監聽', async () => {
  const p1 = openDialog({ title: 'a', actions: [{ label: 'ok', value: 1 }] });
  const p2 = openDialog({ title: 'b' });
  assert.equal(bodyKids.length, 2);
  assert.equal(docListeners.size, 2);
  closeAllDialogs();
  assert.equal(await p1, null);
  assert.equal(await p2, null);
  assert.ok(bodyKids.every((n) => n.removed));
  assert.equal(docListeners.size, 0);
  assert.doesNotThrow(() => closeAllDialogs());
});
