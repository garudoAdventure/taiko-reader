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

// 軌道有 2px 黑色外框，上下各一條；以「有一段夠長的連續黑色橫線」的列找出。
// 不能用整列黑色比例：只有一兩個小節的短行（例如只放一條連打的那行）黑線不到圖寬三成。
const MIN_BORDER = 64;
function whiteBeside(img, y, xa, xb) {
  for (const dy of [2, -2]) {
    const yy = y + dy;
    if (yy < 0 || yy >= img.height) continue;
    let n = 0;
    for (let x = xa; x < xb; x++) if (isBarPx(img, x, yy)) n++;
    if (n >= (xb - xa) * 0.7) return true;
  }
  return false;
}
export function findRows(img) {
  const { width, height, data } = img;
  const runs = [];
  let start = -1;
  for (let y = 0; y < height; y++) {
    // 外框會被 2px 寬的小節線、拍線切斷，所以容許 ≤ 2px 的缺口。
    let s = -1, last = -9, best = 0, bs = 0;
    for (let x = 0; x < width; x++) {
      if (!isBlack(data, (y * width + x) * 4)) continue;
      if (x - last > 3) s = x;
      last = x;
      if (x - s + 1 > best) { best = x - s + 1; bs = s; }
    }
    // 外框內側緊貼 2px 白邊；用來排除標題列的星星這類黑色圖案。
    const black = best >= Math.min(MIN_BORDER, width * 0.5) && whiteBeside(img, y, bs, bs + best);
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

// 小節線是白色直線，從軌道上方的小節號碼一路畫穿軌道。符合以下任一即視為小節線：
//   軌道內幾乎整條高度都是白色；或軌道正上方那一段（號碼旁）整段是白色。
// 後者是為了小節線剛好被音符蓋住的情況（音符落在小節開頭很常見）。
// 軌道上方的深灰直線是 HS／BPM 變化標記，不是小節線。
function barlineCenters(img, row) {
  const ya = row.laneY0 + 6, yb = row.laneY1 - 6;
  const need = (yb - ya + 1) * 0.6;
  const ua = Math.max(0, row.laneY0 - 14), ub = row.laneY0 - 3;
  const hit = [];
  for (let x = 0; x < img.width; x++) {
    let n = 0;
    for (let y = ya; y <= yb; y++) if (isBarPx(img, x, y)) n++;
    let up = ub >= ua;
    for (let y = ua; up && y <= ub; y++) if (!isBarPx(img, x, y)) up = false;
    hit.push(n >= need || up);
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
// 行首尾取軌道範圍扣掉左右留白。小節線被音符蓋住時靠軌道上方那段判定（見 barlineCenters），
// 不再用「標準小節寬」去切寬的小節：HS／拍號變化時小節本來就可能比較寬。
export function findMeasures(img, rows) {
  const per = rows.map((r) => barlineCenters(img, r));
  const exts = rows.map((r) => laneExtent(img, r));
  if (!per.some((c) => c.length)) throw new RecognizeError('找不到小節線');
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
      out.push({ row: ri, x0: edges[i], x1: edges[i + 1], y0: row.laneY0, y1: row.laneY1 });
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

// 軌道上緣黑框被拍線穿過處的灰階值與位置（小節框內，排除小節線本身）。
function borderLines(img, box) {
  const y = box.y0, out = [];
  for (let x = Math.ceil(box.x0) + 2; x < box.x1 - 2; x++) {
    const [r, g, b] = px(img, x, y);
    if (Math.abs(r - g) > 8 || Math.abs(g - b) > 8 || r < 24 || r >= 240) continue;
    let e = x;
    while (e + 1 < box.x1 - 2 && px(img, e + 1, y)[0] === r) e++;
    out.push({ x: (x + e + 1) / 2, v: r });
    x = e;
  }
  return out;
}

// 「見た目重視」圖：捲動速度在小節內變化時，拍線改畫成淺灰（一般拍線是深灰），間距跟著音符一起拉長。
// 淺灰線把小節切成等長的拍數段；每段幾拍取自一般小節（中位寬度＝4 拍）的拍線間距。
// 段寬不等代表 BPM 在變（見た目重視：像素正比於時間），段寬比一般拍線間距寬就是變慢。
// 回傳每個小節 null 或 { beats, map(x), widths }：map 把小節內 0–1 的位置換成 0–1 的拍數比例；
// widths 為各段寬除以一般拍線間距（2 代表那段的 BPM 只有一半）。
const FAINT = 150;
export function findWarps(img, boxes) {
  const lines = boxes.map((b) => borderLines(img, b));
  const ws = boxes.map((b) => b.x1 - b.x0);
  const med = median(ws);
  const segs = boxes
    .map((b, i) => (Math.abs(ws[i] - med) <= 2 && lines[i].length && lines[i].every((l) => l.v < FAINT) ? lines[i].length + 1 : 0))
    .filter((n) => n > 0);
  const perSeg = segs.length ? 4 / median(segs) : null;
  const ref = segs.length ? med / median(segs) : null;
  return boxes.map((b, i) => {
    const faint = lines[i].filter((l) => l.v >= FAINT);
    if (!perSeg || !faint.length || faint.length < lines[i].length) return null;
    const knots = [b.x0, ...faint.map((l) => l.x), b.x1];
    const n = knots.length - 1;
    const map = (x) => {
      const p = b.x0 + x * (b.x1 - b.x0);
      let k = 0;
      while (k < n - 1 && p >= knots[k + 1]) k++;
      return (k + (p - knots[k]) / (knots[k + 1] - knots[k])) / n;
    };
    const widths = knots.slice(1).map((k, j) => (k - knots[j]) / ref);
    return { beats: n * perSeg, map, widths };
  });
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
