import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, absTick, measureAtTick, timeAt, tickAtTime, xAt, tickAtX } from '../src/model/timing.js';

const mk = (events, n = 2) => ({ measures: Array.from({ length: n }, () => ({ beats: 4, grid: 4, gogo: false, notes: [] })), events, spans: [] });
test('BPM120 一小節 2 秒', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:120,hs:1 }]));
  assert.equal(timeAt(tl, absTick(tl,1,0)), 2); assert.equal(tl.duration, 4); });
test('小節開頭變 BPM240', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:120,hs:1 },{ m:1,t:0,bpm:240 }]));
  assert.equal(tl.duration, 3); });
test('遊戲模式間距 ∝ HS，小節中途變速', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:120,hs:1 },{ m:1,t:96,hs:2 }]));
  assert.equal(xAt(tl, tl.totalTicks, 'game', 10), 100); assert.equal(xAt(tl, tl.totalTicks, 'even', 10), 80);
  assert.equal(tl.duration, 4); });
test('tickAtX 與 xAt 互逆', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:150,hs:0.5 },{ m:1,t:48,hs:1.5 }]));
  for (const k of [0, 30, 200, 380]) assert.ok(Math.abs(tickAtX(tl, xAt(tl,k,'game',20), 'game', 20) - k) < 1e-6); });
test('HS 0 夾到 0.1、負數取絕對值', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:120,hs:0 },{ m:1,t:0,hs:-1 }]));
  assert.ok(Math.abs(xAt(tl, tl.totalTicks, 'game', 10) - 44) < 1e-9); });
test('變拍子 3/4', () => { const c = mk([{ m:0,t:0,bpm:120,hs:1 }]); c.measures[0].beats = 3;
  const tl = buildTimeline(c); assert.equal(absTick(tl,1,0), 144); assert.equal(measureAtTick(tl, 150), 1); });

test('tickAtTime 與 timeAt 互逆；缺 BPM 視為 120；空譜面不崩潰', () => {
  const tl = buildTimeline(mk([{ m:0,t:0,hs:1 },{ m:1,t:48,bpm:60 }]));
  assert.equal(tl.segs[0].bpm, 120);
  for (const k of [0, 100, 192, 250, 380]) assert.ok(Math.abs(tickAtTime(tl, timeAt(tl, k)) - k) < 1e-6);
  const e = buildTimeline({ measures: [], events: [], spans: [] });
  assert.equal(e.duration, 0); assert.equal(xAt(e, 0, 'game', 10), 0); assert.equal(tickAtX(e, 5, 'even', 10), 0);
});
