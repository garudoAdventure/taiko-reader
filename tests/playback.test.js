import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayback } from '../src/ui/playback.js';
import { buildTimeline } from '../src/model/timing.js';

const chart = {
  measures: [0, 1].map(() => ({ beats: 4, grid: 4, gogo: false, notes: [] })),
  events: [{ m: 0, t: 0, bpm: 120 }],
};
const tl = buildTimeline(chart); // 8 拍＝4 秒、384 ticks

function setup() {
  let clock = 0;
  const ticks = [];
  const pb = createPlayback({ getTimeline: () => tl, onTick: (t) => ticks.push(t), now: () => clock, raf: () => 1, caf: () => {} });
  return { pb, ticks, advance: (ms) => { clock += ms; } };
}

test('BPM 120 從 tick 0 播放，1000ms 後在 tick 96', () => {
  const { pb, ticks, advance } = setup();
  pb.play(0);
  assert.equal(pb.isPlaying(), true);
  advance(1000); pb.step();
  assert.equal(ticks.at(-1), 96);
});

test('從中途 tick 開始播放', () => {
  const { pb, ticks, advance } = setup();
  pb.play(96);
  advance(500); pb.step();
  assert.equal(ticks.at(-1), 144);
});

test('超過結尾自動停止並送出最後 tick', () => {
  const { pb, ticks, advance } = setup();
  pb.play(0);
  advance(10000); pb.step();
  assert.equal(pb.isPlaying(), false);
  assert.equal(ticks.at(-1), tl.totalTicks);
});

test('pause 後 step 不再呼叫 onTick', () => {
  const { pb, ticks, advance } = setup();
  pb.play(0);
  advance(100); pb.step();
  const n = ticks.length;
  pb.pause();
  advance(100); pb.step();
  assert.equal(pb.isPlaying(), false);
  assert.equal(ticks.length, n);
});
