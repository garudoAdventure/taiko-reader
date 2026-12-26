import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupMeasures, cropRect, suspiciousList, stepSuspicious } from '../src/ui/importer.js';

const box = (row, x0, x1) => ({ row, x0, x1, y0: 100 + row * 200, y1: 150 + row * 200 });

test('groupMeasures：每組最多 4 小節，換列就分組', () => {
  const boxes = [box(0, 0, 10), box(0, 10, 20), box(0, 20, 30), box(0, 30, 40), box(0, 40, 50), box(1, 0, 10), box(1, 10, 20)];
  assert.deepEqual(groupMeasures(boxes, 4), [
    { m0: 0, m1: 3, row: 0 }, { m0: 4, m1: 4, row: 0 }, { m0: 5, m1: 6, row: 1 },
  ]);
  assert.deepEqual(groupMeasures([], 4), []);
});

test('cropRect：涵蓋組內 x 範圍、軌道上下加邊界，並夾在圖片內', () => {
  const boxes = [box(0, 20, 120), box(0, 120, 220)];
  const r = cropRect(boxes, { m0: 0, m1: 1 }, 816, 2672);
  assert.deepEqual(r, { sx: 20, sy: 100 - 36, sw: 200, sh: 50 + 36 + 14 });
  const top = cropRect([{ row: 0, x0: 0, x1: 900, y0: 10, y1: 60 }], { m0: 0, m1: 0 }, 816, 70);
  assert.equal(top.sy, 0); assert.equal(top.sw, 816); assert.equal(top.sy + top.sh, 70);
});

test('suspiciousList：有旗標且在範圍內的小節，由小到大', () => {
  assert.deepEqual(suspiciousList({ 5: ['offgrid'], 0: ['nobpm'], 2: [], 9: ['label'] }, 8), [0, 5]);
  assert.deepEqual(suspiciousList({}, 8), []);
});

test('stepSuspicious：下一個／上一個，會繞回；沒有可疑時回傳 null', () => {
  const l = [1, 4, 9];
  assert.equal(stepSuspicious(l, -1, 1), 1);
  assert.equal(stepSuspicious(l, 1, 1), 4);
  assert.equal(stepSuspicious(l, 3, 1), 4);
  assert.equal(stepSuspicious(l, 9, 1), 1);
  assert.equal(stepSuspicious(l, 1, -1), 9);
  assert.equal(stepSuspicious(l, -1, -1), 9);
  assert.equal(stepSuspicious([], 0, 1), null);
});

import { measureSlots } from '../src/ui/importer.js';
import { STRIP } from '../src/ui/geometry.js';

test('measureSlots：第一小節從 STRIP.pad 開始、相鄰小節緊貼、寬度 ∝ 拍數', () => {
  const ms = [{ beats: 4 }, { beats: 4 }, { beats: 3 }, { beats: 4 }];
  const s = measureSlots(ms, { m0: 0, m1: 2 }, 40);
  assert.deepEqual(s, [
    { m: 0, x: STRIP.pad, w: 160 }, { m: 1, x: STRIP.pad + 160, w: 160 }, { m: 2, x: STRIP.pad + 320, w: 120 },
  ]);
  for (let i = 1; i < s.length; i++) assert.equal(s[i].x, s[i - 1].x + s[i - 1].w);
  assert.deepEqual(measureSlots(ms, { m0: 3, m1: 3 }, 40), [{ m: 3, x: STRIP.pad, w: 160 }]);
  assert.deepEqual(measureSlots(ms, { m0: 2, m1: 3 }, 40)[0], { m: 2, x: STRIP.pad, w: 120 });
});

import { measureAtX } from '../src/ui/importer.js';
test('measureAtX：依 x 找小節，超出範圍取最近的', () => {
  const s = measureSlots([{ beats: 4 }, { beats: 4 }, { beats: 2 }], { m0: 0, m1: 2 }, 10);
  assert.equal(measureAtX(s, STRIP.pad + 5), 0);
  assert.equal(measureAtX(s, STRIP.pad + 40), 1);
  assert.equal(measureAtX(s, STRIP.pad + 85), 2);
  assert.equal(measureAtX(s, 0), 0);
  assert.equal(measureAtX(s, 9999), 2);
  assert.equal(measureAtX([], 5), null);
});

import { boxesFromSource, withStartEvent, createAutosaver } from '../src/ui/importer.js';
import { createChart, validateChart } from '../src/model/chart.js';

test('I3 boxesFromSource：還原 box 與列號；格式不對或數量不符回傳 null', () => {
  const src = { boxes: [[0, 10, 100, 60, 0], [100, 10, 200, 60, 0], [0, 210, 100, 260, 1]] };
  assert.deepEqual(boxesFromSource(src, 3), [
    { x0: 0, y0: 10, x1: 100, y1: 60, row: 0 }, { x0: 100, y0: 10, x1: 200, y1: 60, row: 0 }, { x0: 0, y0: 210, x1: 100, y1: 260, row: 1 },
  ]);
  // 舊格式沒有列號：x 往回跳就是下一列；還原後 groupMeasures 能分組
  const old = boxesFromSource({ boxes: [[0, 10, 100, 60], [100, 10, 200, 60], [0, 210, 100, 260]] }, 3);
  assert.deepEqual(old.map((b) => b.row), [0, 0, 1]);
  assert.deepEqual(groupMeasures(old, 4).map((g) => [g.m0, g.m1]), [[0, 1], [2, 2]]);
  assert.equal(boxesFromSource(src, 4), null);
  assert.equal(boxesFromSource(null, 1), null);
  assert.equal(boxesFromSource({ boxes: [[0, 0, 'x', 5]] }, 1), null);
  assert.equal(boxesFromSource({ boxes: [[10, 0, 5, 5]] }, 1), null);
  assert.equal(boxesFromSource({ boxes: [] }, 0), null);
});

test('withStartEvent：第 1 小節 HS 1、標記缺 BPM、保留既有旗標、不改動原稿', () => {
  const d = createChart();
  d.measures = [{ beats: 4, grid: 4, gogo: false, notes: [] }];
  d.flags = { 0: ['offgrid'] };
  const out = withStartEvent(d);
  assert.deepEqual(out.events, [{ m: 0, t: 0, hs: 1 }]);
  assert.deepEqual(out.flags[0], ['offgrid', 'nobpm']);
  assert.deepEqual(d.flags[0], ['offgrid']);
  assert.ok(validateChart(out).length > 0);
});

test('I4 createAutosaver：debounce 合併、存檔中又修改會接著再存、flush 立即存', async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const states = []; let runs = 0, release = null;
  const s = createAutosaver({
    delay: 20, onState: (r) => states.push(r.state),
    async run() { runs++; if (runs === 1) await new Promise((r) => { release = r; }); return { state: 'saved' }; },
  });
  s.touch(); s.touch(); s.touch();
  assert.equal(s.hasUnsaved(), true);
  await sleep(40);
  assert.equal(runs, 1, '三次修改只存一次');
  s.touch(); await sleep(40);          // 第一次還在存，這次修改排在後面
  assert.equal(runs, 1);
  release(); await s.flush();
  assert.equal(runs, 2);
  assert.equal(s.hasUnsaved(), false);
  s.touch(); await s.flush();           // flush 不必等 debounce
  assert.equal(runs, 3);
  assert.deepEqual(states.filter((x) => x === 'saved').length, 3);
});

test('I4 createAutosaver：invalid／丟錯誤算未儲存，成功後恢復；settle 放棄待存修改', async () => {
  let mode = 'invalid'; const states = [];
  const s = createAutosaver({ delay: 5, onState: (r) => states.push(r.state), async run() { if (mode === 'throw') throw new Error('boom'); return { state: mode }; } });
  s.touch(); await s.flush();
  assert.equal(s.hasUnsaved(), true); assert.equal(states.at(-1), 'invalid');
  mode = 'throw'; s.touch(); await s.flush();
  assert.equal(s.hasUnsaved(), true); assert.equal(states.at(-1), 'error');
  mode = 'saved'; s.touch(); await s.flush();
  assert.equal(s.hasUnsaved(), false);
  mode = 'invalid'; s.touch(); await s.settle();
  assert.equal(s.hasUnsaved(), false);
});

import { replaceNotes } from '../src/ui/importer.js';
test('replaceNotes：只換音符相關欄位，其餘沿用原本的譜', () => {
  const old = createChart({ title: '舊歌', course: 'むずかしい', level: 7 });
  old.measures = [{ beats: 4, grid: 4, gogo: false, notes: [{ t: 0, type: 'd' }] }];
  old.events = [{ m: 0, t: 0, bpm: 150, hs: 1.5 }];
  old.spans = []; old.flags = { 0: ['x'] }; old.source = { assetId: 'old' };
  const rec = { measures: [{ beats: 4, grid: 4, gogo: true, notes: [{ t: 12, type: 'k' }] }], spans: [{ type: 'roll', m0: 0, t0: 0, m1: 0, t1: 24 }], flags: {} };
  const src = { assetId: null, width: 10, height: 10, boxes: [] };
  const { draft, before, after } = replaceNotes(old, rec, src);
  assert.equal(draft.id, old.id);
  assert.equal(draft.title, '舊歌');
  assert.equal(draft.course, 'むずかしい');
  assert.equal(draft.level, 7);
  assert.deepEqual(draft.events, old.events);
  assert.deepEqual(draft.measures, rec.measures);
  assert.deepEqual(draft.spans, rec.spans);
  assert.deepEqual(draft.flags, {});
  assert.equal(draft.source, src);
  assert.deepEqual([before, after], [1, 1]);
  assert.equal(old.measures[0].notes[0].type, 'd');
});

test('withStartEvent：有辨識事件時沿用，第 1 小節有 BPM 不加 nobpm、沒 HS 補 1', () => {
  const d = createChart();
  d.measures = [{ beats: 4, grid: 4, gogo: false, notes: [] }, { beats: 2, grid: 24, gogo: false, notes: [] }];
  d.events = [{ m: 0, t: 0, bpm: 333 }, { m: 1, t: 0, bpm: 166.5, hs: 0.75 }];
  const out = withStartEvent(d);
  assert.deepEqual(out.events, [{ m: 0, t: 0, bpm: 333, hs: 1 }, { m: 1, t: 0, bpm: 166.5, hs: 0.75 }]);
  assert.ok(!(out.flags[0] || []).includes('nobpm'));
  assert.deepEqual(validateChart(out), []);
  assert.deepEqual(d.events[0], { m: 0, t: 0, bpm: 333 }); // 不改動原稿
});

test('withStartEvent：辨識事件沒有第 1 小節開頭的 → 補上 HS 1 並標記缺 BPM', () => {
  const d = createChart();
  d.measures = [{ beats: 4, grid: 4, gogo: false, notes: [] }, { beats: 4, grid: 4, gogo: false, notes: [] }];
  d.events = [{ m: 1, t: 0, hs: 2 }];
  const out = withStartEvent(d);
  assert.deepEqual(out.events, [{ m: 0, t: 0, hs: 1 }, { m: 1, t: 0, hs: 2 }]);
  assert.deepEqual(out.flags[0], ['nobpm']);
});

test('replaceNotes：有讀到事件就換新的（第 1 小節沒讀到的沿用原本的）；完全沒讀到就沿用原本的', () => {
  const old = createChart();
  old.measures = [{ beats: 4, grid: 4, gogo: false, notes: [] }];
  old.events = [{ m: 0, t: 0, bpm: 150, hs: 1.5 }, { m: 0, t: 96, hs: 2 }];
  const mk = (events) => ({ measures: old.measures, spans: [], flags: {}, events });
  const src = { assetId: null, width: 10, height: 10, boxes: [] };
  assert.deepEqual(replaceNotes(old, mk([{ m: 0, t: 0, bpm: 200 }]), src).draft.events, [{ m: 0, t: 0, bpm: 200, hs: 1.5 }]);
  assert.deepEqual(replaceNotes(old, mk([{ m: 0, t: 48, hs: 3 }]), src).draft.events, [{ m: 0, t: 0, bpm: 150, hs: 1.5 }, { m: 0, t: 48, hs: 3 }]);
  assert.deepEqual(replaceNotes(old, mk([]), src).draft.events, old.events);
  assert.deepEqual(replaceNotes(old, mk(undefined), src).draft.events, old.events);
});

test('replaceNotes：有標記讀取失敗時，原本的事件整份保留', () => {
  const old = createChart();
  old.measures = [{ beats: 4, grid: 4, gogo: false, notes: [] }];
  old.events = [{ m: 0, t: 0, bpm: 150, hs: 1.5 }, { m: 0, t: 96, hs: 2 }];
  const rec = { measures: old.measures, spans: [], flags: { 0: ['marker'] }, events: [{ m: 0, t: 0, bpm: 200 }] };
  const { draft } = replaceNotes(old, rec, { assetId: null, width: 10, height: 10, boxes: [] });
  assert.deepEqual(draft.events, old.events);
  assert.deepEqual(draft.flags, { 0: ['marker'] });
});
