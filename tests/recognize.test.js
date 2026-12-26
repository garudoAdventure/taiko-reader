import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './helpers/png.js';
import { recognize, mergeEvents } from '../src/recognize/index.js';
import { findNotes } from '../src/recognize/notes.js';
import { quantizeMeasure, clampToMeasure, freeTick, gridsFor, snapToGrid } from '../src/recognize/quantize.js';
import { validateChart } from '../src/model/chart.js';

const img = decodePNG(readFileSync(fileURLToPath(new URL('../samples/Extreme_20End_EX_2.png', import.meta.url))));
const result = await recognize(img);
const count = (m, type) => result.measures[m - 1].notes.filter((n) => n.type === type).length;

test('第 1 小節：1 個大咚，t=0', () => {
  assert.deepEqual(result.measures[0].notes, [{ t: 0, type: 'D' }]);
});
test('第 2 小節：3 個 d、3 個 k', () => {
  assert.equal(count(2, 'd'), 3); assert.equal(count(2, 'k'), 3); assert.equal(result.measures[1].notes.length, 6);
});
// 原圖第 3 小節實際有 8 個紅色音符（間隔 24px = 八分音符）；任務簡述寫 7 個與原圖不符。
test('第 3 小節：8 個 d、0 個 k', () => {
  assert.equal(count(3, 'd'), 8); assert.equal(count(3, 'k'), 0); assert.equal(result.measures[2].notes.length, 8);
});
test('第 4 小節沒有音符', () => { assert.equal(result.measures[3].notes.length, 0); });
test('第 18 小節恰有 1 個 K', () => { assert.equal(count(18, 'K'), 1); });

test('連打 m0 為第 28 小節、氣球 m0 為第 55 小節且 count 為 null', () => {
  assert.ok(result.spans.some((s) => s.type === 'roll' && s.m0 === 27));
  const b = result.spans.find((s) => s.type === 'balloon' && s.m0 === 54);
  assert.ok(b); assert.equal(b.count, null);
  assert.ok(result.spans.some((s) => s.type === 'bigroll'));
});

// 第 87 小節是重疊最嚴重的一小節（連續 16 個音符，每個只露出半個圓）。
// 原圖第 99 小節實際是 12 個音符（間隔 16px），任務簡述寫 ≥ 16 與原圖不符。
test('重疊不得靜默少算：第 87 小節 16 個音符、第 99 小節 12 個', () => {
  assert.equal(result.measures[86].notes.length, 16);
  assert.equal(result.measures[98].notes.length, 12);
  assert.ok(result.measures[86].notes.every((n) => n.type === 'd'));
});
test('第 91 小節：ddd kkk ddd kkk', () => {
  assert.equal(result.measures[90].notes.map((n) => n.type).join(''), 'dddkkkdddkkk');
});

test('已知長條的位置', () => {
  const key = (s) => `${s.type} ${s.m0}:${s.t0}-${s.m1}:${s.t1}`;
  const got = result.spans.map(key);
  for (const k of ['roll 27:120-28:42', 'roll 29:0-29:138', 'bigroll 34:144-35:144', 'balloon 54:0-57:0',
    'roll 94:0-94:162', 'roll 108:0-108:138', 'bigroll 139:0-139:96']) assert.ok(got.includes(k), `${k} ∉ ${got}`);
  assert.equal(result.spans.length, 7);
});

test('GOGO 與拍數帶入', () => {
  assert.equal(result.measures[86].gogo, true);
  assert.equal(result.measures[0].gogo, false);
  assert.ok(result.measures.every((m) => m.beats === 4));
  assert.equal(result.boxes.length, 158); assert.equal(result.measures.length, 158);
});

test('所有音符落在小節內且不重複', () => {
  result.measures.forEach((m, i) => {
    const seen = new Set();
    for (const n of m.notes) {
      assert.ok(n.t >= 0 && n.t < m.beats * 48, `m${i + 1}`);
      assert.ok(!seen.has(n.t), `m${i + 1} 重複`); seen.add(n.t);
    }
  });
});

test('quantizeMeasure：四分音符', () => {
  assert.deepEqual(quantizeMeasure([0, 0.25, 0.5, 0.75], 4), { grid: 4, ticks: [0, 48, 96, 144], maxErr: 0 });
});
test('quantizeMeasure：三連音選 grid 6', () => {
  const q = quantizeMeasure([0, 1 / 12, 2 / 12], 4);
  assert.equal(q.grid, 6); assert.deepEqual(q.ticks, [0, 16, 32]);
});
test('quantizeMeasure：都不符時取誤差最小者並回報 maxErr > 0.25', () => {
  const bad = quantizeMeasure([0.1, 0.37, 0.61], 4);
  assert.ok(bad.maxErr > 0.25); assert.ok([4, 6, 8, 12].includes(bad.grid));
});
test('clampToMeasure：等於小節長度時夾到最後一格', () => {
  assert.deepEqual(clampToMeasure(192, 4, 4), { t: 180, clamped: true });
  assert.deepEqual(clampToMeasure(180, 4, 4), { t: 180, clamped: false });
  assert.deepEqual(clampToMeasure(144, 3, 8), { t: 138, clamped: true });
});
test('接近小節尾端的位置會被夾住', () => {
  const q = quantizeMeasure([0.99], 4);
  assert.equal(q.ticks[0], 192);
  assert.equal(clampToMeasure(q.ticks[0], 4, q.grid).clamped, true);
});

test('進度回報並讓出主執行緒', async () => {
  const seen = [];
  await recognize(img, (p) => seen.push(p));
  assert.equal(seen.length, 41); assert.equal(seen.at(-1), 1);
});

test('開發種子是有效的譜面', () => {
  const seed = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/dev-seed.json', import.meta.url)), 'utf8'));
  assert.deepEqual(validateChart(seed), []);
  assert.equal(seed.measures.length, 158); assert.equal(seed.source, null);
  assert.equal(seed.title, 'Extreme End(裏譜面)');
});

// ---- 合成圖：只含軌道、小節線與指定色塊（仿範例圖尺寸：軌道高 32、填色高 14）----
const RGB = { don: [255, 66, 66], roll: [255, 239, 67] };
function synthChart(rowsOfWidths, fills) {
  const margin = 24, H = 70 * rowsOfWidths.length;
  const W = margin * 2 + Math.max(...rowsOfWidths.map((r) => r.reduce((a, b) => a + b, 0)));
  const data = new Uint8ClampedArray(W * H * 4);
  const set = (x, y, c) => { const i = (y * W + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, [204, 204, 204]);
  rowsOfWidths.forEach((widths, r) => {
    const y0 = 20 + 70 * r, y1 = 51 + 70 * r;
    for (let x = 0; x < W; x++) for (let y = y0; y <= y1; y++) {
      const d = Math.min(y - y0, y1 - y);
      set(x, y, d < 2 ? [0, 0, 0] : d < 4 ? [255, 255, 255] : [128, 128, 128]);
    }
    let x = margin; const bars = [x];
    for (const w of widths) { x += w; bars.push(x); }
    for (const b of bars) for (let y = y0 + 2; y <= y1 - 2; y++) { set(b - 1, y, [255, 255, 255]); set(b, y, [255, 255, 255]); }
  });
  for (const { row, xa, xb, color } of fills) {
    const yc = 20 + 70 * row + 16;
    for (let x = Math.max(0, xa); x < Math.min(W, xb); x++) for (let y = yc - 7; y < yc + 7; y++) set(x, y, RGB[color]);
  }
  return { width: W, height: H, data };
}

test('合成圖：連成一團拆不開的音符不得丟失，且標 overlap', async () => {
  // 第 1 小節中段一塊 40px 寬的咚色（單一音符只有 14px），拆成 5 個
  const img2 = synthChart([[192, 192]], [{ row: 0, xa: 34, xb: 74, color: 'don' }]);
  const r = await recognize(img2);
  assert.equal(r.measures[0].notes.length, 5);
  assert.ok(r.flags[0].includes('overlap'));
  assert.ok(r.measures[0].notes.every((n) => n.type === 'd'));
  assert.equal(new Set(r.measures[0].notes.map((n) => n.t)).size, 5);
});

test('findNotes：寬度超過一顆音符標 overlap，未超過不標', () => {
  const img2 = synthChart([[192, 192]], [{ row: 0, xa: 34, xb: 74, color: 'don' }, { row: 0, xa: 150, xb: 164, color: 'don' }]);
  const box = { row: 0, x0: 24, x1: 216, y0: 20, y1: 51 };
  const ns = findNotes(img2, box);
  assert.equal(ns.length, 6);
  assert.equal(ns.filter((n) => n.overlap).length, 5);
  assert.equal(ns.filter((n) => !n.overlap).length, 1);
});

test('freeTick：相鄰格都被佔用時找最近的空格；整個小節滿了也不丟', () => {
  assert.equal(freeTick(48, new Set([48, 36, 60]), 192, 12), 72);
  const all = new Set(); for (let t = 0; t < 192; t += 12) all.add(t);
  const t = freeTick(48, all, 192, 12);
  assert.ok(t !== null && !all.has(t) && t >= 0 && t < 192);
});

test('合成圖：跨行連打（第 1 行末小節 → 第 2 行首小節）', async () => {
  // 行 1：小節 0、1；行 2：小節 2、3。起點在小節 1 第 2 拍（x = 216+96），一路畫到軌道盡頭；
  // 第 2 行從軌道起點（含圓頭外側）畫到小節 2 第 1 拍後 7px。
  const img2 = synthChart([[192, 192], [192, 192]], [
    { row: 0, xa: 216 + 96 - 7, xb: 24 + 384 + 20, color: 'roll' },
    { row: 1, xa: 0, xb: 24 + 48 + 7, color: 'roll' },
  ]);
  const r = await recognize(img2);
  assert.equal(r.spans.length, 1);
  assert.deepEqual(r.spans[0], { type: 'roll', m0: 1, t0: 96, m1: 2, t1: 48 });
});

test('合成圖：跨行連打沒有接續時，終點收在該行最後一小節尾端', async () => {
  const img2 = synthChart([[192, 192], [192, 192]], [{ row: 0, xa: 216 + 96 - 7, xb: 24 + 384 + 20, color: 'roll' }]);
  const r = await recognize(img2);
  assert.equal(r.spans.length, 1);
  assert.deepEqual(r.spans[0], { type: 'roll', m0: 1, t0: 96, m1: 2, t1: 0 });
});

test('gridsFor：BPM 減半放寬到 24；同 BPM 或更快維持 12；缺 BPM 用預設', () => {
  assert.deepEqual(gridsFor(166.5, 333), [4, 6, 8, 12, 16, 24]);
  assert.deepEqual(gridsFor(333, 333), [4, 6, 8, 12]);
  assert.deepEqual(gridsFor(400, 333), [4, 6, 8, 12]);
  assert.deepEqual(gridsFor(250, 333), [4, 6, 8, 12]);   // 12×333/250＝15.98，不到 16
  assert.deepEqual(gridsFor(240, 360), [4, 6, 8, 12, 16]); // 12×1.5＝18
  assert.deepEqual(gridsFor(undefined, 333), [4, 6, 8, 12]);
  assert.deepEqual(gridsFor(166.5, undefined), [4, 6, 8, 12]);
});

test('quantizeMeasure：2 拍小節混合 1/12 與 1/8 拍，給 24 格時位置正確', () => {
  const xs = [0, 8, 48, 56, 72, 80, 96, 132, 156, 168].map((p) => p / 192);
  const q = quantizeMeasure(xs, 2, [4, 6, 8, 12, 16, 24]);
  assert.equal(q.grid, 24);
  assert.deepEqual(q.ticks, [0, 4, 24, 28, 36, 40, 48, 66, 78, 84]);
  assert.equal(quantizeMeasure(xs, 2).grid, 8); // 預設格子維持舊行為
});

test('事件：第 1 小節 BPM300、HS0.75', () => {
  assert.deepEqual(result.events[0], { m: 0, t: 0, bpm: 300, hs: 0.75 });
});

test('quantizeMeasure：放寬格子時，十六分的兩顆兩顆選 16 格，不會被 12 格搶走', () => {
  const xs = [0, 1.02 / 16, 4 / 16, 5.02 / 16].map((b) => b / 2); // 2 拍小節
  const q = quantizeMeasure(xs, 2, [4, 6, 8, 12, 16, 24]);
  assert.equal(q.grid, 16);
  assert.deepEqual(q.ticks, [0, 3, 12, 15]);
  // 一般格子（沒放寬）維持舊行為：誤差剛好 0.25 仍算通過
  assert.equal(quantizeMeasure([0, 1 / 16], 1).grid, 4);
});

test('snapToGrid：依選好的格子對齊並夾在小節內', () => {
  assert.equal(snapToGrid(0.51, 4, 12), 96);
  assert.equal(snapToGrid(0.999, 4, 4), 180);
  assert.equal(snapToGrid(0, 2, 24), 0);
});

test('mergeEvents：同一位置合併；同欄位數值衝突就捨棄該欄並回報小節', () => {
  const r = mergeEvents([
    { m: 0, t: 0, hs: 1 }, { m: 0, t: 0, bpm: 200 },
    { m: 3, t: 48, bpm: 150 }, { m: 3, t: 48, bpm: 160, hs: 2 },
    { m: 1, t: 0, hs: 0.5 },
  ]);
  assert.deepEqual(r.events, [{ m: 0, t: 0, hs: 1, bpm: 200 }, { m: 1, t: 0, hs: 0.5 }, { m: 3, t: 48, hs: 2 }]);
  assert.deepEqual(r.conflicts, [3]);
});
