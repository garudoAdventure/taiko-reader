// 第五張範例圖：疾風怒濤（裏譜面）見た目重視。第 13、14 小節 BPM 漸慢、HS 放大，拍線畫成淺灰、間距隨之拉長。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './helpers/png.js';
import { recognize } from '../src/recognize/index.js';

const img = decodePNG(readFileSync(fileURLToPath(new URL('../samples/spdoto_x_mitame.png', import.meta.url))));
const result = await recognize(img);
const M = (n) => result.measures[n - 1];
const seq = (n) => M(n).notes.map((x) => x.type + x.t).join(' ');

test('共 131 個小節；第 13–14 小節依淺灰拍線間距 BPM 漸慢、HS 等比放大，第 15 小節恢復，第 16 小節 BPM272', () => {
  assert.equal(result.measures.length, 131);
  assert.deepEqual(result.events, [
    { m: 0, t: 0, bpm: 136 },
    { m: 12, t: 0, bpm: 108.8, hs: 1.25 }, { m: 12, t: 72, bpm: 90.7, hs: 1.5 },
    { m: 13, t: 0, bpm: 116.6, hs: 1.17 }, { m: 13, t: 48, bpm: 108.8, hs: 1.25 }, { m: 13, t: 72, bpm: 90.7, hs: 1.5 },
    { m: 13, t: 96, bpm: 81.6, hs: 1.67 }, { m: 13, t: 120, bpm: 59.3, hs: 2.29 },
    { m: 14, t: 0, bpm: 136, hs: 1 },
    { m: 15, t: 0, bpm: 272 },
  ]);
});

test('第 12 小節：前一拍 32 分、後一拍 6 連音（每拍 24 格）', () => {
  assert.equal(M(12).beats, 2);
  assert.equal(M(12).grid, 24);
  assert.equal(seq(12), 'd0 d6 d12 k18 d24 d30 d36 d42 d48 d56 d64 k72 k80 k88');
});

test('第 13 小節：淺灰拍線切出 2 拍，32 分四紅四藍', () => {
  assert.equal(M(13).beats, 2);
  assert.equal(seq(13), 'd0 d6 d12 d18 k24 k30 k36 k42 d48 d54 d60 d66 k72 k78 k84 k90');
});

test('第 14 小節：3 拍 32 分紅藍交替，沒有多出來的音符', () => {
  assert.equal(M(14).beats, 3);
  assert.equal(M(14).grid, 8);
  assert.equal(M(14).notes.length, 24);
  M(14).notes.forEach((n, i) => {
    assert.equal(n.t, i * 6);
    assert.equal(n.type, i % 2 ? 'k' : 'd');
  });
});

test('第 12–14 小節沒有 offgrid 旗標', () => {
  for (const m of [11, 12, 13]) assert.ok(!(result.flags[m] || []).includes('offgrid'), `m${m + 1}`);
});
