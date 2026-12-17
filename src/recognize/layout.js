// 辨識軌道列、小節框、拍數、GOGO。只用純陣列運算，瀏覽器與 Node 通用。
import { classify } from './palette.js';

export class RecognizeError extends Error {
  constructor(message) { super(message); this.name = 'RecognizeError'; }
}

const px = (img, x, y) => {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};
const isBlack = (d, i) => d[i] < 24 && d[i + 1] < 24 && d[i + 2] < 24;
const isBarPx = (img, x, y) => { const [r, g, b] = px(img, x, y); return classify(r, g, b) === 'bar'; };

// 軌道有 2px 黑色外框，上下各一條；以「黑色佔整列寬度三成以上」的列找出。
export function findRows(img) {
  const { width, height, data } = img;
  const runs = [];
  let start = -1;
  for (let y = 0; y < height; y++) {
    let n = 0;
    for (let x = 0; x < width; x++) if (isBlack(data, (y * width + x) * 4)) n++;
    const black = n >= width * 0.3;
    if (black && start < 0) start = y;
    else if (!black && start >= 0) { runs.push([start, y - 1]); start = -1; }
  }
  if (start >= 0) runs.push([start, height - 1]);
  if (runs.length < 2) throw new RecognizeError('找不到軌道，這看起來不是譜面圖片');
  const rows = [];
  for (let i = 0; i + 1 < runs.length; i += 2) {
    const laneY0 = runs[i][0], laneY1 = runs[i + 1][1];
    rows.push({ y0: Math.max(0, laneY0 - 18), y1: laneY1, laneY0, laneY1 });
  }
  const heights = rows.map((r) => r.laneY1 - r.laneY0).sort((a, b) => a - b);
  const med = heights[heights.length >> 1];
  const ok = rows.filter((r) => Math.abs(r.laneY1 - r.laneY0 - med) <= 3);
  if (!ok.length) throw new RecognizeError('找不到軌道，這看起來不是譜面圖片');
  return ok;
}

// 在軌道內找「幾乎整條高度都是白色」的欄 → 小節線中心 x。
function barlineCenters(img, row) {
  const ya = row.laneY0 + 6, yb = row.laneY1 - 6;
  const need = (yb - ya + 1) * 0.6;
  const hit = [];
  for (let x = 0; x < img.width; x++) {
    let n = 0;
    for (let y = ya; y <= yb; y++) if (isBarPx(img, x, y)) n++;
    hit.push(n >= need);
  }
  const centers = [];
  for (let x = 0; x < img.width; x++) {
    if (!hit[x]) continue;
    let e = x;
    while (e + 1 < img.width && hit[e + 1]) e++;
    if (e - x <= 3) centers.push((x + e + 1) / 2);
    x = e;
  }
  return centers;
}

// 軌道左右範圍：以軌道上緣白邊（不會被音符蓋住）判定。
function laneExtent(img, row) {
  const y = row.laneY0 + 2;
  let xs = -1, xe = -1;
  for (let x = 0; x < img.width; x++) {
    if (isBarPx(img, x, y)) { if (xs < 0) xs = x; xe = x; }
  }
  return xs < 0 ? null : [xs, xe + 1];
}

const median = (a) => { const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };

// 出現最多次的值（以 2px 分格）。
function mode(vals) {
  const bins = new Map();
  for (const v of vals) { const k = Math.round(v / 2); bins.set(k, (bins.get(k) || 0) + 1); }
  let best = null, n = 0;
  for (const [k, c] of bins) if (c > n) { best = k; n = c; }
  return best === null ? null : best * 2;
}

// 每個小節框由相鄰的小節線中心組成（寬度可不同，如 3/4、7/8）；
// 行首尾取軌道範圍扣掉左右留白；被音符蓋住的小節線只在間距 ≥ 1.5 個標準小節寬時才用標準寬補上。
export function findMeasures(img, rows) {
  const per = rows.map((r) => barlineCenters(img, r));
  const exts = rows.map((r) => laneExtent(img, r));
  let w = null;
  { const diffs = [];
    for (const c of per) for (let i = 1; i < c.length; i++) if (c[i] - c[i - 1] >= 30) diffs.push(c[i] - c[i - 1]);
    if (!diffs.length) throw new RecognizeError('找不到小節線');
    w = mode(diffs); }
  const gaps = [];
  per.forEach((c, i) => {
    const e = exts[i]; if (!e) return;
    for (const x of c) { if (x - e[0] <= 40) gaps.push(x - e[0]); if (e[1] - x <= 40) gaps.push(e[1] - x); }
  });
  const margin = gaps.length ? mode(gaps) : 0;
  const out = [];
  rows.forEach((row, ri) => {
    const e = exts[ri];
    if (!e) return;
    const first = e[0] + margin, last = e[1] - margin;
    const edges = [first];
    for (const x of per[ri]) {
      if (x <= first + 8 || x >= last - 8) continue;
      edges.push(x);
    }
    edges.push(last);
    for (let i = 0; i + 1 < edges.length; i++) {
      if (edges[i + 1] - edges[i] < 8) continue;
      const cnt = Math.max(1, Math.round((edges[i + 1] - edges[i]) / w));
      const fill = (edges[i + 1] - edges[i]) >= 1.5 * w ? cnt : 1;
      for (let k = 0; k < fill; k++) {
        const x0 = edges[i] + ((edges[i + 1] - edges[i]) * k) / fill;
        const x1 = edges[i] + ((edges[i + 1] - edges[i]) * (k + 1)) / fill;
        out.push({ row: ri, x0, x1, y0: row.laneY0, y1: row.laneY1 });
      }
    }
  });
  if (!out.length) throw new RecognizeError('找不到小節');
  return out;
}

// 小節寬度中位數視為 4 拍，其餘依比例換算，四捨五入到 0.5，最小 1。
export function estimateBeats(boxes) {
  if (!boxes.length) return [];
  const ws = boxes.map((b) => b.x1 - b.x0);
  const m = median(ws);
  return ws.map((w) => Math.max(1, Math.round((w / m) * 4 * 2) / 2));
}

// 軌道上緣外側 14px 的底色是否為 GOGO 粉紅（多點取樣，容忍文字）。
export function detectGogo(img, box) {
  let hit = 0, total = 0;
  const xa = Math.max(0, Math.ceil(box.x0) + 4), xb = Math.min(img.width - 1, Math.floor(box.x1) - 4);
  for (let y = box.y0 - 14; y <= box.y0 - 3; y += 3) {
    if (y < 0) continue;
    for (let x = xa; x <= xb; x += 4) {
      const [r, g, b] = px(img, x, y);
      total++;
      if (classify(r, g, b) === 'gogo') hit++;
    }
  }
  return total > 0 && hit / total > 0.5;
}
