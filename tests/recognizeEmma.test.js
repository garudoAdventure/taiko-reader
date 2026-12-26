// 第四張範例圖：Emma（裏譜面）。BPM333 → 166.5（小節畫成 2 拍）→ 333，HS 多段變化。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './helpers/png.js';
import { recognize } from '../src/recognize/index.js';

const img = decodePNG(readFileSync(fileURLToPath(new URL('../samples/Emma_EX_clotho3.png', import.meta.url))));
const result = await recognize(img);
const seq = (i) => result.measures[i].notes.map((x) => x.type + x.t).join(' ');

test('共 91 個小節', () => { assert.equal(result.measures.length, 91); });

test('事件：第 1 小節 BPM333；第 43 小節 BPM166.5、HS0.75；第 51 小節 BPM333、HS0.5', () => {
  assert.deepEqual(result.events[0], { m: 0, t: 0, bpm: 333 });
  assert.deepEqual(result.events.find((e) => e.m === 42), { m: 42, t: 0, bpm: 166.5, hs: 0.75 });
  assert.deepEqual(result.events.find((e) => e.m === 50), { m: 50, t: 0, bpm: 333, hs: 0.5 });
});

test('第 44 小節（索引 43）藍色四連兩顆兩顆', () => {
  assert.equal(result.measures[43].grid, 24);
  assert.equal(seq(43), 'k0 k4 k24 k28 k36 k40 d48 k66 k78 k84');
});

test('沒有 marker 旗標', () => {
  assert.ok(!Object.values(result.flags).some((f) => f.includes('marker')));
});
