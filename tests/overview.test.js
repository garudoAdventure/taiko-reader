import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTimeline } from '../src/model/timing.js';
import { overviewGeom, drawOverviewBase, drawOverviewBox } from '../src/ui/overview.js';

const seed = JSON.parse(readFileSync(new URL('./fixtures/dev-seed.json', import.meta.url), 'utf8'));
const colors = { bg: '#cfcfcf', lane: '#5d5d5d', don: '#e8432f', ka: '#3fb6d6', roll: '#f3d23a', balloon: '#f5a623', gogo: '#f6c3c3', acc: '#d8352a', ink: '#1b1b1d' };

function fakeCtx() {
  const calls = [], texts = [];
  return new Proxy({}, {
    get(t, k) {
      if (k === 'calls') return calls;
      if (k === 'texts') return texts;
      if (k === 'measureText') return () => ({ width: 20 });
      if (k in t) return t[k];
      return (...a) => { calls.push(k); if (k === 'fillText') texts.push(String(a[0])); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
const draw = (W, over = {}) => {
  const ctx = fakeCtx();
  drawOverviewBase(ctx, { chart: seed, tl: buildTimeline(seed), marks: [], view: { mode: 'game', ppb: 90 }, W, colors, ...over });
  return ctx;
};
const G = () => overviewGeom({ W: 1016, total: 10000, viewW: 1000 });

test('座標換算', () => {
  const g = G();
  assert.equal(g.ow, 1000); assert.equal(g.toX(0), 8); assert.equal(g.toX(10000), 1008); assert.equal(g.boxW, 100);
});

test('紅框位置夾在兩端', () => {
  const g = G();
  assert.equal(g.boxLeft(-500), 0); assert.equal(g.boxLeft(20000), 900); assert.equal(g.boxLeft(5000), 500);
});

test('winLeftAt 反推並夾住', () => {
  const g = G();
  assert.equal(g.winLeftAt(500), 5000); assert.equal(g.winLeftAt(-10), 0); assert.equal(g.winLeftAt(2000), 9000);
});

test('短譜面紅框佔滿且不能拖', () => {
  const g = overviewGeom({ W: 416, total: 300, viewW: 1000 });
  assert.equal(g.boxW, 400); assert.equal(g.boxLeft(123), 0); assert.equal(g.winLeftAt(50), 0);
});

test('total ≤ 0 不產生 NaN', () => {
  const g = overviewGeom({ W: 416, total: 0, viewW: 1000 });
  assert.equal(g.boxW, 400); assert.equal(g.boxLeft(5), 0); assert.equal(g.winLeftAt(5), 0); assert.equal(g.toX(5), 8);
});

test('空譜面不丟例外', () => {
  assert.doesNotThrow(() => drawOverviewBase(fakeCtx(), { chart: { measures: [] }, tl: buildTimeline({ measures: [] }), marks: [], view: { mode: 'game', ppb: 90 }, W: 400, colors }));
});

test('號碼間隔', () => {
  const n = seed.measures.length; // 158 小節，足夠
  assert.ok(n >= 11);
  const wide = draw(1100).texts, narrow = draw(390).texts;
  for (const t of ['1', '11', String(n)]) assert.ok(wide.includes(t), `寬缺 ${t}`);
  assert.ok(narrow.includes('1') && narrow.includes('21') && narrow.includes(String(n)));
  assert.ok(!narrow.includes('11'));
});

test('GOGO 與音符會畫', () => {
  const ctx = draw(1100);
  assert.ok(ctx.calls.includes('arc')); assert.ok(ctx.calls.includes('fillRect'));
});

test('範圍標記與紅框可畫', () => {
  const ctx = draw(1100, { marks: [{ kind: 'range', m0: 2, m1: 5, color: '#9b7bff' }] });
  assert.ok(ctx.calls.includes('fillRect'));
  const c2 = fakeCtx();
  drawOverviewBox(c2, { geom: G(), winLeft: 5000, colors });
  assert.ok(c2.calls.includes('strokeRect'));
});
