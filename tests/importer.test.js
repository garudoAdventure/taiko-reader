import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupMeasures, cropRect, suspiciousList, stepSuspicious } from '../src/ui/importer.js';

const box = (row, x0, x1) => ({ row, x0, x1, y0: 100 + row * 200, y1: 150 + row * 200 });

test('groupMeasures：每組最多 4 小節，換列就分組', () => {
  const boxes = [box(0, 0, 10), box(0, 10, 20), box(0, 20, 30), box(0, 30, 40), box(0, 40, 50), box(1, 0, 10), box(1, 10, 20)];
  assert.deepEqual(groupMeasures(boxes, 4), [
    { m0: 0, m1: 3, row: 0 }, { m0: 4, m1: 4, row: 0 }, { m0: 5, m1: 6, row: 1 },
  ]);
  assert.deepEqual(groupMeasures([], 4), []);
});

test('cropRect：涵蓋組內 x 範圍、軌道上下加邊界，並夾在圖片內', () => {
  const boxes = [box(0, 20, 120), box(0, 120, 220)];
  const r = cropRect(boxes, { m0: 0, m1: 1 }, 816, 2672);
  assert.deepEqual(r, { sx: 20, sy: 100 - 36, sw: 200, sh: 50 + 36 + 14 });
  const top = cropRect([{ row: 0, x0: 0, x1: 900, y0: 10, y1: 60 }], { m0: 0, m1: 0 }, 816, 70);
  assert.equal(top.sy, 0); assert.equal(top.sw, 816); assert.equal(top.sy + top.sh, 70);
});

test('suspiciousList：有旗標且在範圍內的小節，由小到大', () => {
  assert.deepEqual(suspiciousList({ 5: ['offgrid'], 0: ['nobpm'], 2: [], 9: ['label'] }, 8), [0, 5]);
  assert.deepEqual(suspiciousList({}, 8), []);
});

test('stepSuspicious：下一個／上一個，會繞回；沒有可疑時回傳 null', () => {
  const l = [1, 4, 9];
  assert.equal(stepSuspicious(l, -1, 1), 1);
  assert.equal(stepSuspicious(l, 1, 1), 4);
  assert.equal(stepSuspicious(l, 3, 1), 4);
  assert.equal(stepSuspicious(l, 9, 1), 1);
  assert.equal(stepSuspicious(l, 1, -1), 9);
  assert.equal(stepSuspicious(l, -1, -1), 9);
  assert.equal(stepSuspicious([], 0, 1), null);
});

import { measureSlots } from '../src/ui/importer.js';
import { STRIP } from '../src/ui/geometry.js';

test('measureSlots：第一小節從 STRIP.pad 開始、相鄰小節緊貼、寬度 ∝ 拍數', () => {
  const ms = [{ beats: 4 }, { beats: 4 }, { beats: 3 }, { beats: 4 }];
  const s = measureSlots(ms, { m0: 0, m1: 2 }, 40);
  assert.deepEqual(s, [
    { m: 0, x: STRIP.pad, w: 160 }, { m: 1, x: STRIP.pad + 160, w: 160 }, { m: 2, x: STRIP.pad + 320, w: 120 },
  ]);
  for (let i = 1; i < s.length; i++) assert.equal(s[i].x, s[i - 1].x + s[i - 1].w);
  assert.deepEqual(measureSlots(ms, { m0: 3, m1: 3 }, 40), [{ m: 3, x: STRIP.pad, w: 160 }]);
  assert.deepEqual(measureSlots(ms, { m0: 2, m1: 3 }, 40)[0], { m: 2, x: STRIP.pad, w: 120 });
});

import { measureAtX } from '../src/ui/importer.js';
test('measureAtX：依 x 找小節，超出範圍取最近的', () => {
  const s = measureSlots([{ beats: 4 }, { beats: 4 }, { beats: 2 }], { m0: 0, m1: 2 }, 10);
  assert.equal(measureAtX(s, STRIP.pad + 5), 0);
  assert.equal(measureAtX(s, STRIP.pad + 40), 1);
  assert.equal(measureAtX(s, STRIP.pad + 85), 2);
  assert.equal(measureAtX(s, 0), 0);
  assert.equal(measureAtX(s, 9999), 2);
  assert.equal(measureAtX([], 5), null);
});
