import { TPB } from '../model/chart.js';
import { absTick, tickAtX, xAt } from '../model/timing.js';
import { STRIP, stripHeight, hitTest, visibleMeasures } from './geometry.js';

const DEFAULT_COLORS = {
  bg: '#cfcfcf', lane: '#5d5d5d', lane2: '#4a4a4a', don: '#e8432f', ka: '#3fb6d6',
  roll: '#f3d23a', balloon: '#f5a623', gogo: '#f6c3c3', prac: '#ff8a00', acc: '#d8352a',
  ink: '#1b1b1d',
};
const STATUS_LABEL = { todo: '待練', doing: '練習中', done: '已熟練' };
const isBig = (type) => type === 'D' || type === 'K';
const laneMid = (STRIP.lane[0] + STRIP.lane[1]) / 2;
export const JUDGE_AT = 0.12; // 判定線位置（可視寬度比例）

// 長帶內容座標＝前導空白＋時間軸座標：前導 JUDGE_AT×W、尾端 (1−JUDGE_AT)×W，
// 讓 tick 0 與譜面結尾都能對到判定線。這是繪製、點擊、判定 tick、捲動共用的唯一來源
export function stripLead(W) { return Math.round(JUDGE_AT * W); }
export function stripContentWidth(W, timeWidth) { return stripLead(W) + timeWidth + (W - stripLead(W)); }
const FONT = 'system-ui, "Noto Sans TC", sans-serif';

export function readColors(el) {
  const cs = getComputedStyle(el), out = { ...DEFAULT_COLORS };
  for (const k of ['don', 'ka', 'roll', 'balloon', 'gogo', 'prac', 'acc']) {
    const v = cs.getPropertyValue(`--${k}`).trim();
    if (v) out[k] = v;
  }
  return out;
}

function rrect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') { ctx.roundRect(x, y, w, h, r); return; }
  r = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function withAlpha(hex, a) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function drawNote(ctx, x, type, c) {
  const big = isBig(type), r = big ? STRIP.bigR : STRIP.noteR;
  ctx.beginPath(); ctx.arc(x, laneMid, r, 0, Math.PI * 2);
  ctx.fillStyle = type === 'd' || type === 'D' ? c.don : c.ka; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = '#111'; ctx.beginPath(); ctx.arc(x, laneMid, r + 1, 0, Math.PI * 2); ctx.stroke();
}

// 純繪製：畫第 m0..m1 小節，x 以 originX 為時間軸原點；不含捲動狀態
export function drawRange(ctx, { chart, tl, marks = [], view, m0, m1, originX = 0, height = STRIP.height }) {
  const n = chart.measures.length;
  if (!n || !(view.ppb > 0)) return;
  const a = Math.max(0, m0), b = Math.min(n - 1, m1);
  if (a > b) return;
  const c = { ...DEFAULT_COLORS, ...(view.colors || {}) };
  const { mode, ppb } = view;
  const X = (m, t) => originX + xAt(tl, absTick(tl, m, t), mode, ppb);
  const mEnd = (m) => originX + xAt(tl, tl.measureTick0[m] + chart.measures[m].beats * TPB, mode, ppb);
  const [ly0, ly1] = STRIP.lane;
  const lh = ly1 - ly0;
  const x0 = X(a, 0), x1 = mEnd(b);

  // GOGO 底色與軌道
  for (let m = a; m <= b; m++) {
    const me = chart.measures[m], xs = X(m, 0), xe = mEnd(m);
    if (me.gogo) { ctx.fillStyle = c.gogo; ctx.fillRect(xs, STRIP.numberRow[1], xe - xs, height - STRIP.numberRow[1]); }
  }
  ctx.fillStyle = c.lane; ctx.fillRect(x0, ly0, x1 - x0, lh);
  ctx.fillStyle = c.lane2; ctx.fillRect(x0, ly0, x1 - x0, 3); ctx.fillRect(x0, ly1 - 3, x1 - x0, 3);

  // 範圍標記色塊（半透明）
  const ranges = marks.filter((k) => k.kind === 'range' && k.m1 >= a && k.m0 <= b && k.m0 <= k.m1 && k.m0 < n);
  for (const k of ranges) {
    const rs = Math.max(k.m0, 0), re = Math.min(k.m1, n - 1);
    const xs = X(rs, 0), xe = mEnd(re);
    ctx.fillStyle = withAlpha(k.color, 0.22); ctx.fillRect(xs, STRIP.numberRow[1], xe - xs, height - STRIP.numberRow[1]);
    ctx.fillStyle = k.color; ctx.fillRect(xs, height - 4, xe - xs, 4);
  }

  // 小節線、拍線、號碼
  ctx.textBaseline = 'middle';
  for (let m = a; m <= b; m++) {
    const me = chart.measures[m], xs = X(m, 0);
    ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let bt = 1; bt < me.beats; bt++) { const bx = Math.round(X(m, bt * TPB)) + 0.5; ctx.moveTo(bx, ly0 + 3); ctx.lineTo(bx, ly1 - 3); }
    ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(Math.round(xs), STRIP.numberRow[1]); ctx.lineTo(Math.round(xs), ly1 + 4); ctx.stroke();
    ctx.fillStyle = c.ink; ctx.font = `700 12px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText(String(m + 1), xs + 4, 9);
  }
  const lastX = Math.round(mEnd(b)); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(lastX, STRIP.numberRow[1]); ctx.lineTo(lastX, ly1 + 4); ctx.stroke();

  // HS / BPM 標籤
  ctx.font = `700 10px ${FONT}`; ctx.textAlign = 'left';
  for (const e of chart.events || []) {
    if (e.m < a || e.m > b || !chart.measures[e.m]) continue;
    const ex = X(e.m, Math.min(Math.max(e.t || 0, 0), chart.measures[e.m].beats * TPB));
    let label = '';
    if (e.bpm) label += `BPM ${e.bpm}`;
    if (typeof e.hs === 'number') label += `${label ? ' ' : ''}HS ${e.hs}`;
    if (!label) continue;
    ctx.fillStyle = c.acc; ctx.fillText(label, ex + ((e.t || 0) === 0 ? 44 : 4), 9);
  }

  // 連打／大連打／氣球
  for (const s of chart.spans || []) {
    if (s.m1 < a || s.m0 > b || !chart.measures[s.m0] || !chart.measures[s.m1]) continue;
    const xs = X(s.m0, s.t0), xe = X(s.m1, s.t1);
    if (!Number.isFinite(xs) || !Number.isFinite(xe)) continue;
    const r = s.type === 'bigroll' ? STRIP.bigR : STRIP.noteR;
    ctx.beginPath(); rrect(ctx, xs - r, laneMid - r, Math.max(xe - xs, 0) + 2 * r, 2 * r, r);
    ctx.fillStyle = s.type === 'balloon' ? c.balloon : c.roll; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#111'; ctx.stroke();
    if (s.type === 'balloon' && s.count) {
      ctx.fillStyle = '#111'; ctx.font = `700 12px ${FONT}`; ctx.textAlign = 'center';
      ctx.fillText(String(s.count), Math.min(xs + (xe - xs) / 2, xs + 40), laneMid);
    }
  }

  // 音符：大音符先畫；同一種大小由後往前畫，讓前面的音符在上面
  for (const big of [true, false]) {
    for (let m = b; m >= a; m--) {
      const notes = chart.measures[m].notes;
      for (let i = notes.length - 1; i >= 0; i--) if (isBig(notes[i].type) === big) drawNote(ctx, X(m, notes[i].t), notes[i].type, c);
    }
  }

  // 手順
  ctx.font = `700 11px ${FONT}`; ctx.textAlign = 'center';
  for (const k of marks) {
    if (k.kind !== 'hands' || k.m < a || k.m > b) continue;
    for (const [t, h] of Object.entries(k.map || {})) {
      ctx.fillStyle = h === 'L' ? '#1a5fb4' : '#b3261e';
      ctx.fillText(h, X(k.m, Number(t)), (STRIP.handRow[0] + STRIP.handRow[1]) / 2);
    }
  }

  // 範圍說明、練習段外框與狀態標籤
  ctx.textAlign = 'left';
  for (const k of ranges) {
    const rs = Math.max(k.m0, 0), re = Math.min(k.m1, n - 1);
    const xs = X(rs, 0), xe = mEnd(re), ty = height - 12;
    ctx.font = `600 11px ${FONT}`; ctx.fillStyle = c.ink;
    let tx = xs + 4;
    if (k.practice) {
      ctx.strokeStyle = c.prac; ctx.lineWidth = 3; ctx.strokeRect(xs + 1.5, STRIP.numberRow[1] + 1.5, xe - xs - 3, height - STRIP.numberRow[1] - 3);
      const st = STATUS_LABEL[k.status] || '';
      if (st) {
        ctx.font = `700 11px ${FONT}`; const w = ctx.measureText(st).width + 10;
        ctx.fillStyle = c.prac; ctx.beginPath(); rrect(ctx, tx, ty - 8, w, 16, 8); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText(st, tx + 5, ty); tx += w + 4;
      }
    }
    if (k.text) { ctx.font = `600 11px ${FONT}`; ctx.fillStyle = c.ink; ctx.fillText(k.text, tx, ty); }
  }

  // 「註」記號
  ctx.font = `700 11px ${FONT}`; ctx.textAlign = 'center';
  for (const k of marks) {
    if (k.kind !== 'mnote' || k.m < a || k.m > b) continue;
    const mx = X(k.m, 0) + 30;
    ctx.fillStyle = '#ffd24a'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1;
    ctx.beginPath(); rrect(ctx, mx - 9, 2, 18, 15, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#111'; ctx.fillText('註', mx, 10);
  }
}

export function createStrip(container, { getChart, getTimeline, getMarks, getView }) {
  const scroller = document.createElement('div');
  scroller.className = 'strip-scroll';
  const canvas = document.createElement('canvas');
  canvas.className = 'strip-canvas';
  const spacer = document.createElement('div');
  spacer.className = 'strip-spacer';
  scroller.append(canvas, spacer);
  container.append(scroller);
  const ctx = canvas.getContext('2d');
  const listeners = {};
  const emit = (ev, data) => (listeners[ev] || []).forEach((cb) => cb(data));
  let colors = readColors(document.documentElement);
  let raf = 0, cssW = 0, cssH = 0;

  const state = () => ({ chart: getChart(), tl: getTimeline(), marks: getMarks() || [], view: { ...getView(), colors } });
  const viewW = () => Math.max(1, Math.floor(scroller.clientWidth));
  const curHeight = () => stripHeight(!!(getView() || {}).handMode, (getMarks() || []).some((k) => k.kind === 'range'));
  const lead = () => stripLead(viewW());
  const totalWidth = ({ tl, view }) => stripContentWidth(viewW(), tl && tl.segs.length ? xAt(tl, tl.totalTicks, view.mode, view.ppb) : 0);

  function resize() {
    const w = Math.max(1, Math.floor(scroller.clientWidth)), dpr = window.devicePixelRatio || 1;
    const h = curHeight();
    if (w === cssW && h === cssH && canvas.width === Math.round(w * dpr)) return;
    cssW = w; cssH = h;
    spacer.style.width = `${totalWidth(state())}px`;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  }

  function paint() {
    raf = 0;
    resize();
    const s = state(), dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = colors.bg; ctx.fillRect(0, 0, cssW, cssH);
    if (!s.chart || !s.tl || !s.chart.measures.length || !(s.view.ppb > 0)) return;
    const sx = scroller.scrollLeft, ld = stripLead(cssW);
    const { m0, m1 } = visibleMeasures(s.tl, sx - ld, cssW, s.view.mode, s.view.ppb);
    drawRange(ctx, { chart: s.chart, tl: s.tl, marks: s.marks, view: s.view, m0: Math.max(0, m0 - 1), m1: m1 + 1, originX: ld - sx, height: cssH });
    if (s.view.judge) {
      const jx = Math.round(cssW * JUDGE_AT) + 0.5;
      ctx.strokeStyle = colors.acc; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(jx, 0); ctx.lineTo(jx, cssH); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };

  function render() {
    colors = readColors(document.documentElement);
    spacer.style.width = `${totalWidth(state())}px`;
    paint();
  }

  scroller.addEventListener('scroll', () => { schedule(); emit('scroll', { x: scroller.scrollLeft }); }, { passive: true });
  // 直向滾輪＝橫向捲動（橫向滑動／Shift 滾輪照瀏覽器原生；Ctrl 滾輪留給縮放）
  scroller.addEventListener('wheel', (e) => {
    if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? viewW() : 1;
    api.setScrollX(scroller.scrollLeft + e.deltaY * unit);
  }, { passive: false });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => schedule()) : null;
  if (ro) ro.observe(scroller);

  // 指標：點擊、長按、小節號碼列拖曳
  const local = (e) => { const r = canvas.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; };
  const hitAt = (px, py) => {
    const s = state();
    if (!s.chart || !s.tl || !(s.view.ppb > 0)) return null;
    return hitTest(s.chart, s.tl, px + scroller.scrollLeft - lead(), py, s.view.mode, s.view.ppb);
  };
  let down = null;
  const clearDown = () => { if (down) clearTimeout(down.timer); down = null; canvas.classList.remove('panning'); };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearDown();
    const { px, py } = local(e), hit = hitAt(px, py);
    down = { px, py, hit, moved: false, long: false, drag: hit && hit.kind === 'number' && e.pointerType !== 'touch' ? hit.m : null, id: e.pointerId };
    // 滑鼠在號碼列以外按住拖曳＝捲動長條（觸控由瀏覽器原生 pan-x 處理）
    if (e.pointerType === 'mouse' && down.drag == null) { down.pan = { x: e.clientX, sx: scroller.scrollLeft }; e.preventDefault(); }
    down.timer = setTimeout(() => { if (down && !down.moved) { down.long = true; emit('longpress', down.hit); } }, 500);
    if (down.drag != null || down.pan) canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const { px, py } = local(e);
    if (!down.moved && Math.hypot(px - down.px, py - down.py) > 8) { down.moved = true; clearTimeout(down.timer); if (down.pan) canvas.classList.add('panning'); }
    if (down.moved && down.pan) { api.setScrollX(down.pan.sx - (e.clientX - down.pan.x)); return; }
    if (down.moved && down.drag != null) {
      const cur = hitAt(Math.max(0, px), STRIP.numberRow[0] + 1);
      if (cur) emit('dragnumbers', { m0: Math.min(down.drag, cur.m), m1: Math.max(down.drag, cur.m) });
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down; clearDown();
    if (!d.moved && !d.long) emit('tap', d.hit);
  });
  canvas.addEventListener('pointercancel', clearDown);

  const api = {
    render,
    // 把時間軸上的 tick 放到可視寬度 align 的位置（預設判定線）
    scrollToTick(tick, align = JUDGE_AT) {
      const s = state();
      if (!s.tl) return;
      api.setScrollX(xAt(s.tl, tick, s.view.mode, s.view.ppb) + lead() - align * viewW());
    },
    scrollToMeasure(m, align = JUDGE_AT) {
      const s = state();
      if (!s.tl || !s.tl.measureTick0.length) return;
      const mm = Math.min(Math.max(m, 0), s.tl.measureTick0.length - 1);
      api.scrollToTick(s.tl.measureTick0[mm], align);
    },
    judgeTick() {
      const s = state();
      if (!s.tl) return 0;
      return tickAtX(s.tl, scroller.scrollLeft - lead() + viewW() * JUDGE_AT, s.view.mode, s.view.ppb);
    },
    setScrollX(x) { scroller.scrollLeft = Math.max(0, x); schedule(); },
    getScrollX: () => scroller.scrollLeft,
    destroy() {
      if (ro) ro.disconnect();
      clearDown();
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      for (const k of Object.keys(listeners)) listeners[k] = [];
    },
    on(event, cb) { (listeners[event] ||= []).push(cb); return () => { listeners[event] = listeners[event].filter((f) => f !== cb); }; },
  };
  return api;
}
