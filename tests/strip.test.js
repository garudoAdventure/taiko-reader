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
  assert.ok(ctx.texts.includes('超出') && ctx.texts.includes('穩定'));
  assert.ok(!ctx.texts.includes('反向') && !ctx.texts.includes('遠方'));
  assert.ok(ctx.texts.includes('R') && ctx.texts.includes('註'));
});

test('沒有 roundRect 時走備援路徑', () => {
  const ctx = fakeCtx(true);
  const tl = buildTimeline(seed);
  assert.doesNotThrow(() => drawRange(ctx, { chart: seed, tl, marks: [{ kind: 'mnote', m: 0, text: 'x' }], view: { mode: 'game', ppb: 40 }, m0: 30, m1: 45, originX: 0 }));
  assert.ok(ctx.calls.includes('arcTo') && !ctx.calls.includes('roundRect'));
});

test('I2：tick 0 與譜面結尾都能放在判定線下', async () => {
  const { stripLead, stripContentWidth, JUDGE_AT } = await import('../src/ui/strip.js');
  const { xAt } = await import('../src/model/timing.js');
  const { hitTest } = await import('../src/ui/geometry.js');
  const tl = buildTimeline(seed);
  for (const W of [320, 700, 844, 1280]) {
    const lead = stripLead(W), totalX = xAt(tl, tl.totalTicks, 'game', 40), width = stripContentWidth(W, totalX);
    const judgeX = JUDGE_AT * W;
    // scrollLeft = 內容座標 − 判定線位置；tick 0 的內容座標 = lead
    const scrollAt = (x) => lead + x - Math.round(judgeX);
    assert.equal(scrollAt(0), 0, 'tick 0 對到判定線時 scrollLeft 不能為負');
    const endScroll = scrollAt(totalX);
    assert.ok(endScroll >= 0 && endScroll <= width - W, `結尾可對到判定線 W=${W}`);
    assert.equal(width - W, endScroll, '可捲動範圍剛好到結尾');
  }
  // hitTest 以「內容座標 − lead」換成時間軸座標後仍能點到音符
  const W = 700, lead = stripLead(W);
  const m = seed.measures.findIndex((me) => me.notes.length), note = seed.measures[m].notes[0];
  const x = xAt(tl, tl.measureTick0[m] + note.t, 'game', 40), scroll = 123;
  const px = lead + x - scroll;
  const hit = hitTest(seed, tl, px + scroll - lead, 50, 'game', 40);
  assert.deepEqual([hit.kind, hit.m, hit.t], ['note', m, note.t]);
});

import { countAt } from '../src/ui/strip.js';
import { STRIP } from '../src/ui/geometry.js';
import { xAt } from '../src/model/timing.js';
const cnt = (over = {}) => ({ id: 'c1', songId: 's', kind: 'count', m0: 0, t0: 0, m1: 0, t1: 96, n: 7, ...over });
test('數字標記：畫出數字徽章', () => {
  assert.ok(run({ marks: [cnt()] }).texts.includes('7'));
});
test('數字標記：起點超出譜面時不畫也不出錯', () => {
  const ctx = run({ marks: [cnt({ m0: seed.measures.length + 5, m1: seed.measures.length + 5 })] });
  assert.ok(!ctx.texts.includes('7'));
});
test('countAt：點在括號那一列且在括號範圍內才算', () => {
  const tl = buildTimeline(seed), view = { mode: 'game', ppb: 40 }, k = cnt(), ox = 16;
  const mid = ox + xAt(tl, 48, view.mode, view.ppb), y = (STRIP.countRow[0] + STRIP.countRow[1]) / 2;
  assert.equal(countAt(tl, [k], view, ox, mid, y), k);
  assert.equal(countAt(tl, [k], view, ox, mid, 56), null);
  assert.equal(countAt(tl, [k], view, ox, ox + xAt(tl, 96, view.mode, view.ppb) + 20, y), null);
  assert.equal(countAt(tl, [{ ...k, kind: 'range' }], view, ox, mid, y), null);
});
test('紅藍點：每個點多畫一個圓', () => {
  const t = seed.measures[0].notes[0].t;
  const arcs = (ctx) => ctx.calls.filter((k) => k === 'arc').length;
  const base = arcs(run());
  const withDot = arcs(run({ marks: [{ id: 's-o0', songId: 's', kind: 'dots', m: 0, map: { [t]: 'd' } }] }));
  assert.equal(withDot, base + 1);
  // 雙色：底圓加半圓
  assert.equal(arcs(run({ marks: [{ id: 's-o0', songId: 's', kind: 'dots', m: 0, map: { [t]: 'dk' } }] })), base + 2);
});
