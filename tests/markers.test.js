// 軌道上方的 HS（紅）／BPM（藍）點陣字讀取。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './helpers/png.js';
import { findRows, findMeasures } from '../src/recognize/layout.js';
import { readMarkers } from '../src/recognize/markers.js';

const load = (f) => decodePNG(readFileSync(fileURLToPath(new URL(`../samples/${f}`, import.meta.url))));
const run = (img) => readMarkers(img, findMeasures(img, findRows(img)));

const imgs = {
  emma: load('Emma_EX_clotho3.png'),
  extreme: load('Extreme_20End_EX_2.png'),
  calc: load('calc_m2.png'),
  hataraku: load('hataraku2000.png'),
};
const res = Object.fromEntries(Object.entries(imgs).map(([k, img]) => [k, run(img)]));

test('Emma：第 1 小節 BPM333；第 43 小節 BPM166.5 + HS0.75（兩行緊貼）；第 51 小節 BPM333 + HS0.5', () => {
  const { marks, failed } = res.emma;
  assert.deepEqual(failed, []);
  assert.deepEqual(marks.find((k) => k.b === 0), { b: 0, x: 0, bpm: 333 });
  assert.deepEqual(marks.find((k) => k.b === 42), { b: 42, x: 0, bpm: 166.5, hs: 0.75 });
  assert.deepEqual(marks.find((k) => k.b === 50), { b: 50, x: 0, bpm: 333, hs: 0.5 });
});

test('Extreme End：第 1 小節 BPM300 + HS0.75', () => {
  assert.deepEqual(res.extreme.failed, []);
  assert.deepEqual(res.extreme.marks[0], { b: 0, x: 0, bpm: 300, hs: 0.75 });
});

test('所有範例圖：每筆標記至少有 bpm 或 hs，數值為正且有限，x 在 [0,1)，依 b、x 排序', () => {
  for (const [name, { marks, failed }] of Object.entries(res)) {
    assert.deepEqual(failed, [], name);
    assert.ok(marks.length > 0, name);
    marks.forEach((k, i) => {
      assert.ok('bpm' in k || 'hs' in k, `${name} #${i}`);
      for (const f of ['bpm', 'hs']) if (f in k) assert.ok(Number.isFinite(k[f]) && k[f] > 0, `${name} #${i} ${f}`);
      assert.ok(k.x >= 0 && k.x < 1, `${name} #${i} x=${k.x}`);
      if (i) assert.ok(k.b > marks[i - 1].b || (k.b === marks[i - 1].b && k.x > marks[i - 1].x), `${name} #${i} 順序`);
    });
  }
});

test('弄壞一個字：Emma 第 43 小節 BPM 的「6」挖掉一點 → failed 含 42，該位置沒有 bpm', () => {
  const src = imgs.emma;
  const data = new Uint8Array(src.data);
  const bpp = data.length / (src.width * src.height);
  const i = (1477 * src.width + 49) * bpp;
  data[i] = 204; data[i + 1] = 204; data[i + 2] = 204;
  const { marks, failed } = run({ width: src.width, height: src.height, data });
  assert.ok(failed.includes(42));
  const k = marks.find((x) => x.b === 42);
  assert.ok(k && !('bpm' in k));
  assert.equal(k.hs, 0.75);
});
