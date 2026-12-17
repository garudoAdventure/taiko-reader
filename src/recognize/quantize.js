import { GRIDS, TPB } from '../model/chart.js';

// xs 為小節內 0–1 的位置。依序嘗試 GRIDS，選第一個最大誤差 ≤ 0.25 格者；都不符則取誤差最小者。
export function quantizeMeasure(xs, beats) {
  const pos = xs.map((x) => x * beats);
  let best = null;
  for (const grid of GRIDS) {
    let maxErr = 0;
    const cells = pos.map((p) => {
      const c = p * grid;
      maxErr = Math.max(maxErr, Math.abs(c - Math.round(c)));
      return Math.round(c);
    });
    if (!best || maxErr < best.maxErr - 1e-9) best = { grid, cells, maxErr };
    if (maxErr <= 0.25) { best = { grid, cells, maxErr }; break; }
  }
  const step = TPB / best.grid;
  return { grid: best.grid, ticks: best.cells.map((c) => c * step), maxErr: best.maxErr };
}

// snapTick 會四捨五入，靠近小節尾端的點可能剛好等於 beats*TPB（已在小節外）。
// 夾到最後一格並回報 clamped，呼叫端加 offgrid 旗標。
export function clampToMeasure(t, beats, grid) {
  const len = beats * TPB, step = TPB / grid;
  return t >= len ? { t: len - step, clamped: true } : { t, clamped: false };
}

// t 已被佔用時，找離它最近的空位：先依格子（step）找，整個小節的格子都滿了才逐 tick 找。
export function freeTick(t, used, len, step) {
  for (const unit of [step, 1]) {
    for (let d = 1; d * unit < len; d++) {
      for (const u of [t + d * unit, t - d * unit]) if (u >= 0 && u < len && !used.has(u)) return u;
    }
  }
  return null;
}
