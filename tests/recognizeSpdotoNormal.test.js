// 第六張範例圖：疾風怒濤（裏譜面）一般版。第 13、14 小節每拍都有 HS／BPM，標記上下錯開成兩組高度。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './helpers/png.js';
import { recognize } from '../src/recognize/index.js';

const load = (f) => decodePNG(readFileSync(fileURLToPath(new URL(`../samples/${f}`, import.meta.url))));
const img = load('spdoto_x_2.png');
const result = await recognize(img);

test('共 131 個小節；錯開排列、位置較高的 HS 也讀得到', () => {
  assert.equal(result.measures.length, 131);
  assert.deepEqual(result.events, [
    { m: 0, t: 0, bpm: 136 },
    { m: 11, t: 0, bpm: 272, hs: 0.5 },
    { m: 12, t: 0, bpm: 220.78, hs: 0.61 }, { m: 12, t: 48, bpm: 214.83, hs: 0.63 },
    { m: 12, t: 96, bpm: 216.26, hs: 0.62 }, { m: 12, t: 144, bpm: 180.87, hs: 0.75 },
    { m: 13, t: 0, bpm: 238.7, hs: 0.56 }, { m: 13, t: 48, bpm: 232.53, hs: 0.58 },
    { m: 13, t: 96, bpm: 212.99, hs: 0.63 }, { m: 13, t: 144, bpm: 181.47, hs: 0.74 },
    { m: 13, t: 192, bpm: 165.86, hs: 0.81 }, { m: 13, t: 240, bpm: 117.43, hs: 1.15 },
    { m: 14, t: 0, bpm: 67.99, hs: 2 },
    { m: 15, t: 0, bpm: 272, hs: 1 },
  ]);
  assert.ok(!Object.values(result.flags).some((f) => f.includes('marker')));
});

test('連打在行尾只露出一小截：起點在第 68 小節最後 1/4 拍，接到第 70 小節', () => {
  assert.deepEqual(result.spans.filter((s) => s.type === 'roll')[0], { type: 'roll', m0: 67, t0: 180, m1: 69, t1: 162 });
});

test('氣球打數 16，沒有可疑旗標', () => {
  assert.equal(result.spans.find((s) => s.type === 'balloon').count, 16);
  assert.ok(!Object.values(result.flags).some((f) => f.includes('count')));
});

test('氣球打數讀不出來 → count 為 null，該小節標記 count', async () => {
  const data = new Uint8ClampedArray(img.data);
  const i = (1053 * img.width + 25) * 4; // 「6」左上角挖掉一點
  data[i] = 254; data[i + 1] = 206; data[i + 2] = 91;
  const r = await recognize({ ...img, data });
  assert.equal(r.spans.find((s) => s.type === 'balloon').count, null);
  assert.ok(r.flags[52].includes('count'));
});

test('Emma 的兩個氣球：50 與 30', async () => {
  const r = await recognize(load('Emma_EX_clotho3.png'));
  assert.deepEqual(r.spans.filter((s) => s.type === 'balloon').map((s) => s.count), [50, 30]);
});
