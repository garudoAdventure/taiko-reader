import { test } from 'node:test'; import assert from 'node:assert/strict';
import { createChart } from '../src/model/chart.js';
import { buildExport, parseImport, asCopy } from '../src/store/transfer.js';

const fixture = () => { const c = createChart({ title: '曲' });
  c.measures = [{ beats: 4, grid: 4, gogo: false, notes: [{ t: 0, type: 'd' }] }];
  c.events = [{ m: 0, t: 0, bpm: 120 }];
  const marks = [
    { id: 'n1', songId: c.id, kind: 'mnote', m: 0, text: 'hi', updatedAt: 'x' },
    { id: 'r1', songId: c.id, kind: 'range', m0: 0, m1: 0, color: '#9b7bff', text: '', practice: true, status: 'todo', updatedAt: 'x' },
    { id: `${c.id}-h0`, songId: c.id, kind: 'hands', m: 0, map: { 0: 'L' } },
  ];
  const logs = [{ id: 'l1', songId: c.id, rangeId: 'r1', at: 'x', ok: true, memo: '' }];
  return { c, marks, logs };
};
const text = (o) => JSON.stringify(o);

test('parseImport 壞 JSON / format 不符 / 較新版本 / chart 無效', () => {
  const { c, marks, logs } = fixture(); const ex = buildExport(c, marks, logs);
  assert.equal(parseImport('{').ok, false);
  assert.equal(parseImport(text({ ...ex, format: 'zzz' })).ok, false);
  const v2 = parseImport(text({ ...ex, version: 2 })); assert.equal(v2.ok, false); assert.match(v2.error, /較新版本/);
  const bad = structuredClone(ex); bad.chart.events = [];
  assert.equal(parseImport(text(bad)).ok, false);
  const nonotes = structuredClone(ex); delete nonotes.chart.measures[0].notes;
  assert.equal(parseImport(text(nonotes)).ok, false);
});
test('parseImport 驗證 marks 與 logs 形狀', () => {
  const { c, marks, logs } = fixture();
  const tryMut = (f) => { const ex = structuredClone(buildExport(c, marks, logs)); f(ex); return parseImport(text(ex)); };
  assert.equal(tryMut((e) => { e.marks[0].id = 5; }).ok, false);
  assert.equal(tryMut((e) => { e.marks[0].songId = 'other'; }).ok, false);
  assert.equal(tryMut((e) => { e.marks[0].kind = 'zzz'; }).ok, false);
  assert.equal(tryMut((e) => { delete e.marks[2].map; }).ok, false);
  assert.equal(tryMut((e) => { delete e.logs[0].rangeId; }).ok, false);
  assert.equal(tryMut((e) => { e.logs[0].ok = 'yes'; }).ok, false);
  assert.equal(tryMut((e) => { e.marks = null; }).ok, false);
  assert.equal(tryMut(() => {}).ok, true);
});
test('buildExport → JSON → parseImport 往返相等', () => {
  const { c, marks, logs } = fixture(); const ex = buildExport(c, marks, logs);
  const r = parseImport(JSON.stringify(ex)); assert.equal(r.ok, true);
  assert.deepEqual(r.data, ex);
});
test('asCopy 換新 id 並重新指向', () => {
  const { c, marks, logs } = fixture(); const ex = buildExport(c, marks, logs);
  const before = structuredClone(ex); const cp = asCopy(ex);
  assert.deepEqual(ex, before);
  assert.notEqual(cp.chart.id, c.id); assert.equal(cp.chart.title, '曲（副本）');
  for (const [o, n] of marks.map((o, i) => [o, cp.marks[i]])) { assert.notEqual(n.id, o.id); assert.equal(n.songId, cp.chart.id); }
  assert.equal(cp.marks[2].id, `${cp.chart.id}-h0`);
  assert.notEqual(cp.logs[0].id, 'l1'); assert.equal(cp.logs[0].rangeId, cp.marks[1].id);
  assert.equal(cp.logs[0].songId, cp.chart.id);
  assert.equal(parseImport(JSON.stringify(cp)).ok, true);
});
