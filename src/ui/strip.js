import { TPB } from '../model/chart.js';
import { absTick, tickAtX, xAt } from '../model/timing.js';
import { STRIP, stripHeight, hitTest, visibleMeasures } from './geometry.js';
import { rangeSpan, rangeFromTicks, rangeLabel, dividerAt, dividerTick, countFromTicks } from '../model/annotations.js';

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
  const RX = (tick) => originX + xAt(tl, tick, mode, ppb);
  const spans = new Map();
  for (const k of ranges) { const sp = rangeSpan(tl, k); if (sp) spans.set(k, { xs: RX(sp.s), xe: RX(sp.e) }); }
  for (const k of ranges) {
    if (!spans.has(k)) continue;
    const { xs, xe } = spans.get(k);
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

  // 紅藍點（一下打掉的音符）：軌道底部、對齊音符的小圓點
  for (const k of marks) {
    if (k.kind !== 'dots' || k.m < a || k.m > b) continue;
    for (const [t, v] of Object.entries(k.map || {})) {
      ctx.fillStyle = v === 'k' ? c.ka : c.don;
      ctx.beginPath(); ctx.arc(X(k.m, Number(t)), ly1 - 9, 4, 0, Math.PI * 2); ctx.fill();
    }
  }

  // 分隔線（筆記用）：黑色虛線，蓋在音符上面，長度與灰色軌道相同
  ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
  for (const k of marks) {
    if (k.kind !== 'divider' || !(k.m >= a && k.m <= b)) continue;
    const tk = dividerTick(tl, k);
    if (tk == null) continue;
    const dx = Math.round(originX + xAt(tl, tk, mode, ppb)) + 0.5;
    ctx.beginPath(); ctx.moveTo(dx, ly0); ctx.lineTo(dx, ly1); ctx.stroke();
  }
  ctx.setLineDash([]);

  // 手順
  ctx.font = `700 11px ${FONT}`; ctx.textAlign = 'center';
  for (const k of marks) {
    if (k.kind !== 'hands' || k.m < a || k.m > b) continue;
    for (const [t, h] of Object.entries(k.map || {})) {
      ctx.fillStyle = h === 'L' ? '#1a5fb4' : '#b3261e';
      ctx.fillText(h, X(k.m, Number(t)), (STRIP.handRow[0] + STRIP.handRow[1]) / 2);
    }
  }

  // 數字標記：手順下面一條括號，數字徽章在中間
  const cy = (STRIP.countRow[0] + STRIP.countRow[1]) / 2;
  for (const k of marks) {
    if (k.kind !== 'count' || k.m1 < a || k.m0 > b || k.m0 >= n) continue;
    const sp = rangeSpan(tl, k);
    if (!sp) continue;
    const xs = RX(sp.s), xe = RX(sp.e);
    ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(xs, cy - 5); ctx.lineTo(xs, cy); ctx.lineTo(xe, cy); ctx.lineTo(xe, cy - 5); ctx.stroke();
    const label = String(k.n);
    ctx.font = `700 11px ${FONT}`; ctx.textAlign = 'center';
    const w = Math.max(16, ctx.measureText(label).width + 10), mx = (xs + xe) / 2;
    ctx.fillStyle = '#111'; ctx.beginPath(); rrect(ctx, mx - w / 2, cy - 8, w, 16, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(label, mx, cy);
  }

  // 範圍說明、練習段外框與狀態標籤
  ctx.textAlign = 'left';
  for (const k of ranges) {
    if (!spans.has(k)) continue;
    const { xs, xe } = spans.get(k), ty = height - 12;
    ctx.font = `600 11px ${FONT}`; ctx.fillStyle = c.ink;
    const tx = xs + 8;
    if (k.practice) {
      // 練習段：外框只框深灰軌道，狀態標籤貼在框的左上角
      ctx.strokeStyle = c.prac; ctx.lineWidth = 3; ctx.strokeRect(xs + 1.5, ly0 + 1.5, xe - xs - 3, lh - 3);
      const st = STATUS_LABEL[k.status] || '';
      if (st) {
        ctx.font = `700 10px ${FONT}`; const w = ctx.measureText(st).width + 10;
        ctx.fillStyle = c.prac; ctx.beginPath(); rrect(ctx, xs + 3, ly0 + 3, w, 15, 4); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText(st, xs + 8, ly0 + 10.5);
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

// 數字標記：指標在括號那一列、且在括號左右 8px 內的標記；多個時取中心最近的
export function countAt(tl, marks, view, originX, px, py) {
  if (!tl || py < STRIP.countRow[0] || py > STRIP.countRow[1]) return null;
  let best = null, bd = Infinity;
  for (const k of marks) {
    if (k.kind !== 'count') continue;
    const sp = rangeSpan(tl, k);
    if (!sp) continue;
    const xs = originX + xAt(tl, sp.s, view.mode, view.ppb), xe = originX + xAt(tl, sp.e, view.mode, view.ppb);
    if (px < xs - 8 || px > xe + 8) continue;
    const d = Math.abs(px - (xs + xe) / 2);
    if (d < bd) { bd = d; best = k; }
  }
  return best;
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
  let preview = null; // 拖曳／選取中的範圍 { m0, t0?, m1, t1? }
  let ghost = null; // 拖曳中的分隔線新位置 { m, t }
  const EDGE_ROW = 20, EDGE_HIT = 8; // 範圍兩端把手：在最底下那一列

  const state = () => ({ chart: getChart(), tl: getTimeline(), marks: getMarks() || [], view: { ...getView(), colors } });
  // 縮放：view.scale（≤1）把整條長帶等比縮小。繪製與點擊都用「邏輯座標」（未縮放），
  // 捲動位置（scrollLeft、setScrollX／getScrollX）則是實際像素：邏輯 x × scale
  const zoom = () => { const z = (getView() || {}).scale; return z > 0 && z <= 1 ? z : 1; };
  const physW = () => Math.max(1, Math.floor(scroller.clientWidth));
  const viewW = () => physW() / zoom();
  const sl = () => scroller.scrollLeft / zoom();
  // 起點超出譜面的數字標記畫不出來，不為它多留一列
  const hasCountRow = (mk) => { const ch = getChart(), n = ch && ch.measures ? ch.measures.length : 0; return mk.some((k) => k.kind === 'count' && k.m0 < n); };
  const curHeight = () => {
    const mk = getMarks() || [];
    return stripHeight(!!(getView() || {}).handMode || mk.some((k) => k.kind === 'hands' && Object.keys(k.map || {}).length), mk.some((k) => k.kind === 'range'), hasCountRow(mk));
  };
  const lead = () => stripLead(viewW());
  const totalWidth = ({ tl, view }) => stripContentWidth(viewW(), tl && tl.segs.length ? xAt(tl, tl.totalTicks, view.mode, view.ppb) : 0) * zoom();

  // cssW／cssH：邏輯寬高（繪製用）；畫布實際大小＝邏輯 × scale
  function resize() {
    const z = zoom(), pw = physW(), dpr = window.devicePixelRatio || 1;
    const w = pw / z, h = curHeight(), ph = Math.round(h * z);
    if (w === cssW && h === cssH && canvas.width === Math.round(pw * dpr) && canvas.height === Math.round(ph * dpr)) return;
    cssW = w; cssH = h;
    spacer.style.width = `${totalWidth(state())}px`;
    canvas.width = Math.round(pw * dpr); canvas.height = Math.round(ph * dpr);
    canvas.style.width = `${pw}px`; canvas.style.height = `${ph}px`;
  }

  // 每次繪製完（含無譜面提前結束）都發一次 paint 事件，給總覽列重畫紅框
  function paint() {
    try { drawStrip(); } finally { emit('paint'); }
  }
  function drawStrip() {
    raf = 0;
    resize();
    const s = state(), dpr = window.devicePixelRatio || 1;
    const z = zoom();
    ctx.setTransform(dpr * z, 0, 0, dpr * z, 0, 0);
    ctx.fillStyle = colors.bg; ctx.fillRect(0, 0, cssW, cssH);
    if (!s.chart || !s.tl || !s.chart.measures.length || !(s.view.ppb > 0)) return;
    const sx = sl(), ld = stripLead(cssW);
    const { m0, m1 } = visibleMeasures(s.tl, sx - ld, cssW, s.view.mode, s.view.ppb);
    drawRange(ctx, { chart: s.chart, tl: s.tl, marks: s.marks, view: s.view, m0: Math.max(0, m0 - 1), m1: m1 + 1, originX: ld - sx, height: cssH });
    drawHandles(s, ld - sx);
    if (preview) drawPreview(s, ld - sx);
    if (ghost) {
      const tk = dividerTick(s.tl, ghost);
      if (tk != null) {
        const gx = Math.round(ld - sx + xAt(s.tl, tk, s.view.mode, s.view.ppb)) + 0.5;
        ctx.strokeStyle = colors.acc; ctx.lineWidth = 3; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, cssH); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    if (s.view.judge) {
      const jx = Math.round(cssW * JUDGE_AT) + 0.5;
      ctx.strokeStyle = colors.acc; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(jx, 0); ctx.lineTo(jx, cssH); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  // 範圍兩端的位置（螢幕座標），給把手繪製與點擊共用
  function rangeEdges(st, originX) {
    const out = [];
    for (const k of st.marks) {
      if (k.kind !== 'range') continue;
      const sp = rangeSpan(st.tl, k);
      if (sp) out.push({ k, sp, xs: originX + xAt(st.tl, sp.s, st.view.mode, st.view.ppb), xe: originX + xAt(st.tl, sp.e, st.view.mode, st.view.ppb) });
    }
    return out;
  }
  // 把手：範圍兩端的小直條，滑鼠拖曳可伸縮
  function drawHandles(st, originX) {
    const y = cssH - EDGE_ROW + 3, h = EDGE_ROW - 6;
    for (const { k, xs, xe } of rangeEdges(st, originX)) {
      if (xe < -10 || xs > cssW + 10) continue;
      for (const x of [xs, xe]) {
        ctx.fillStyle = k.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
        ctx.beginPath(); rrect(ctx, x - 3, y, 6, h, 3); ctx.fill(); ctx.stroke();
      }
    }
  }
  // 選取中的範圍：半透明底色＋外框＋位置標籤，比已存的範圍標記醒目
  function drawPreview(st, originX) {
    const sp = rangeSpan(st.tl, preview);
    if (!sp) return;
    const { mode, ppb } = st.view;
    const xs = originX + xAt(st.tl, sp.s, mode, ppb), xe = originX + xAt(st.tl, sp.e, mode, ppb);
    ctx.fillStyle = withAlpha(colors.acc, 0.28); ctx.fillRect(xs, 0, xe - xs, cssH);
    ctx.strokeStyle = colors.acc; ctx.lineWidth = 3; ctx.setLineDash([]);
    ctx.strokeRect(xs + 1.5, 1.5, xe - xs - 3, cssH - 3);
    const label = preview.label || rangeLabel(preview, st.chart);
    ctx.font = `700 12px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(label).width + 12, lx = Math.max(Math.min(xs + 3, cssW - w - 4), Math.min(4, xe - w - 3));
    ctx.fillStyle = colors.acc; ctx.beginPath(); rrect(ctx, lx, 2, w, 16, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(label, lx + 6, 10);
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };

  function render() {
    colors = readColors(document.documentElement);
    spacer.style.width = `${totalWidth(state())}px`;
    paint();
  }

  scroller.addEventListener('scroll', () => { schedule(); emit('scroll', { x: scroller.scrollLeft }); }, { passive: true });
  // 直向滾輪＝橫向捲動（橫向滑動、Shift／Ctrl 滾輪照瀏覽器原生）
  scroller.addEventListener('wheel', (e) => {
    if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? viewW() : 1;
    api.setScrollX(scroller.scrollLeft + e.deltaY * unit);
  }, { passive: false });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => schedule()) : null;
  if (ro) ro.observe(scroller);

  // 指標：點擊、長按、小節號碼列拖曳
  const local = (e) => { const r = canvas.getBoundingClientRect(), z = zoom(); return { px: (e.clientX - r.left) / z, py: (e.clientY - r.top) / z }; };
  const hitAt = (px, py) => {
    const s = state();
    if (!s.chart || !s.tl || !(s.view.ppb > 0)) return null;
    return hitTest(s.chart, s.tl, px + sl() - lead(), py, s.view.mode, s.view.ppb);
  };
  // 畫面 x → 譜面上的絕對 tick（未吸附）
  const tickAtPx = (px) => { const st = state(); return tickAtX(st.tl, px + sl() - lead(), st.view.mode, st.view.ppb); };
  // 滑鼠是否指在某個範圍的一端把手上：回傳 { id, fixed（另一端的 tick） }
  const edgeAt = (px, py) => {
    const st = state();
    if (!st.chart || !st.tl || !(st.view.ppb > 0) || py < cssH - EDGE_ROW) return null;
    let best = null, bd = EDGE_HIT + 0.01;
    for (const { k, sp, xs, xe } of rangeEdges(st, lead() - sl())) {
      const ds = Math.abs(px - xs), de = Math.abs(px - xe);
      if (ds < bd) { bd = ds; best = { id: k.id, fixed: sp.e }; }
      if (de < bd) { bd = de; best = { id: k.id, fixed: sp.s }; }
    }
    return best;
  };
  // 分隔線模式：指標附近（8px 內）的分隔線
  const dividerNear = (px) => {
    const st = state();
    if (!st.tl) return null;
    const ox = lead() - sl();
    let best = null, bd = 8.01;
    for (const k of st.marks) {
      if (k.kind !== 'divider') continue;
      const tk = dividerTick(st.tl, k);
      if (tk == null) continue;
      const d = Math.abs(px - (ox + xAt(st.tl, tk, st.view.mode, st.view.ppb)));
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  };
  const tool = () => (getView() || {}).tool || null;
  let down = null;
  const clearDown = () => { if (down) clearTimeout(down.timer); down = null; canvas.classList.remove('panning'); };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearDown();
    const { px, py } = local(e), hit = hitAt(px, py);
    const mouse = e.pointerType === 'mouse';
    down = { px, py, hit, moved: false, long: false, drag: null, id: e.pointerId };
    const edge = mouse ? edgeAt(px, py) : null, tl0 = tool();
    if (edge) { down.resize = edge; e.preventDefault(); }
    else if (tl0 === 'count') {
      const st = state(), k = countAt(st.tl, st.marks, st.view, lead() - sl(), px, py);
      if (k) down.countHit = k.id; else { down.drag = tickAtPx(px); down.count = true; }
      e.preventDefault();
    }
    else if (tl0 === 'practice') { down.drag = tickAtPx(px); down.practice = true; e.preventDefault(); }
    else if (tl0 === 'divider' && mouse && dividerNear(px)) { down.moveDiv = dividerNear(px); e.preventDefault(); }
    else if (tl0 === 'divider' || tl0 === 'dots') { if (mouse) { down.pan = { x: e.clientX, sx: scroller.scrollLeft }; e.preventDefault(); } }
    else if (hit && hit.kind === 'number' && e.pointerType !== 'touch') down.drag = tickAtPx(px);
    // 滑鼠在號碼列與把手以外按住拖曳＝捲動長條（觸控由瀏覽器原生 pan-x 處理）
    else if (mouse) { down.pan = { x: e.clientX, sx: scroller.scrollLeft }; e.preventDefault(); }
    if (!down.resize && !tl0) down.timer = setTimeout(() => { if (down && !down.moved) { down.long = true; emit('longpress', down.hit); } }, 500);
    if (down.drag != null || down.pan || down.resize || down.moveDiv) canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!down && e.pointerType === 'mouse') {
      const { px, py } = local(e), onEdge = !!edgeAt(px, py) || (tool() === 'divider' && !!dividerNear(px)), h = onEdge || tool() ? null : hitAt(px, py);
      canvas.classList.toggle('on-edge', onEdge);
      canvas.classList.toggle('on-numbers', !!(h && h.kind === 'number'));
    }
    if (!down || e.pointerId !== down.id) return;
    const { px, py } = local(e);
    if (!down.moved && Math.hypot(px - down.px, py - down.py) > (down.resize || down.moveDiv ? 2 : 8)) { down.moved = true; clearTimeout(down.timer); if (down.pan) canvas.classList.add('panning'); }
    if (!down.moved) return;
    if (down.pan) { api.setScrollX(down.pan.sx - (e.clientX - down.pan.x)); return; }
    const st = state();
    if (down.resize) {
      down.range = rangeFromTicks(st.tl, down.resize.fixed, tickAtPx(px));
      emit('resizerange', { id: down.resize.id, range: down.range });
    } else if (down.moveDiv) {
      down.divPos = dividerAt(st.tl, tickAtPx(px));
      emit('dividermove', { id: down.moveDiv.id, pos: down.divPos });
    } else if (down.drag != null) {
      if (down.count) emit('dragcount', countFromTicks(st.chart, st.tl, down.drag, tickAtPx(px)));
      else emit(down.practice ? 'dragpractice' : 'dragnumbers', rangeFromTicks(st.tl, down.drag, tickAtPx(px)));
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down; clearDown();
    if (d.resize) { if (d.range) emit('resizeend', { id: d.resize.id, range: d.range }); return; }
    if (d.moveDiv) {
      if (d.divPos) emit('dividermoveend', { id: d.moveDiv.id, pos: d.divPos });
      else emit('dividertap', { near: d.moveDiv, pos: null });
      return;
    }
    if (tool() === 'divider') {
      if (!d.moved) { const st = state(); emit('dividertap', { near: dividerNear(d.px), pos: st.tl ? dividerAt(st.tl, tickAtPx(d.px)) : null }); }
      return;
    }
    if (d.practice) { if (!d.moved) emit('practicetap', null); return; }
    if (d.countHit) { if (!d.moved) emit('counttap', { id: d.countHit }); return; }
    if (d.count) return;
    if (!d.moved && !d.long) emit('tap', d.hit);
  });
  canvas.addEventListener('pointercancel', () => {
    const d = down; clearDown();
    if (d && d.resize) emit('resizeend', { id: d.resize.id, range: null });
    if (d && d.moveDiv) emit('dividermoveend', { id: d.moveDiv.id, pos: null });
    if (d && d.practice) emit('practicecancel', null);
    if (d && d.count) emit('countcancel', null);
  });

  const api = {
    render,
    // 把時間軸上的 tick 放到可視寬度 align 的位置（預設判定線）
    scrollToTick(tick, align = JUDGE_AT) {
      const s = state();
      if (!s.tl) return;
      api.setScrollX((xAt(s.tl, tick, s.view.mode, s.view.ppb) + lead() - align * viewW()) * zoom());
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
      return tickAtX(s.tl, sl() - lead() + viewW() * JUDGE_AT, s.view.mode, s.view.ppb);
    },
    setPreview(r) { preview = r ? { ...r } : null; schedule(); },
    setGhost(p) { ghost = p ? { ...p } : null; schedule(); },
    setScrollX(x) { scroller.scrollLeft = Math.max(0, x); schedule(); },
    getScrollX: () => scroller.scrollLeft,
    // 可視範圍（時間軸 px，不含判定線留白）：left＝畫面左緣、width＝可視寬、total＝譜面總長
    getWindow() {
      const s = state();
      const total = s.tl && s.tl.segs.length ? xAt(s.tl, s.tl.totalTicks, s.view.mode, s.view.ppb) : 0;
      return { left: s.tl ? sl() - lead() : 0, width: viewW(), total };
    },
    setWindowLeft(px) { api.setScrollX((px + lead()) * zoom()); },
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
