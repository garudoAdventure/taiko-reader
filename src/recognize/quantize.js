import { GRIDS, FINE_GRIDS, TPB } from '../model/chart.js';

// 小節 BPM 比第 1 小節慢時放寬格子：以實際時間來說，不比主 BPM 的每拍 12 格更細。
// 例：333 → 166.5 時一拍長一倍，最多每拍 24 格。缺 BPM 時用預設 GRIDS。
export function gridsFor(bpm, bpm0) {
  if (!(bpm > 0) || !(bpm0 > 0)) return GRIDS;
  const max = Math.max(12, (12 * bpm0) / bpm);
  return FINE_GRIDS.filter((g) => g <= max + 1e-9);
}

// xs 為小節內 0–1 的位置。依序嘗試 grids，選第一個最大誤差 ≤ 0.25 格者；都不符則取誤差最小者。
// 放寬過的格子（含 16／24）改成「誤差最小者勝，差不到 0.1 格時選粗的」：
// 慢速小節裡 12 格與 16 格的位置只差 2px，十六分的奇數位置在 12 格的誤差也只有 0.25 上下，先到先選會被 12 格搶走。
const TIE = 0.1;
export function quantizeMeasure(xs, beats, grids = GRIDS) {
  const pos = xs.map((x) => x * beats);
  const tries = grids.map((grid) => {
    let maxErr = 0;
    const cells = pos.map((p) => {
      const c = p * grid;
      maxErr = Math.max(maxErr, Math.abs(c - Math.round(c)));
      return Math.round(c);
    });
    return { grid, cells, maxErr };
  });
  const minErr = Math.min(...tries.map((t) => t.maxErr));
  const loose = grids.some((g) => g > 12);
  const best = loose
    ? tries.find((t) => t.maxErr <= minErr + TIE)
    : tries.find((t) => t.maxErr <= 0.25) || tries.find((t) => t.maxErr === minErr);
  const step = TPB / best.grid;
  return { grid: best.grid, ticks: best.cells.map((c) => c * step), maxErr: best.maxErr };
}

// 位置（小節內 0–1）依選好的格子對齊成 tick，夾在小節內。用於變速事件：事件不參與選格子。
export function snapToGrid(x, beats, grid) {
  const step = TPB / grid;
  return clampToMeasure(Math.round(x * beats * grid) * step, beats, grid).t;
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
