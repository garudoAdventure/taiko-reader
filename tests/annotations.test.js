import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIORITIES, PRIORITY_COLOR, priorityOf, rangeColor, STATUSES, makeMeasureNote, makeRange, cycleHand, pruneHands,
  clampRanges, sortPractice, practicePreview,
} from '../src/model/annotations.js';

const mkChart = (measures) => ({ measures });
const m = (notes, grid = 4) => ({ beats: 4, grid, gogo: false, notes });

test('常數', () => {
  assert.deepEqual(PRIORITIES, ['low', 'mid', 'high']);
  assert.deepEqual(STATUSES, ['todo', 'doing', 'done']);
});

test('makeMeasureNote', () => {
  const n = makeMeasureNote('s1', 3, '注意');
  assert.equal(n.kind, 'mnote');
  assert.equal(n.songId, 's1');
  assert.equal(n.m, 3);
  assert.equal(n.text, '注意');
  assert.match(n.updatedAt, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.ok(n.id);
});

test('makeRange 自動排序', () => {
  const r = makeRange('s', 7, 3, { priority: 'high', text: 'x' });
  assert.equal(r.priority, 'high');
  assert.equal('color' in r, false);
  assert.equal(makeRange('s', 1, 1).priority, 'mid');
  assert.equal(makeRange('s', 1, 1).practice, true);
  assert.equal(makeRange('s', 1, 1, { priority: 'zzz' }).priority, 'mid');
  assert.equal(r.m0, 3);
  assert.equal(r.m1, 7);
  assert.equal(r.status, 'todo');
  assert.equal(r.kind, 'range');
  assert.equal(r.practice, true);
  assert.ok(r.updatedAt);
});

test('cycleHand 三次後無該 t', () => {
  let d = cycleHand(null, 's', 2, 12);
  assert.equal(d.id, 's-h2');
  assert.equal(d.kind, 'hands');
  assert.deepEqual(d.map, { 12: 'L' });
  d = cycleHand(d, 's', 2, 12);
  assert.deepEqual(d.map, { 12: 'R' });
  d = cycleHand(d, 's', 2, 12);
  assert.deepEqual(d.map, {});
});

test('cycleHand 不修改輸入、保留其他 t', () => {
  const d0 = { id: 's-h0', songId: 's', kind: 'hands', m: 0, map: { 0: 'L' } };
  const d1 = cycleHand(d0, 's', 0, 12);
  assert.deepEqual(d0.map, { 0: 'L' });
  assert.deepEqual(d1.map, { 0: 'L', 12: 'L' });
});

test('pruneHands 刪掉沒有音符的 t 與不存在小節', () => {
  const chart = mkChart([m([{ t: 0, type: 'd' }]), m([]), m([])]);
  const docs = [
    { id: 's-h0', songId: 's', kind: 'hands', m: 0, map: { 0: 'L', 12: 'R' } },
    { id: 's-h5', songId: 's', kind: 'hands', m: 5, map: { 0: 'L' } },
  ];
  const out = pruneHands(docs, chart);
  assert.equal(out.length, 2);
  assert.deepEqual(out.find((d) => d.m === 0).map, { 0: 'L' });
  assert.deepEqual(out.find((d) => d.m === 5).map, {});
});

test('pruneHands 格子改變但音符位置不變時不回傳', () => {
  const chart = mkChart([m([{ t: 0, type: 'd' }, { t: 24, type: 'k' }], 8)]);
  const docs = [{ id: 's-h0', songId: 's', kind: 'hands', m: 0, map: { 0: 'L', 24: 'R' } }];
  assert.deepEqual(pruneHands(docs, chart), []);
});

test('clampRanges', () => {
  const out = clampRanges([{ m0: 1, m1: 9 }, { m0: 0, m1: 2 }], 5);
  assert.equal(out[0].outOfRange, true);
  assert.equal(out[1].outOfRange, false);
});

test('sortPractice 依位置排序、不改動原陣列；舊資料 practice: false 的範圍也算練習段', () => {
  const rs = [
    { id: 'a', m0: 5, practice: true, status: 'todo' },
    { id: 'b', m0: 1, practice: true, status: 'done' },
    { id: 'c', m0: 3, practice: false, status: 'todo' },
    { id: 'd', m0: 2, practice: true, status: 'todo' },
  ];
  assert.deepEqual(sortPractice(rs).map((r) => r.id), ['b', 'd', 'c', 'a']);
  assert.deepEqual(rs.map((r) => r.id), ['a', 'b', 'c', 'd']);
});

test('sortPractice：易 → 普 → 難（沒有難易度的舊資料當「普」），同難易度依位置', () => {
  const rs = [
    { id: 'low', m0: 1, practice: true, status: 'todo', priority: 'low' },
    { id: 'old', m0: 9, practice: true, status: 'todo', color: '#9b7bff' },
    { id: 'high2', m0: 8, practice: true, status: 'todo', priority: 'high' },
    { id: 'mid', m0: 2, practice: true, status: 'todo', priority: 'mid' },
    { id: 'high1', m0: 3, practice: true, status: 'todo', priority: 'high' },
  ];
  assert.deepEqual(sortPractice(rs).map((r) => r.id), ['low', 'mid', 'old', 'high1', 'high2']);
});

test('priorityOf／rangeColor：顏色由難易度決定，舊資料的 color 不算數', () => {
  assert.equal(priorityOf({ priority: 'low' }), 'low');
  assert.equal(priorityOf({ color: '#2fbf71' }), 'mid');
  assert.equal(priorityOf({ priority: 'zzz' }), 'mid');
  assert.equal(rangeColor({ priority: 'high' }), PRIORITY_COLOR.high);
  assert.equal(rangeColor({ color: '#9b7bff' }), PRIORITY_COLOR.mid);
});

// ── 範圍不以小節為單位（16 分音符格）
import { buildTimeline } from '../src/model/timing.js';
import { RANGE_STEP, rangeSpan, snapRangeTick, rangeFromTicks, rangeLabel } from '../src/model/annotations.js';
const chart4 = () => ({ measures: [0, 1, 2].map(() => ({ beats: 4, grid: 4, gogo: false, notes: [] })), events: [{ m: 0, t: 0, bpm: 120 }] });

test('rangeSpan：舊資料（無 t0/t1）＝整小節；有 t0/t1 照用；起點小節不存在回 null、終點超出截到結尾', () => {
  const tl = buildTimeline(chart4());
  assert.deepEqual(rangeSpan(tl, { m0: 1, m1: 1 }), { s: 192, e: 384 });
  assert.deepEqual(rangeSpan(tl, { m0: 0, t0: 48, m1: 1, t1: 12 }), { s: 48, e: 204 });
  assert.deepEqual(rangeSpan(tl, { m0: 2, m1: 5 }), { s: 384, e: 576 });
  assert.equal(rangeSpan(tl, { m0: 5, m1: 6 }), null);
});

test('snapRangeTick 吸附到 64 分音符格；rangeFromTicks 正規化，吸到同一格時給 16 分音符長', () => {
  const tl = buildTimeline(chart4());
  assert.equal(RANGE_STEP, 3);
  assert.equal(snapRangeTick(tl, 16), 15);
  assert.equal(snapRangeTick(tl, 17), 18);
  assert.equal(snapRangeTick(tl, 9999), tl.totalTicks);
  assert.deepEqual(rangeFromTicks(tl, 250, 50), { m0: 0, t0: 51, m1: 1, t1: 57 });
  assert.deepEqual(rangeFromTicks(tl, 100, 100.2), { m0: 0, t0: 99, m1: 0, t1: 111 });
  // 結尾落在小節線上：終點屬於前一小節的尾端
  assert.deepEqual(rangeFromTicks(tl, 48, 192), { m0: 0, t0: 48, m1: 0, t1: 192 });
  // 起點在最尾端：往前退一格
  assert.deepEqual(rangeFromTicks(tl, 576, 576), { m0: 2, t0: 180, m1: 2, t1: 192 });
});

test('rangeLabel：整小節、對齊拍子、16 分音符位置', () => {
  const c = chart4();
  assert.equal(rangeLabel({ m0: 1, m1: 2 }, c), '第 2–3 小節');
  assert.equal(rangeLabel({ m0: 1, t0: 0, m1: 1, t1: 192 }, c), '第 2 小節');
  assert.equal(rangeLabel({ m0: 0, t0: 48, m1: 0, t1: 144 }, c), '第 1 小節第 2–3 拍');
  assert.equal(rangeLabel({ m0: 0, t0: 60, m1: 0, t1: 168 }, c), '第 1 小節第 2¼–4¼ 拍');
  assert.equal(rangeLabel({ m0: 0, t0: 48, m1: 2, t1: 96 }, c), '第 1 小節第 2 拍–第 3 小節第 2 拍');
});

test('rangeLabel：線放在音符之間時，寫框到的第一格與最後一格', () => {
  const c = chart4();
  assert.equal(rangeLabel({ m0: 0, t0: 189, m1: 1, t1: 189 }, c), '第 2 小節');
  assert.equal(rangeLabel({ m0: 0, t0: 189, m1: 2, t1: 189 }, c), '第 2–3 小節');
  assert.equal(rangeLabel({ m0: 0, t0: 45, m1: 0, t1: 141 }, c), '第 1 小節第 2–3 拍');
  assert.equal(rangeLabel({ m0: 0, t0: 3, m1: 0, t1: 9 }, c), '第 1 小節第 1 拍');
});

import { DIVIDER_STEP, makeDivider, dividerAt, dividerTick, nextPracticeName } from '../src/model/annotations.js';
test('分隔線：吸附 32 分音符格，小節線上算下一小節開頭', () => {
  const tl = buildTimeline(chart4());
  assert.equal(DIVIDER_STEP, 6);
  assert.deepEqual(dividerAt(tl, 7), { m: 0, t: 6 });
  assert.deepEqual(dividerAt(tl, 191), { m: 1, t: 0 });
  assert.deepEqual(dividerAt(tl, 99999), { m: 2, t: 192 });
  const d = makeDivider('s', 1, 18);
  assert.equal(d.kind, 'divider');
  assert.equal(dividerTick(tl, d), 210);
  assert.equal(dividerTick(tl, { m: 7, t: 0 }), null);
});
test('nextPracticeName 取沒用到的最小號碼', () => {
  assert.equal(nextPracticeName([]), '練習段 1');
  assert.equal(nextPracticeName([{ text: '練習段 1' }, { text: '練習段 3' }, { text: '別的' }]), '練習段 2');
});

import { makeCount, countNotesIn, COUNT_MAX } from '../src/model/annotations.js';
test('makeCount 帶入位置與數字', () => {
  const k = makeCount('s1', { m0: 1, t0: 24, m1: 1, t1: 72 }, 7);
  assert.equal(k.kind, 'count');
  assert.equal(k.songId, 's1');
  assert.equal(k.n, 7);
  assert.deepEqual([k.m0, k.t0, k.m1, k.t1], [1, 24, 1, 72]);
  assert.ok(k.id && k.updatedAt);
  assert.equal(COUNT_MAX, 999);
});
test('countNotesIn：含兩端、跨小節', () => {
  const c = chart4();
  c.measures[0].notes = [{ t: 0, type: 'd' }, { t: 144, type: 'k' }, { t: 156, type: 'd' }, { t: 168, type: 'd' }, { t: 180, type: 'k' }];
  c.measures[1].notes = [{ t: 0, type: 'D' }, { t: 48, type: 'd' }];
  const tl = buildTimeline(c);
  assert.equal(countNotesIn(c, tl, { s: 144, e: 192 }), 5);
  assert.equal(countNotesIn(c, tl, { s: 144, e: 191 }), 4);
  assert.equal(countNotesIn(c, tl, { s: 145, e: 180 }), 3);
  assert.equal(countNotesIn(c, tl, { s: 200, e: 300 }), 1);
});

import { noteTicks, countFromTicks, stepNote, countLabel } from '../src/model/annotations.js';
const countChart = () => {
  const c = chart4();
  // 第 1 小節：0、144、160、176（24 分）；第 2 小節開頭 192（= 小節線）
  c.measures[0].notes = [{ t: 0, type: 'd' }, { t: 144, type: 'k' }, { t: 160, type: 'd' }, { t: 176, type: 'd' }];
  c.measures[1].notes = [{ t: 0, type: 'D' }];
  return c;
};
test('noteTicks：所有音符的絕對 tick，由小到大', () => {
  const c = countChart();
  assert.deepEqual(noteTicks(c, buildTimeline(c)), [0, 144, 160, 176, 192]);
});
test('countFromTicks：兩端各吸附到最近的音符，順序不拘', () => {
  const c = countChart(), tl = buildTimeline(c);
  const r = countFromTicks(c, tl, 150, 170);
  assert.deepEqual(rangeSpan(tl, r), { s: 144, e: 176 });
  assert.deepEqual(rangeSpan(tl, countFromTicks(c, tl, 200, 140)), { s: 144, e: 192 });
  // 終點剛好在小節線上：記成前一小節的結尾
  assert.deepEqual(countFromTicks(c, tl, 140, 200), { m0: 0, t0: 144, m1: 0, t1: 192 });
});
test('countFromTicks：兩端吸到同一顆時仍是合法範圍；沒有音符時退回 16 分格', () => {
  const c = countChart(), tl = buildTimeline(c);
  const r = countFromTicks(c, tl, 158, 162);
  const sp = rangeSpan(tl, r);
  assert.equal(sp.s, 160);
  assert.ok(sp.e > sp.s);
  const empty = chart4(), tle = buildTimeline(empty);
  assert.deepEqual(countFromTicks(empty, tle, 10, 50), rangeFromTicks(tle, 10, 50));
});
test('stepNote：跳到前／後一顆音符，到底就停', () => {
  const ticks = [0, 144, 160, 176, 192];
  assert.equal(stepNote(ticks, 160, 1), 176);
  assert.equal(stepNote(ticks, 160, -1), 144);
  assert.equal(stepNote(ticks, 192, 1), 192);
  assert.equal(stepNote(ticks, 0, -1), 0);
  assert.equal(stepNote(ticks, 150, 1), 160);
  assert.equal(stepNote(ticks, 150, -1), 144);
});
test('countLabel：寫出起訖音符的位置', () => {
  const c = countChart(), tl = buildTimeline(c);
  assert.equal(countLabel(c, tl, { s: 144, e: 176 }), '第 1 小節第 4–4⅔ 拍');
  assert.equal(countLabel(c, tl, { s: 144, e: 192 }), '第 1 小節第 4 拍–第 2 小節第 1 拍');
});

import { cycleDot } from '../src/model/annotations.js';
test('cycleDot：紅 → 藍 → 左紅右藍 → 左藍右紅 → 刪除，不改輸入', () => {
  const a = cycleDot(null, 's', 2, 12);
  assert.equal(a.id, 's-o2');
  assert.equal(a.kind, 'dots');
  assert.deepEqual(a.map, { 12: 'd' });
  const b = cycleDot(a, 's', 2, 12);
  assert.deepEqual(b.map, { 12: 'k' });
  assert.deepEqual(a.map, { 12: 'd' });
  const c = cycleDot(b, 's', 2, 12);
  assert.deepEqual(c.map, { 12: 'dk' });
  const d = cycleDot(c, 's', 2, 12);
  assert.deepEqual(d.map, { 12: 'kd' });
  assert.deepEqual(cycleDot(d, 's', 2, 12).map, {});
});
test('pruneHands 也能清理紅藍點文件', () => {
  const c = mkChart([m([{ t: 0, type: 'd' }])]);
  const out = pruneHands([{ id: 's-o0', songId: 's', kind: 'dots', m: 0, map: { 0: 'd', 12: 'k' } }], c);
  assert.deepEqual(out.map((d) => d.map), [{ 0: 'd' }]);
});

test('practicePreview：位置以 tick 計、從範圍起點算；小節之間有小節線', () => {
  const chart = { measures: [
    { beats: 4, notes: [{ t: 96, type: 'k' }, { t: 0, type: 'd' }] },
    { beats: 4, notes: [{ t: 0, type: 'D' }] },
    { beats: 4, notes: [{ t: 0, type: 'K' }] },
  ], spans: [] };
  assert.deepEqual(practicePreview(chart, { m0: 0, m1: 1 }), { start: 0, len: 384, items: [
    { kind: 'note', type: 'd', x: 0 }, { kind: 'note', type: 'k', x: 96 },
    { kind: 'bar', x: 192 }, { kind: 'note', type: 'D', x: 192 },
  ] });
});

test('practicePreview：t0／t1 只取範圍內，壓在起點線與終點線上的都不算；長條截到範圍內', () => {
  const chart = { measures: [
    { beats: 4, notes: [{ t: 0, type: 'd' }, { t: 48, type: 'k' }, { t: 96, type: 'd' }, { t: 144, type: 'k' }] },
    { beats: 4, notes: [{ t: 0, type: 'd' }] },
  ], spans: [
    { type: 'roll', m0: 0, t0: 0, m1: 0, t1: 60 },
    { type: 'balloon', m0: 0, t0: 120, m1: 1, t1: 24 },
    { type: 'bigroll', m0: 1, t0: 48, m1: 1, t1: 96 },
  ] };
  const p = practicePreview(chart, { m0: 0, t0: 48, m1: 0, t1: 144 });
  assert.equal(p.start, 48);
  assert.equal(p.len, 96);
  assert.deepEqual(p.items, [
    { kind: 'note', type: 'd', x: 48 },
    { kind: 'span', type: 'roll', x: 0, len: 12 }, { kind: 'span', type: 'balloon', x: 72, len: 24 },
  ]);
  // 起點往前一小格就框進去；整首歌最開頭的音符沒辦法再往前，一律算
  const notes = (r) => practicePreview(chart, r).items.filter((i) => i.kind === 'note').map((i) => i.x);
  assert.deepEqual(notes({ m0: 0, t0: 45, m1: 0, t1: 147 }), [3, 51, 99]);
  assert.deepEqual(notes({ m0: 0, t0: 0, m1: 0, t1: 48 }), [0]);
  assert.deepEqual(notes({ m0: 1, m1: 1 }), []);
});

test('practicePreview：起點超出譜面回 null，終點超出截到最後一小節', () => {
  const chart = { measures: [{ beats: 4, notes: [{ t: 0, type: 'd' }] }, { beats: 3, notes: [{ t: 120, type: 'k' }] }] };
  assert.equal(practicePreview(chart, { m0: 5, m1: 7 }), null);
  assert.deepEqual(practicePreview(chart, { m0: 1, t0: 0, m1: 9, t1: 12 }), { start: 192, len: 144, items: [{ kind: 'note', type: 'k', x: 120 }] });
  assert.equal(practicePreview(null, { m0: 0, m1: 0 }), null);
});
