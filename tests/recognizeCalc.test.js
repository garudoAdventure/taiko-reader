// 第三張範例圖：Calculator（24 分音符密集、HS 標記線、BPM 變化多，沒有長條）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './helpers/png.js';
import { recognize } from '../src/recognize/index.js';

const img = decodePNG(readFileSync(fileURLToPath(new URL('../samples/calc_m2.png', import.meta.url))));
const result = await recognize(img);
const M = (n) => result.measures[n - 1];
const seq = (n) => M(n).notes.map((x) => x.type + x.t).join(' ');

test('共 89 個小節，沒有連打／氣球', () => {
  assert.equal(result.measures.length, 89);
  assert.equal(result.spans.length, 0);
});

test('24 分音符密集段（第 15、44 小節）位置正確', () => {
  assert.equal(seq(15), 'k0 k16 k32 k48 k56 k64 k80 k96 k104 k112 k128 k144 k160 k176');
  assert.equal(seq(44), 'd0 k16 k32 k40 k48 k56 d64 d72 d80 d96 k112 k128 d144');
});

test('HS2 標記線（深灰）不會被當成小節線：第 27 小節仍是 4 拍', () => {
  assert.equal(M(27).beats, 4);
  assert.equal(seq(27), 'd0 d48 k72 k96 k112 k128 d144');
});

test('大音符：第 24、59、73 小節', () => {
  assert.equal(seq(24), 'K0 K24 D48 K72 D96 K120 D144 K168');
  assert.equal(seq(59), 'D0 K24 D48 K72 D96 K120 D144 K168');
  assert.equal(seq(73), 'D0 D48 D96 D144');
});

test('GOGO 區段：37–44、69–84', () => {
  const gogo = result.measures.map((m, i) => (m.gogo ? i + 1 : 0)).filter(Boolean);
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  assert.deepEqual(gogo, [...range(37, 44), ...range(69, 84)]);
});

test('空白小節 53、54 沒有音符', () => {
  assert.equal(M(53).notes.length, 0);
  assert.equal(M(54).notes.length, 0);
});

test('事件：t 在小節內、數值為正；標題大紅字不算標記', () => {
  assert.ok(result.events.length > 0);
  for (const e of result.events) {
    assert.ok(e.t >= 0 && e.t < result.measures[e.m].beats * 48, JSON.stringify(e));
    for (const f of ['bpm', 'hs']) if (f in e) assert.ok(e[f] > 0, JSON.stringify(e));
  }
  assert.ok(!(result.flags[0] || []).includes('marker'));
});
