import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './helpers/png.js';
import { findRows, findMeasures, estimateBeats, detectGogo, RecognizeError } from '../src/recognize/layout.js';

const img = decodePNG(readFileSync(fileURLToPath(new URL('../samples/Extreme_20End_EX_2.png', import.meta.url))));
const rows = findRows(img);
const boxes = findMeasures(img, rows);

test('範例圖尺寸', () => { assert.equal(img.width, 816); assert.equal(img.height, 2672); });
test('軌道列 41 行', () => { assert.equal(rows.length, 41); });
test('小節總數 158', () => { assert.equal(boxes.length, 158); });
test('第 1 行只有 2 小節，第 2 行 4 小節', () => {
  assert.equal(boxes.filter(b => b.row === 0).length, 2); assert.equal(boxes.filter(b => b.row === 1).length, 4); });
test('不滿 4 小節的行：115–116、157–158 各 2 小節', () => {
  for (const n of [115, 116, 157, 158]) assert.equal(boxes.filter(b => b.row === boxes[n - 1].row).length, 2, `m${n}`); });
test('小節依閱讀順序、寬度一致', () => {
  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i].row > boxes[i - 1].row || boxes[i].x0 > boxes[i - 1].x0);
  for (const b of boxes) assert.ok(Math.abs(b.x1 - b.x0 - 192) < 2); });
test('全部 4 拍', () => { assert.ok(estimateBeats(boxes).every(b => b === 4)); });
test('estimateBeats 換算半拍與最小值', () => {
  const mk = (w) => ({ x0: 0, x1: w });
  assert.deepEqual(estimateBeats([mk(192), mk(192), mk(192), mk(96), mk(144), mk(10)]), [4, 4, 4, 2, 3, 1]); });
test('GOGO', () => { for (const n of [39, 43, 47, 51, 87, 99]) assert.equal(detectGogo(img, boxes[n-1]), true, `m${n}`);
  for (const n of [1, 3, 55, 59]) assert.equal(detectGogo(img, boxes[n-1]), false, `m${n}`); });
test('GOGO 全曲：39–54、87–102、125–144 為 true', () => {
  boxes.forEach((b, i) => { const n = i + 1;
    const exp = (n >= 39 && n <= 54) || (n >= 87 && n <= 102) || (n >= 125 && n <= 144);
    assert.equal(detectGogo(img, b), exp, `m${n}`); }); });
test('全白圖片拋 RecognizeError', () => { const w = { width: 100, height: 100, data: new Uint8ClampedArray(40000).fill(255) };
  assert.throws(() => findRows(w), RecognizeError); });

// 合成圖：仿範例圖風格（黑外框、白邊與小節線、灰軌道），含 3/4 與 7/8 小節。
function synth(widths, margin = 24) {
  const W = margin * 2 + widths.reduce((a, b) => a + b, 0), H = 70;
  const data = new Uint8ClampedArray(W * H * 4);
  const set = (x, y, v) => { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, 204);
  const y0 = 20, y1 = 51;
  for (let x = 0; x < W; x++) for (let y = y0; y <= y1; y++) {
    const d = Math.min(y - y0, y1 - y);
    set(x, y, d < 2 ? 0 : d < 4 ? 255 : 128);
  }
  let x = margin; const bars = [x];
  for (const w of widths) { x += w; bars.push(x); }
  for (const b of bars) for (let y = y0 + 2; y <= y1 - 2; y++) { set(b - 1, y, 255); set(b, y, 255); }
  return { width: W, height: H, data };
}
test('合成圖：3/4 與 7/8 小節被偵測出正確數量與拍數', () => {
  const a = synth([192, 192, 144, 192]);
  const ba = findMeasures(a, findRows(a));
  assert.equal(ba.length, 4);
  assert.deepEqual(estimateBeats(ba), [4, 4, 3, 4]);
  const b = synth([192, 168, 192, 192]);
  const bb = findMeasures(b, findRows(b));
  assert.equal(bb.length, 4);
  assert.deepEqual(estimateBeats(bb), [4, 3.5, 4, 4]);
});
