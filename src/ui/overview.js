import { absTick, xAt } from '../model/timing.js';
import { rangeSpan, rangeColor } from '../model/annotations.js';
import { readColors } from './strip.js';

export const OVERVIEW_H = 46;
export const OV_PAD = 8; // 左右內距
const FONT = 'system-ui, "Noto Sans TC", sans-serif';
const MID = 25; // 音符中線

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// 座標換算：總覽寬 ow＝W−2×內距；時間軸 0…total 線性對到 [OV_PAD, OV_PAD+ow]。
// 紅框寬固定＝主長條可視寬 viewW 換算到總覽（最寬 ow）；左緣限制在 [0, ow−boxW]
export function overviewGeom({ W, total, viewW }) {
  const ow = Math.max(0, W - 2 * OV_PAD);
  const ok = total > 0;
  const boxW = ok ? Math.min(ow, (Math.max(viewW, 0) / total) * ow) : ow;
  const room = Math.max(0, ow - boxW);
  return {
    ow, boxW,
    toX: (p) => OV_PAD + (ok ? (p / total) * ow : 0),
    boxLeft: (winLeft) => (ok ? clamp((winLeft / total) * ow, 0, room) : 0) + 0,
    winLeftAt: (boxLeft) => (ok ? (clamp(boxLeft, 0, room) / ow) * total : 0) + 0,
  };
}

function withAlpha(hex, a) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

// 靜態層：整首歌縮成一條（底色、GOGO、軌道、連打／氣球、音符、範圍細條、號碼）
export function drawOverviewBase(ctx, { chart, tl, marks = [], view, W, colors }) {
  const c = colors;
  ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, OVERVIEW_H);
  const n = chart.measures.length;
  if (!n || !tl || !tl.segs.length || !(view.ppb > 0)) return;
  const { mode, ppb } = view;
  const total = xAt(tl, tl.totalTicks, mode, ppb);
  const g = overviewGeom({ W, total, viewW: 0 });
  const TX = (tick) => g.toX(xAt(tl, tick, mode, ppb));
  const MX = (m) => TX(tl.measureTick0[m]);

  // GOGO 與軌道
  for (let m = 0; m < n; m++) {
    if (!chart.measures[m].gogo) continue;
    const xs = MX(m), xe = m + 1 < n ? MX(m + 1) : TX(tl.totalTicks);
    ctx.fillStyle = c.gogo; ctx.fillRect(xs, 11, xe - xs, 28);
  }
  ctx.fillStyle = c.lane; ctx.fillRect(OV_PAD, 17, g.ow, 16);

  // 連打／大連打／氣球色條
  for (const s of chart.spans || []) {
    if (!chart.measures[s.m0] || !chart.measures[s.m1]) continue;
    const xs = TX(absTick(tl, s.m0, s.t0)), xe = TX(absTick(tl, s.m1, s.t1));
    if (!Number.isFinite(xs) || !Number.isFinite(xe)) continue;
    const h = s.type === 'bigroll' ? 8 : 5;
    ctx.fillStyle = s.type === 'balloon' ? c.balloon : c.roll;
    ctx.fillRect(xs, MID - h / 2, Math.max(xe - xs, 1), h);
  }

  // 音符點：大音符先畫，小音符在上
  for (const big of [true, false]) {
    for (let m = 0; m < n; m++) {
      for (const nt of chart.measures[m].notes) {
        if ((nt.type === 'D' || nt.type === 'K') !== big) continue;
        ctx.fillStyle = nt.type === 'd' || nt.type === 'D' ? c.don : c.ka;
        ctx.beginPath(); ctx.arc(TX(absTick(tl, m, nt.t)), MID, big ? 2.6 : 1.7, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  // 範圍標記：底部細條
  for (const k of marks) {
    if (k.kind !== 'range') continue;
    const sp = rangeSpan(tl, k);
    if (!sp) continue;
    const xs = TX(sp.s), xe = TX(sp.e);
    ctx.fillStyle = rangeColor(k); ctx.fillRect(xs, 39, Math.max(xe - xs, 1), 4);
  }

  // 號碼：寬 > 600 每 10 小節，否則每 20；最後一小節也標。標號處畫白細線
  const step = g.ow > 600 ? 10 : 20;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.font = `700 10px ${FONT}`;
  for (let m = 0; m < n; m++) {
    if (m % step && m !== n - 1) continue;
    const x = Math.round(MX(m));
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + 0.5, 11); ctx.lineTo(x + 0.5, 39); ctx.stroke();
    ctx.fillStyle = c.ink; ctx.fillText(String(m + 1), x + 2, 7);
  }
}

// 紅框：半透明填色＋2px 外框
export function drawOverviewBox(ctx, { geom, winLeft, colors }) {
  const x = OV_PAD + geom.boxLeft(winLeft), w = geom.boxW;
  ctx.fillStyle = withAlpha(colors.acc, 0.22); ctx.fillRect(x, 11, w, 28);
  ctx.strokeStyle = colors.acc; ctx.lineWidth = 2; ctx.setLineDash([]);
  ctx.strokeRect(x + 1, 12, Math.max(w - 2, 0), 26);
}

// DOM 外殼：整首總覽列。點／拖即移動主長條；主長條每次 paint 後重畫紅框
export function createOverview(host, { strip, getChart, getTimeline, getMarks, getView, onPress }) {
  const cv = document.createElement('canvas');
  cv.className = 'overview-canvas';
  cv.setAttribute('aria-label', '整首總覽，點一下或拖曳移動譜面');
  cv.setAttribute('role', 'img');
  host.prepend(cv);
  const ctx = cv.getContext('2d');
  let base = null, key = null, raf = 0, pressed = false, grab = 0, alive = true;
  let colors = readColors(document.documentElement);

  const geomNow = () => {
    const w = strip.getWindow();
    return { w, geom: overviewGeom({ W: cv.clientWidth, total: w.total, viewW: w.width }) };
  };

  function draw() {
    raf = 0;
    if (!alive) return;
    try {
      const chart = getChart(), tl = getTimeline(), view = getView();
      const W = Math.round(cv.clientWidth), dpr = window.devicePixelRatio || 1;
      if (!chart || !tl || !view || W <= 0) return;
      const pw = Math.round(W * dpr), ph = Math.round(OVERVIEW_H * dpr);
      if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
      cv.style.height = `${OVERVIEW_H}px`;
      const marks = getMarks();
      const k = [chart, tl, marks, view.mode, view.ppb, view.mirror, W, dpr];
      if (!base || !key || k.some((v, i) => v !== key[i])) {
        colors = readColors(document.documentElement);
        base = document.createElement('canvas'); base.width = pw; base.height = ph;
        const bc = base.getContext('2d'); bc.scale(dpr, dpr);
        drawOverviewBase(bc, { chart, tl, marks, view, W, colors });
        key = k;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(base, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = strip.getWindow();
      const geom = overviewGeom({ W, total: w.total, viewW: w.width });
      drawOverviewBox(ctx, { geom, winLeft: w.left, colors });
    } catch { /* 畫不出來就略過，不影響主長條 */ }
  }
  const schedule = () => { if (alive && !raf) raf = requestAnimationFrame(draw); };

  const px = (e) => e.clientX - cv.getBoundingClientRect().left;
  function move(e) {
    if (!pressed) return;
    const { geom } = geomNow();
    strip.setWindowLeft(geom.winLeftAt(px(e) - OV_PAD - grab));
  }
  function down(e) {
    if (pressed) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (onPress) onPress();
    const { w, geom } = geomNow();
    const x = px(e), bl = OV_PAD + geom.boxLeft(w.left);
    const inside = x >= bl && x <= bl + geom.boxW;
    grab = inside ? x - bl : geom.boxW / 2;
    pressed = true;
    try { cv.setPointerCapture(e.pointerId); } catch { /* 略過 */ }
    e.preventDefault();
    if (!inside) move(e); // 按在框內：等指標真的移動才動
  }
  function up() { pressed = false; }
  cv.addEventListener('pointerdown', down);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('lostpointercapture', up);

  const off = strip.on('paint', draw);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
  if (ro) ro.observe(cv); // 收起（display:none）再展開時寬度會變，藉此重畫
  schedule();

  return {
    destroy() {
      alive = false;
      if (off) off();
      if (ro) ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      cv.removeEventListener('pointerdown', down);
      cv.removeEventListener('pointermove', move);
      cv.removeEventListener('pointerup', up);
      cv.removeEventListener('pointercancel', up);
      cv.removeEventListener('lostpointercapture', up);
      cv.remove();
    },
  };
}
