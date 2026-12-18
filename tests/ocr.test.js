import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkRows, buildOcrPrompt, parseOcr, mergeOcr, readText } from '../src/recognize/ocr.js';
import { createChart, validateChart } from '../src/model/chart.js';

const rows40 = Array.from({ length: 40 }, (_, i) => ({ row: i, x0: 0, x1: 100, y0: i * 100 + 40, y1: i * 100 + 100 }));

function draft() {
  const c = createChart();
  c.measures = Array.from({ length: 60 }, () => ({ beats: 4, grid: 4, gogo: false, notes: [] }));
  c.spans = [{ type: 'balloon', m0: 54, t0: 0, m1: 54, t1: 24, count: null }, { type: 'roll', m0: 3, t0: 0, m1: 3, t1: 24 }];
  return c;
}

test('chunkRows：40 行切 5 段，小節連續，y 範圍涵蓋上方標示', () => {
  const ch = chunkRows(rows40);
  assert.equal(ch.length, 5);
  assert.equal(ch[0].y0, 0);
  assert.deepEqual([ch[0].mFirst, ch[0].mLast], [1, 8]);
  ch.slice(1).forEach((c, i) => {
    assert.equal(c.mFirst, ch[i].mLast + 1);
    assert.equal(c.y0, ch[i].y1);
  });
  assert.equal(ch[4].mLast, 40);
  assert.equal(ch[0].y1, 7 * 100 + 100);
});

test('chunkRows：一行多個小節', () => {
  const b = [0, 0, 0, 1, 1, 1].map((row, i) => ({ row, y0: row * 100 + 30, y1: row * 100 + 90 }));
  const ch = chunkRows(b, 1);
  assert.deepEqual(ch.map((c) => [c.mFirst, c.mLast]), [[1, 3], [4, 6]]);
  assert.equal(ch[1].y0, 90);
});

test('buildOcrPrompt：只有第一段要歌名', () => {
  const c = { y0: 0, y1: 1, mFirst: 1, mLast: 8 };
  assert.match(buildOcrPrompt(c, true), /歌名/);
  assert.match(buildOcrPrompt(c, true), /第 1 到第 8 小節/);
  assert.doesNotMatch(buildOcrPrompt(c, false), /請一併讀出歌名/);
  assert.match(buildOcrPrompt(c, false), /JSON/);
});

test('parseOcr：接受 ".5"、去掉超出範圍與非數字', () => {
  const r = parseOcr({ labels: [{ measure: 31, hs: '.5' }, { measure: 999, hs: 1 }, { measure: 32, hs: 'abc' }] }, 31, 40);
  assert.deepEqual(r.labels, [{ measure: 31, hs: 0.5 }]);
  assert.deepEqual(parseOcr(null, 1, 8), { labels: [], balloons: [] });
  const b = parseOcr({ labels: [{ measure: 1, hs: '0.75', bpm: 300 }], balloons: [{ measure: 55, count: 30 }, { measure: 5, count: 0 }], title: ' 曲 ', level: 10 }, 1, 60);
  assert.deepEqual(b.labels, [{ measure: 1, hs: 0.75, bpm: 300 }]);
  assert.deepEqual(b.balloons, [{ measure: 55, count: 30 }]);
  assert.equal(b.title, '曲');
  assert.equal(b.level, 10);
});

test('mergeOcr：events、氣球、不改動原稿', () => {
  const d = draft();
  const out = mergeOcr(d, [
    { labels: [{ measure: 1, hs: 0.75, bpm: 300 }], balloons: [{ measure: 55, count: 30 }] },
    { labels: [{ measure: 7, hs: 1 }], balloons: [] },
  ]);
  assert.deepEqual(out.events, [{ m: 0, t: 0, hs: 0.75, bpm: 300 }, { m: 6, t: 0, hs: 1 }]);
  assert.equal(out.spans[0].count, 30);
  assert.equal(d.spans[0].count, null);
  assert.deepEqual(validateChart(out), []);
});

test('mergeOcr：同一小節的 hs、bpm 合併', () => {
  const out = mergeOcr(draft(), [{ labels: [{ measure: 1, bpm: 300 }, { measure: 1, hs: 0.75 }] }]);
  assert.deepEqual(out.events, [{ m: 0, t: 0, bpm: 300, hs: 0.75 }]);
});

test('mergeOcr：兩段給不同值 → label 旗標，保留既有旗標不重複', () => {
  const d = draft();
  d.flags = { 30: ['offgrid', 'label'] };
  const out = mergeOcr(d, [
    { labels: [{ measure: 1, bpm: 300 }, { measure: 31, hs: 0.5 }] },
    { labels: [{ measure: 31, hs: 0.8 }] },
  ]);
  assert.deepEqual(out.flags[30], ['offgrid', 'label']);
  const out2 = mergeOcr(draft(), [{ labels: [{ measure: 31, hs: 0.5 }] }, { labels: [{ measure: 31, hs: 0.8 }] }]);
  assert.ok(out2.flags[30].includes('label'));
});

test('mergeOcr：沒有 BPM → nobpm 且 validateChart 報錯', () => {
  const out = mergeOcr(draft(), [{ labels: [{ measure: 7, hs: 1 }] }]);
  assert.ok(out.flags[0].includes('nobpm'));
  assert.deepEqual(out.events[0], { m: 0, t: 0, hs: 1 });
  assert.ok(validateChart(out).length > 0);
  const out2 = mergeOcr(draft(), []);
  assert.deepEqual(out2.events, [{ m: 0, t: 0, hs: 1 }]);
});

test('readText：sample 為 null 或拒絕 → null', async () => {
  assert.equal(await readText(null, {}, rows40), null);
  const sample = { json: async () => { throw { code: 'rate_limited', message: 'x' }; } };
  const canvas = { width: 10, height: 10 };
  globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; }
    getContext() { return { drawImage() {} }; } async convertToBlob() { return { png: true }; } };
  try {
    assert.equal(await readText(sample, canvas, rows40), null);
    const calls = [];
    const ok = { json: async (p, o) => { calls.push([p, o]); return { labels: [{ measure: 1, bpm: 120 }] }; } };
    const res = await readText(ok, canvas, rows40);
    assert.equal(res.length, 5);
    assert.equal(calls.length, 5);
    assert.equal(calls[0][1].modelTier, 'default');
    assert.deepEqual(res[1].labels, []);
  } finally { delete globalThis.OffscreenCanvas; }
});

function withFakeCanvas(fn) {
  return async () => {
    globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; }
      getContext() { return { drawImage() {} }; } async convertToBlob() { return { png: true }; } };
    const warn = console.warn; const warnings = [];
    console.warn = (...a) => warnings.push(a.join(' '));
    try { await fn(warnings); } finally { delete globalThis.OffscreenCanvas; console.warn = warn; }
  };
}
const canvas10 = { width: 10, height: 10 };

test('F4：某一段失敗時保留成功的段落，失敗的段落標記 label 並警告錯誤碼', withFakeCanvas(async (warnings) => {
  let n = 0;
  const sample = { json: async () => { n++; if (n === 2) throw { code: 'rate_limited', message: 'x' }; return { labels: [{ measure: n === 1 ? 1 : 9, bpm: 120 }] }; } };
  const res = await readText(sample, canvas10, rows40);
  assert.equal(res.length, 5);
  assert.equal(res.filter((r) => !r.failed).length, 4);
  assert.deepEqual(res[1].failed, { mFirst: 9, mLast: 16 });
  assert.ok(warnings.some((w) => w.includes('rate_limited')));
  const out = mergeOcr(draft(), res);
  assert.equal(out.events[0].bpm, 120);
  for (let m = 8; m <= 15; m++) assert.ok(out.flags[m].includes('label'), `第 ${m + 1} 小節應標記`);
  assert.ok(!out.flags[16]);
}));

test('F4：全部失敗才回傳 null；不同意時不再逐段詢問', withFakeCanvas(async () => {
  let calls = 0;
  const sample = { json: async () => { calls++; throw { code: 'not_granted', message: 'no' }; } };
  assert.equal(await readText(sample, canvas10, rows40), null);
  assert.equal(calls, 1);
}));

test('F4：signal 傳給 sample.json，中止後停止呼叫', withFakeCanvas(async () => {
  const ac = new AbortController(); const seen = []; let calls = 0;
  const sample = { json: async (p, o) => { calls++; seen.push(o.signal); if (calls === 2) ac.abort(); return { labels: [] }; } };
  assert.equal(await readText(sample, canvas10, rows40, { signal: ac.signal }), null);
  assert.equal(calls, 2);
  assert.ok(seen.every((s) => s === ac.signal));
}));
