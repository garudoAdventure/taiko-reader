import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, xAt, absTick } from '../src/model/timing.js';
import { STRIP, STRIP_COMPACT, RANGE_ROW, COUNT_ROW, stripHeight, visibleMeasures, hitTest } from '../src/ui/geometry.js';

const chart = () => ({
  measures: [
    { beats: 4, grid: 4, gogo: false, notes: [{ t: 48, type: 'd' }] },
    { beats: 4, grid: 4, gogo: false, notes: [] },
  ],
  events: [{ m: 0, t: 0, bpm: 120, hs: 1 }], spans: [],
});
const laneY = (STRIP.lane[0] + STRIP.lane[1]) / 2;

test('visibleMeasures：2 小節、ppb 20、even', () => {
  const tl = buildTimeline(chart());
  assert.deepEqual(visibleMeasures(tl, 0, 100, 'even', 20), { m0: 0, m1: 1 });
  assert.deepEqual(visibleMeasures(tl, 90, 100, 'even', 20), { m0: 1, m1: 1 });
});

test('hitTest：音符中心右方 15px 仍命中', () => {
  const c = chart(), tl = buildTimeline(c);
  const cx = xAt(tl, absTick(tl, 0, 48), 'even', 20);
  assert.deepEqual(hitTest(c, tl, cx + 15, laneY, 'even', 20), { kind: 'note', m: 0, t: 48 });
});

test('hitTest：小節號碼列', () => {
  const c = chart(), tl = buildTimeline(c);
  assert.deepEqual(hitTest(c, tl, 100, 10, 'even', 20), { kind: 'number', m: 1 });
});

test('hitTest：空軌道回傳對齊格子的 lane', () => {
  const c = chart(), tl = buildTimeline(c);
  // 第 1 小節從 x=80；每 tick = 20/48 px；tick 100 → grid 4（步長 12）對齊到 96
  assert.deepEqual(hitTest(c, tl, 80 + 100 * 20 / 48, laneY, 'even', 20), { kind: 'lane', m: 1, t: 96 });
  assert.equal(hitTest(c, tl, 9999, laneY, 'even', 20), null);
});

test('stripHeight：手順與範圍標籤都有時多一列，避免範圍標籤蓋住手順', () => {
  assert.equal(stripHeight(false, false), STRIP_COMPACT);
  assert.equal(stripHeight(true, false), STRIP.height);
  assert.equal(stripHeight(false, true), STRIP.height);
  assert.equal(stripHeight(true, true), STRIP.height + RANGE_ROW);
  // 範圍標籤畫在 height − 12，必須落在手順列下方
  assert.ok(stripHeight(true, true) - 12 - 8 >= STRIP.handRow[1]);
});

test('stripHeight：有數字標記時手順下面多一列，範圍說明排在最下面不蓋括號', () => {
  assert.deepEqual(STRIP.countRow, [112, 128]);
  assert.equal(COUNT_ROW, 16);
  assert.equal(stripHeight(true, false, true), STRIP.height + COUNT_ROW);
  assert.equal(stripHeight(true, true, true), STRIP.height + COUNT_ROW + RANGE_ROW);
  assert.equal(stripHeight(false, true, true), STRIP.height + COUNT_ROW + RANGE_ROW);
  assert.ok(stripHeight(true, true, true) - 12 - 8 >= STRIP.countRow[1]);
  assert.ok(stripHeight(true, false, true) >= STRIP.countRow[1]);
});
