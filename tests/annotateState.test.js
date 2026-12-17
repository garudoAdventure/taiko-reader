import test from 'node:test';
import assert from 'node:assert/strict';
import { createRangeSelect, createSerialUndo, patchMarks, createMarkWriter } from '../src/ui/annotateState.js';
import { noteItems } from '../src/ui/panels.js';
import { createUndo } from '../src/model/undo.js';

test('範圍選取：長按後下一次點小節完成，順序自動排好', () => {
  const s = createRangeSelect();
  assert.equal(s.tap({ kind: 'number', m: 3 }), null);
  s.begin(5);
  assert.ok(s.isActive());
  assert.equal(s.tap(null), null);
  assert.equal(s.tap({ kind: 'lane', m: 2, t: 0 }).m0, 2);
  assert.ok(!s.isActive());
  s.begin(1);
  assert.deepEqual(s.tap({ kind: 'number', m: 4 }), { m0: 1, m1: 4 });
});

test('範圍選取：cancel 後不再完成', () => {
  const s = createRangeSelect();
  s.begin(2); s.cancel();
  assert.equal(s.tap({ kind: 'number', m: 3 }), null);
});

test('復原序列化：進行中的第二次按鍵被忽略', async () => {
  const u = createUndo();
  let calls = 0, release;
  u.push({ undo: () => new Promise((r) => { calls++; release = r; }), redo: async () => {} });
  u.push({ undo: async () => { calls++; }, redo: async () => {} });
  const s = createSerialUndo(u);
  const a = s.undo();
  assert.ok(s.isBusy());
  assert.equal(await s.undo(), false);
  await a;
  assert.equal(calls, 1);
  assert.ok(!s.isBusy());
});

test('復原序列化：失敗時呼叫 onError 且不丟出，之後可再操作', async () => {
  const u = createUndo();
  u.push({ undo: async () => { throw new Error('寫入失敗'); }, redo: async () => {} });
  const errs = [];
  const s = createSerialUndo(u, { onError: (e) => errs.push(e.message) });
  assert.equal(await s.undo(), false);
  assert.deepEqual(errs, ['寫入失敗']);
  assert.ok(!s.isBusy());
});

test('patchMarks：沒變回傳原陣列，變動只換該項目', () => {
  const a = { id: 'a', text: '1' }, b = { id: 'b', text: '2' };
  const cur = [a, b];
  assert.equal(patchMarks(cur, [{ ...a }, { ...b }]), cur);
  const next = patchMarks(cur, [{ ...a }, { id: 'b', text: '3' }]);
  assert.equal(next[0], a);
  assert.equal(next[1].text, '3');
  assert.deepEqual(patchMarks(cur, [a]).map((k) => k.id), ['a']);
  assert.equal(patchMarks(cur, [a, b, { id: 'c' }]).length, 3);
});

test('noteItems：超出譜面的小節筆記與範圍被標記，並依小節排序', () => {
  const marks = [
    { id: 'n9', kind: 'mnote', m: 9, text: 'x' },
    { id: 'n1', kind: 'mnote', m: 1, text: 'x' },
    { id: 'r', kind: 'range', m0: 3, m1: 5 },
    { id: 'rOut', kind: 'range', m0: 2, m1: 12 },
    { id: 'h', kind: 'hands', m: 0, map: {} },
  ];
  const items = noteItems(marks, 8);
  assert.deepEqual(items.map((i) => i.mark.id), ['n1', 'rOut', 'r', 'n9']);
  assert.deepEqual(items.map((i) => i.out), [false, true, false, true]);
});

test('noteItems：同一小節時範圍排在小節筆記前面', () => {
  const items = noteItems([
    { id: 'n', kind: 'mnote', m: 2, text: '' },
    { id: 'r', kind: 'range', m0: 2, m1: 2 },
  ], 5);
  assert.deepEqual(items.map((i) => i.mark.id), ['r', 'n']);
});

test('寫入失敗：本地還原成寫入前的狀態並丟出錯誤', async () => {
  let marks = [{ id: 'a', text: '舊' }];
  const repo = { putMark: async () => { throw new Error('斷線'); }, delMark: async () => { throw new Error('斷線'); } };
  const w = createMarkWriter({ repo, getMarks: () => marks, setMarks: (l) => { marks = l; } });
  await assert.rejects(w.write('a', { id: 'a', text: '新' }), /斷線/);
  assert.deepEqual(marks, [{ id: 'a', text: '舊' }]);
  await assert.rejects(w.write('a', null), /斷線/);
  assert.deepEqual(marks, [{ id: 'a', text: '舊' }]);
  await assert.rejects(w.write('b', { id: 'b' }), /斷線/);
  assert.deepEqual(marks, [{ id: 'a', text: '舊' }]);
});

test('寫入成功：新增、修改、刪除都只寫單一項目', async () => {
  let marks = [];
  const calls = [];
  const repo = { putMark: async (d) => calls.push(['put', d.id]), delMark: async (id) => calls.push(['del', id]) };
  const w = createMarkWriter({ repo, getMarks: () => marks, setMarks: (l) => { marks = l; } });
  await w.write('a', { id: 'a', text: '1' });
  await w.write('a', { id: 'a', text: '2' });
  assert.deepEqual(marks, [{ id: 'a', text: '2' }]);
  await w.write('a', null);
  assert.deepEqual(marks, []);
  assert.deepEqual(calls, [['put', 'a'], ['put', 'a'], ['del', 'a']]);
});
