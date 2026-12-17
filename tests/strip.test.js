import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTimeline } from '../src/model/timing.js';
import { drawRange } from '../src/ui/strip.js';

const seed = JSON.parse(readFileSync(new URL('./fixtures/dev-seed.json', import.meta.url), 'utf8'));

function fakeCtx(noRound = false) {
  const calls = [], texts = [];
  const ctx = new Proxy({}, {
    get(t, k) {
      if (noRound && k === 'roundRect') return undefined;
      if (k === 'calls') return calls;
      if (k === 'texts') return texts;
      if (k === 'measureText') return () => ({ width: 20 });
      if (k in t) return t[k];
      return (...a) => { calls.push(k); if (k === 'fillText') texts.push(String(a[0])); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return ctx;
}
const run = (over = {}) => {
  const ctx = fakeCtx(), tl = buildTimeline(seed);
  drawRange(ctx, { chart: seed, tl, marks: [], view: { mode: 'game', ppb: 40 }, m0: 0, m1: 5, originX: 16, height: 116, ...over });
  return ctx;
};

test('game / even 都能畫，並畫出小節號碼', () => {
  for (const mode of ['game', 'even']) {
    const ctx = run({ view: { mode, ppb: 40 } });
    for (const n of ['1', '3', '6']) assert.ok(ctx.texts.includes(n), `${mode} 缺小節號 ${n}`);
    assert.ok(ctx.calls.includes('arc'));
  }
});

test('ppb 0、空 marks、反向／超出範圍的小節都不拋錯', () => {
  assert.equal(run({ view: { mode: 'game', ppb: 0 } }).calls.length, 0);
  assert.ok(run({ marks: [] }).calls.length > 0);
  assert.doesNotThrow(() => run({ m0: 150, m1: 400 }));
  assert.doesNotThrow(() => run({ m0: 5, m1: 2 }));
  assert.doesNotThrow(() => run({ m0: -5, m1: 1 }));
});

test('不合法的標記不崩潰，合法的會畫出', () => {
  const marks = [
    { kind: 'range', m0: 2, m1: 9999, color: '#9b7bff', text: '超出', practice: true, status: 'doing' },
    { kind: 'range', m0: 4, m1: 1, color: '#ff8a00', text: '反向', practice: false, status: 'todo' },
    { kind: 'range', m0: 9999, m1: 10000, color: '#ff8a00', text: '遠方' },
    { kind: 'hands', m: 9999, map: { 0: 'L' } },
    { kind: 'mnote', m: 9999, text: 'x' },
    { kind: 'hands', m: 1, map: { 96: 'R' } },
    { kind: 'mnote', m: 2, text: 'ok' },
  ];
  const ctx = run({ marks });
  assert.ok(ctx.texts.includes('超出') && ctx.texts.includes('練習中'));
  assert.ok(!ctx.texts.includes('反向') && !ctx.texts.includes('遠方'));
  assert.ok(ctx.texts.includes('R') && ctx.texts.includes('註'));
});

test('沒有 roundRect 時走備援路徑', () => {
  const ctx = fakeCtx(true);
  const tl = buildTimeline(seed);
  assert.doesNotThrow(() => drawRange(ctx, { chart: seed, tl, marks: [{ kind: 'mnote', m: 0, text: 'x' }], view: { mode: 'game', ppb: 40 }, m0: 30, m1: 45, originX: 0 }));
  assert.ok(ctx.calls.includes('arcTo') && !ctx.calls.includes('roundRect'));
});
