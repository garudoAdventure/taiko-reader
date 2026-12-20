// 第二張範例圖：はたラク2000（HS／BPM 變化多、有短行、小節開頭常壓著音符）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './helpers/png.js';
import { recognize } from '../src/recognize/index.js';
import { findRows } from '../src/recognize/layout.js';

const img = decodePNG(readFileSync(fileURLToPath(new URL('../samples/hataraku2000.png', import.meta.url))));
const result = await recognize(img);
const M = (n) => result.measures[n - 1];

test('只有一個小節的短行（第 34 小節）也找得到', () => {
  assert.equal(findRows(img).length, 27);
});

test('小節線被音符蓋住時不會把寬小節切開：共 74 個小節', () => {
  assert.equal(result.measures.length, 74);
});

test('寬小節照寬度算拍數：第 19 小節 6 拍、第 27 小節 8 拍、第 18 小節 4.5 拍', () => {
  assert.equal(M(19).beats, 6);
  assert.equal(M(27).beats, 8);
  assert.equal(M(18).beats, 4.5);
});

test('第 34 小節：開頭一條連打，後面一個大咔', () => {
  const roll = result.spans.find((s) => s.type === 'roll');
  assert.ok(roll);
  assert.equal(roll.m0, 33);
  assert.equal(roll.t0, 0);
  assert.equal(roll.m1, 33);
  assert.deepEqual(M(34).notes, [{ t: 192, type: 'K' }]);
});

test('第 43 小節：氣球', () => {
  const b = result.spans.find((s) => s.type === 'balloon');
  assert.ok(b);
  assert.equal(b.m0, 42);
  assert.equal(b.count, null);
});

test('第 8 小節最後是大咚＋大咔；第 28 小節是 GOGO', () => {
  assert.deepEqual(M(8).notes.slice(-2), [{ t: 120, type: 'D' }, { t: 144, type: 'K' }]);
  assert.equal(M(28).gogo, true);
  assert.equal(M(35).gogo, false);
});
