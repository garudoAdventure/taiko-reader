import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUndo } from '../src/model/undo.js';

test('undo/redo 依反序呼叫並可重做', async () => {
  const u = createUndo();
  const calls = [];
  u.push({ undo: () => calls.push('u1'), redo: () => calls.push('r1') });
  u.push({ undo: async () => calls.push('u2'), redo: async () => calls.push('r2') });
  assert.equal(u.canUndo(), true);
  assert.equal(u.canRedo(), false);
  await u.undo();
  await u.undo();
  assert.deepEqual(calls, ['u2', 'u1']);
  assert.equal(u.canUndo(), false);
  assert.equal(u.canRedo(), true);
  await u.redo();
  assert.deepEqual(calls, ['u2', 'u1', 'r1']);
});

test('undo 後再 push 會清空 redo', async () => {
  const u = createUndo();
  u.push({ undo() {}, redo() {} });
  await u.undo();
  u.push({ undo() {}, redo() {} });
  assert.equal(u.canRedo(), false);
});

test('超過 limit 丟棄最舊', async () => {
  const u = createUndo(2);
  const calls = [];
  for (const n of [1, 2, 3]) u.push({ undo: () => calls.push(n), redo() {} });
  await u.undo();
  await u.undo();
  assert.equal(u.canUndo(), false);
  assert.deepEqual(calls, [3, 2]);
});

test('空堆疊 undo/redo 不拋錯', async () => {
  const u = createUndo();
  await u.undo();
  await u.redo();
  assert.equal(u.canUndo(), false);
});
