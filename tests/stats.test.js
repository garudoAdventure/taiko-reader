import test from 'node:test';
import assert from 'node:assert/strict';
import { createChart } from '../src/model/chart.js';
import { computeStats } from '../src/model/stats.js';

function sample() {
  const c = createChart({ title: 't' });
  c.measures = [
    { beats: 4, grid: 4, gogo: false, notes: [{ t: 0, type: 'd' }, { t: 12, type: 'k' }, { t: 24, type: 'D' }, { t: 36, type: 'K' }] },
    { beats: 4, grid: 4, gogo: false, notes: [{ t: 0, type: 'd' }, { t: 96, type: 'k' }] },
  ];
  c.events = [{ m: 0, t: 0, bpm: 120 }, { m: 1, t: 0, bpm: 180 }];
  return c;
}

test('基本統計', () => {
  const s = computeStats(sample());
  assert.equal(s.total, 6);
  assert.equal(s.don, 3);
  assert.equal(s.ka, 3);
  assert.equal(s.donRatio, 0.5);
  assert.deepEqual(s.longest, { count: 4, startMeasure: 1 });
  assert.equal(s.bpmMin, 120);
  assert.equal(s.bpmMax, 180);
  assert.ok(Math.abs(s.duration - (2 + (4 * 60) / 180)) < 1e-9);
});

test('連段可跨小節', () => {
  const c = sample();
  c.measures[0].notes = [{ t: 180, type: 'd' }, { t: 188, type: 'k' }];
  c.measures[1].notes = [{ t: 0, type: 'd' }, { t: 12, type: 'k' }, { t: 24, type: 'k' }];
  const s = computeStats(c);
  assert.deepEqual(s.longest, { count: 5, startMeasure: 1 });
});

test('長條不計入音符數', () => {
  const c = sample();
  c.spans = [{ type: 'roll', m0: 0, t0: 0, m1: 0, t1: 48 }];
  assert.equal(computeStats(c).total, 6);
});

test('空譜面', () => {
  const s = computeStats(createChart());
  assert.equal(s.total, 0);
  assert.equal(s.donRatio, 0);
  assert.equal(s.longest.count, 0);
  assert.equal(s.bpmMin, 0);
  assert.equal(s.bpmMax, 0);
  assert.equal(s.duration, 0);
});
