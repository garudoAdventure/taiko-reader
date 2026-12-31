import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  gridTicks, cellTicks, tickLabel, normalizePos, spansOfMeasure, addSpan, setSpanPos, removeSpan,
  setSpanType, setSpanCount, eventsOfMeasure, upsertEvent, removeEvent, moveEvent,
  setBeats, setGrid, clearMeasureFlags, handWrites,
} from '../src/ui/measureEditor.js';
import { setNote } from '../src/model/chart.js';

const mk = (beatsList = [4, 4, 4], grid = 4) => ({
  measures: beatsList.map((beats) => ({ beats, grid, gogo: false, notes: [] })),
  events: [{ m: 0, t: 0, bpm: 120, hs: 1 }], spans: [], flags: {},
});

test('gridTicks：依 拍數×格數 產生格子，0.5 拍小節也正確', () => {
  assert.deepEqual(gridTicks({ beats: 1, grid: 4 }), [0, 12, 24, 36]);
  assert.deepEqual(gridTicks({ beats: 0.5, grid: 4 }), [0, 12]);
  assert.deepEqual(gridTicks({ beats: 0.5, grid: 6 }), [0, 8, 16]);
  assert.equal(gridTicks({ beats: 4, grid: 12 }).length, 48);
  assert.equal(gridTicks({ beats: 3.5, grid: 8 }).length, 28);
  assert.equal(gridTicks({ beats: 3.5, grid: 8 }).at(-1), 3.5 * 48 - 6);
});

test('cellTicks：加入不在格線上的音符位置，排序不重複', () => {
  const m = { beats: 1, grid: 4, notes: [{ t: 5, type: 'd' }, { t: 12, type: 'k' }] };
  assert.deepEqual(cellTicks(m), [0, 5, 12, 24, 36]);
});

test('tickLabel', () => {
  assert.equal(tickLabel(0), '第 1 拍');
  assert.equal(tickLabel(48), '第 2 拍');
  assert.equal(tickLabel(60), '第 2 拍＋12/48');
});

test('normalizePos：越過小節尾端進到下一小節；最後一小節停在尾端', () => {
  const c = mk([4, 2, 4]);
  assert.deepEqual(normalizePos(c, 0, 192), { m: 1, t: 0 });
  assert.deepEqual(normalizePos(c, 0, 200), { m: 1, t: 8 });
  assert.deepEqual(normalizePos(c, 0, 192 + 96), { m: 2, t: 0 });
  assert.deepEqual(normalizePos(c, 2, 192), { m: 2, t: 192 });
  assert.deepEqual(normalizePos(c, 0, -5), { m: 0, t: 0 });
  assert.equal(normalizePos(c, 5, 0), null);
  assert.equal(normalizePos(c, 0, 1000), null);
});

test('addSpan／setSpanPos：新增長條、起訖可延伸到相鄰小節、不可反向', () => {
  const c = mk();
  const i = addSpan(c, 'balloon', 0, 96);
  assert.equal(i, 0);
  assert.deepEqual(c.spans[0], { type: 'balloon', m0: 0, t0: 96, m1: 0, t1: 144, count: 5 });
  assert.equal(setSpanPos(c, 0, 'end', 2, 24), true);
  assert.deepEqual([c.spans[0].m1, c.spans[0].t1], [2, 24]);
  assert.equal(setSpanPos(c, 0, 'end', 0, 96), false, '終點不可早於或等於起點');
  assert.deepEqual([c.spans[0].m1, c.spans[0].t1], [2, 24]);
  assert.equal(setSpanPos(c, 0, 'start', 1, 0), true);
  assert.deepEqual([c.spans[0].m0, c.spans[0].t0], [1, 0]);
  assert.equal(setSpanPos(c, 0, 'start', 2, 24), false);
  assert.equal(setSpanPos(c, 0, 'end', 9, 0), false);
  assert.deepEqual(spansOfMeasure(c, 1), [0]);
  assert.deepEqual(spansOfMeasure(c, 0), []);
  removeSpan(c, 0);
  assert.equal(c.spans.length, 0);
});

test('setSpanPos：終點寫成小節尾端會正規化成下一小節開頭', () => {
  const c = mk();
  addSpan(c, 'roll', 0, 0);
  setSpanPos(c, 0, 'end', 0, 192);
  assert.deepEqual([c.spans[0].m1, c.spans[0].t1], [1, 0]);
});

test('addSpan：最後沒有空間時回傳 -1', () => {
  const c = mk([1]);
  assert.equal(addSpan(c, 'roll', 0, 48), -1);
  assert.equal(addSpan(c, 'roll', 0, 0), 0);
  assert.deepEqual([c.spans[0].m1, c.spans[0].t1], [0, 48]);
});

test('setSpanType／setSpanCount：只有氣球有打數', () => {
  const c = mk();
  addSpan(c, 'roll', 0, 0);
  setSpanType(c.spans[0], 'balloon');
  assert.equal(c.spans[0].count, 5);
  setSpanCount(c.spans[0], '12');
  assert.equal(c.spans[0].count, 12);
  setSpanCount(c.spans[0], 'abc');
  assert.equal(c.spans[0].count, 12);
  setSpanCount(c.spans[0], '0');
  assert.equal(c.spans[0].count, 1);
  setSpanType(c.spans[0], 'bigroll');
  assert.equal('count' in c.spans[0], false);
});

test('upsertEvent／removeEvent／moveEvent：依位置排序，不可刪第一個事件', () => {
  const c = mk();
  upsertEvent(c, 1, 96, { hs: 2 });
  upsertEvent(c, 0, 48, { bpm: 150 });
  assert.deepEqual(c.events.map((e) => [e.m, e.t]), [[0, 0], [0, 48], [1, 96]]);
  upsertEvent(c, 1, 96, { hs: 3 });
  assert.equal(c.events.length, 3);
  assert.equal(c.events[2].hs, 3);
  assert.deepEqual(eventsOfMeasure(c, 1).map((e) => e.t), [96]);
  assert.equal(removeEvent(c, 0, 0), false);
  assert.equal(removeEvent(c, 1, 96), true);
  assert.equal(removeEvent(c, 1, 96), false);
  assert.equal(c.events.length, 2);
  // 移動
  assert.equal(moveEvent(c, 0, 48, 0, 96), true);
  assert.deepEqual(c.events.map((e) => [e.m, e.t]), [[0, 0], [0, 96]]);
  upsertEvent(c, 0, 144, { hs: 1 });
  assert.equal(moveEvent(c, 0, 144, 0, 96), false, '目標位置已有事件');
  assert.equal(moveEvent(c, 0, 0, 0, 12), false, '第一個事件不能移動');
});

test('upsertEvent：把 bpm／hs 清成空值會移除欄位；兩者都沒有就移除事件', () => {
  const c = mk();
  upsertEvent(c, 0, 24, { bpm: 200, hs: 1.5 });
  upsertEvent(c, 0, 24, { bpm: undefined });
  assert.deepEqual(c.events[1], { m: 0, t: 24, hs: 1.5 });
  upsertEvent(c, 0, 24, { hs: undefined });
  assert.equal(c.events.length, 1);
  upsertEvent(c, 0, 0, { bpm: undefined });
  assert.equal(c.events.length, 1, '第一個事件保留');
  assert.equal('bpm' in c.events[0], false);
});

test('setBeats：縮短小節會移除超出的音符，事件併回開頭，長條終點夾到小節尾端', () => {
  const c = mk([4, 4]);
  setNote(c, 0, 0, 'd'); setNote(c, 0, 144, 'k');
  upsertEvent(c, 0, 168, { hs: 2 });
  addSpan(c, 'roll', 0, 24);
  setSpanPos(c, 0, 'end', 0, 180);
  const r = setBeats(c, 0, 2);
  assert.equal(c.measures[0].beats, 2);
  assert.deepEqual(c.measures[0].notes.map((n) => n.t), [0]);
  assert.equal(r.removedNotes, 1);
  assert.deepEqual(eventsOfMeasure(c, 0).map((e) => e.t), [0]);
  assert.deepEqual([c.events[0].bpm, c.events[0].hs], [120, 1], '第一個事件不被覆蓋');
  assert.deepEqual(c.events.find((e) => e.m === 1), { m: 1, t: 0, hs: 2 });
  assert.equal(r.movedEvents, 1);
  assert.deepEqual([c.spans[0].m1, c.spans[0].t1], [1, 0]);
  assert.equal(setBeats(c, 0, 0), null, '拍數必須大於 0');
  assert.equal(setBeats(c, 0, 0.3), null, '拍數以 0.5 為單位');
  assert.equal(c.measures[0].beats, 2);
  assert.ok(setBeats(c, 0, 0.5));
  assert.equal(c.measures[0].beats, 0.5);
});

test('setGrid：接受 4／6／8／12／16／24，音符位置不變', () => {
  const c = mk();
  setNote(c, 0, 5, 'd');
  assert.equal(setGrid(c, 0, 12), true);
  assert.equal(c.measures[0].grid, 12);
  assert.equal(setGrid(c, 0, 24), true);
  assert.equal(c.measures[0].grid, 24);
  assert.equal(setGrid(c, 0, 5), false);
  assert.deepEqual(c.measures[0].notes, [{ t: 5, type: 'd' }]);
});

test('clearMeasureFlags：清除該小節旗標，但缺 BPM 的旗標要保留', () => {
  const c = mk();
  c.flags = { 0: ['overlap', 'nobpm'], 1: ['offgrid'] };
  delete c.events[0].bpm;
  clearMeasureFlags(c, 0);
  assert.deepEqual(c.flags, { 0: ['nobpm'], 1: ['offgrid'] });
  c.events[0].bpm = 100;
  clearMeasureFlags(c, 0);
  clearMeasureFlags(c, 1);
  assert.deepEqual(c.flags, {});
});

test('handWrites：音符被移除後修剪手順，空的手順文件刪除，沒變的不動', () => {
  const c = mk();
  setNote(c, 0, 0, 'd'); setNote(c, 1, 12, 'k');
  const docs = [
    { id: 's-h0', songId: 's', kind: 'hands', m: 0, map: { 0: 'L', 12: 'R' } },
    { id: 's-h1', songId: 's', kind: 'hands', m: 1, map: { 12: 'L' } },
    { id: 's-h2', songId: 's', kind: 'hands', m: 2, map: { 0: 'L' } },
  ];
  const w = handWrites(docs, c);
  assert.deepEqual(w.put, [{ id: 's-h0', songId: 's', kind: 'hands', m: 0, map: { 0: 'L' } }]);
  assert.deepEqual(w.del, ['s-h2']);
});

import { effectiveAt } from '../src/ui/measureEditor.js';
test('effectiveAt：該位置當時生效的 BPM／HS', () => {
  const c = mk();
  upsertEvent(c, 1, 96, { hs: 2 });
  assert.deepEqual(effectiveAt(c, 0, 100), { bpm: 120, hs: 1 });
  assert.deepEqual(effectiveAt(c, 1, 96), { bpm: 120, hs: 2 });
  assert.deepEqual(effectiveAt(c, 2, 0), { bpm: 120, hs: 2 });
});

test('setBeats：多個超出的事件只移動第一個，其餘刪除；下一小節開頭已有事件則刪除，不覆蓋', () => {
  const c = mk([4, 4, 4]);
  upsertEvent(c, 0, 120, { bpm: 200 });
  upsertEvent(c, 0, 168, { hs: 3 });
  const r = setBeats(c, 0, 2);
  assert.deepEqual([r.movedEvents, r.droppedEvents], [1, 1]);
  assert.deepEqual(c.events, [{ m: 0, t: 0, bpm: 120, hs: 1 }, { m: 1, t: 0, bpm: 200 }]);
  const d = mk([4, 4]);
  upsertEvent(d, 1, 0, { hs: 0.5 });
  upsertEvent(d, 0, 150, { hs: 2 });
  const r2 = setBeats(d, 0, 2);
  assert.deepEqual([r2.movedEvents, r2.droppedEvents], [0, 1]);
  assert.deepEqual(d.events, [{ m: 0, t: 0, bpm: 120, hs: 1 }, { m: 1, t: 0, hs: 0.5 }]);
});

test('setBeats：最後一小節縮短時超出的事件刪除；拍數上限 16', () => {
  const c = mk([4, 4]);
  upsertEvent(c, 1, 150, { hs: 2 });
  const r = setBeats(c, 1, 2);
  assert.deepEqual([r.movedEvents, r.droppedEvents], [0, 1]);
  assert.equal(c.events.length, 1);
  assert.equal(setBeats(c, 1, 16.5), null);
  assert.equal(setBeats(c, 1, 17), null);
  assert.ok(setBeats(c, 1, 16));
});

test('setSpanCount：空字串維持原值', () => {
  const sp = { type: 'balloon', count: 7 };
  setSpanCount(sp, '');
  setSpanCount(sp, '  ');
  assert.equal(sp.count, 7);
});

import { gridOptions } from '../src/ui/measureEditor.js';
test('gridOptions：平常只列 4／6／8／12；辨識出 16／24 時額外列出目前的值', () => {
  assert.deepEqual(gridOptions(8), [4, 6, 8, 12]);
  assert.deepEqual(gridOptions(24), [4, 6, 8, 12, 24]);
  assert.deepEqual(gridOptions(16), [4, 6, 8, 12, 16]);
  assert.deepEqual(gridOptions(5), [4, 6, 8, 12]);
});

test('clearMeasureFlags：氣球打數沒填前保留 count 旗標，填好才清除', () => {
  const c = {
    measures: [{ beats: 4, grid: 4, notes: [] }], events: [{ m: 0, t: 0, bpm: 120 }],
    spans: [{ type: 'balloon', m0: 0, t0: 0, m1: 0, t1: 96, count: null }], flags: { 0: ['overlap', 'count'] },
  };
  clearMeasureFlags(c, 0);
  assert.deepEqual(c.flags, { 0: ['count'] });
  c.spans[0].count = 16;
  clearMeasureFlags(c, 0);
  assert.deepEqual(c.flags, {});
});
