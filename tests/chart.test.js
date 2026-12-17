import { test } from 'node:test'; import assert from 'node:assert/strict';
import { TPB, createChart, setNote, getNote, cycleNote, snapTick, validateChart } from '../src/model/chart.js';
const two = () => { const c = createChart({ title: 'x' });
  c.measures = [{ beats: 4, grid: 4, gogo: false, notes: [] }, { beats: 4, grid: 4, gogo: false, notes: [] }];
  c.events = [{ m: 0, t: 0, bpm: 120, hs: 1 }]; return c; };
test('cycleNote 依序 空→d→k→D→K→空', () => { const c = two();
  assert.deepEqual([1,2,3,4,5].map(() => cycleNote(c, 0, 12)), ['d','k','D','K',null]); });
test('setNote 保持排序', () => { const c = two(); setNote(c,0,24,'k'); setNote(c,0,0,'d');
  assert.deepEqual(c.measures[0].notes.map(n => n.t), [0, 24]); assert.equal(getNote(c,0,24), 'k'); });
test('snapTick', () => { assert.equal(snapTick(13, 4), 12); assert.equal(snapTick(17, 6), 16); assert.equal(TPB, 48); });
test('validateChart 缺 BPM 報錯', () => { const c = two(); c.events = [{ m:0, t:0, hs:1 }];
  assert.ok(validateChart(c).length > 0); assert.deepEqual(validateChart(two()), []); });
test('validateChart 音符超出小節報錯', () => { const c = two(); c.measures[0].notes = [{ t: 4*48, type: 'd' }];
  assert.ok(validateChart(c).length > 0); });
test('validateChart 缺 notes 不拋錯而是報錯', () => { const c = two(); delete c.measures[0].notes;
  assert.doesNotThrow(() => validateChart(c)); assert.ok(validateChart(c).length > 0); });
test('validateChart 未知音符種類報錯', () => { const c = two(); c.measures[0].notes = [{ t: 0, type: 'x' }];
  assert.ok(validateChart(c).length > 0); });
test('validateChart 同小節重複 t 報錯', () => { const c = two(); c.measures[0].notes = [{ t: 0, type: 'd' }, { t: 0, type: 'k' }];
  assert.ok(validateChart(c).length > 0); });
test('validateChart beats 必須 > 0', () => { for (const b of [0, -1, NaN, undefined]) { const c = two(); c.measures[0].beats = b;
  assert.ok(validateChart(c).length > 0, String(b)); } });
test('validateChart 非陣列的 measures/events/spans 不拋錯', () => {
  for (const k of ['measures', 'events', 'spans']) { const c = two(); c[k] = 'oops';
    assert.doesNotThrow(() => validateChart(c)); assert.ok(validateChart(c).length > 0, k); }
  assert.ok(validateChart(null).length > 0); });
