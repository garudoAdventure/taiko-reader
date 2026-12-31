// 在軌道中線上找音符（咚／咔）與長條（連打／氣球）。只用陣列運算，瀏覽器與 Node 通用。
// 實測尺寸（範例圖，軌道高 31px）：小音符填色直徑 14、大音符 18（比例約 1.29，非 1.3 以上），
// 外框各 2px；連打條填色高 14、大連打 18；氣球條高 14，起點圓頭最左橘色像素比音符中心偏左 4px。
// 長條端點換算（像素偏移，皆為實測）：
//   連打／大連打起點 = 左端填色最左 x + R（R = 7，大連打 9，圓頭半徑）
//   氣球起點         = 最左橘色 x + 4
//   任何長條終點     = 右端填色右緣 x − 7
// 掃描範圍向左右各多 12px，圓頭從軌道起點之外開始時才不會被截掉。
import { classify } from './palette.js';
import { readCount } from './markers.js';

const REF_LANE = 31;
const cls = (img, x, y) => {
  const i = (y * img.width + x) * 4;
  return classify(img.data[i], img.data[i + 1], img.data[i + 2]);
};

// 在 (x, yc) 那一欄，往上下數同色連續列數。
function colHeight(img, x, yc, c, y0, y1) {
  if (cls(img, x, yc) !== c) return 0;
  let n = 1;
  for (let y = yc - 1; y >= y0 && cls(img, x, y) === c; y--) n++;
  for (let y = yc + 1; y <= y1 && cls(img, x, y) === c; y++) n++;
  return n;
}

// 中線上同色的連續區段（含頭尾，end 為不含）。
function runsOn(img, yc, xa, xb, wanted) {
  const runs = [];
  let s = -1, c = null;
  for (let x = xa; x <= xb; x++) {
    const k = x < img.width && x >= 0 ? cls(img, x, yc) : 'out';
    const w = wanted.includes(k) ? k : null;
    if (w && w === c) continue;
    if (c) runs.push({ cls: c, a: s, e: x });
    c = w; s = x;
  }
  if (c) runs.push({ cls: c, a: s, e: xb + 1 }); // 掃描終點仍在區段內
  return runs;
}

function maxHeight(img, run, yc, y0, y1) {
  let h = 0;
  for (let x = run.a; x < run.e; x++) h = Math.max(h, colHeight(img, x, yc, run.cls, y0, y1));
  return h;
}

const SPLIT_PX = 6;

// 回傳 { x（小節內 0–1）, type, r（填色半徑 px）, overlap }。
// 後面的音符被前面的壓住時，只露出右側弧線：以未被切到的那端（高度較小者）推回圓心。
export function findNotes(img, box) {
  const laneH = box.y1 - box.y0;
  const scale = laneH / REF_LANE;
  const yc = Math.round((box.y0 + box.y1) / 2);
  const w = box.x1 - box.x0;
  const pad = Math.ceil(12 * scale);
  const runs = runsOn(img, yc, Math.floor(box.x0) - pad, Math.ceil(box.x1) + pad, ['don', 'ka']);
  const out = [];
  for (const run of runs) {
    const h = maxHeight(img, run, yc, box.y0, box.y1);
    const big = h > laneH * 0.5;
    const R = (big ? 9 : 7) * scale;
    const width = run.e - run.a;
    const centres = [];
    let overlap = false;
    if (width > 2 * R + 3) {
      // 整團相連：依寬度均分（拆不開，標記重疊）
      overlap = true;
      const n = Math.max(2, Math.round((width - 2 * R) / SPLIT_PX) + 1);
      for (let i = 0; i < n; i++) centres.push(run.a + R + ((width - 2 * R) * i) / (n - 1));
    } else if (width >= 2 * R - 1) {
      centres.push((run.a + run.e) / 2);
    } else {
      overlap = width < R; // 露出不到半個填色圓：圓心靠推算，標記請人確認
      const hl = colHeight(img, run.a, yc, run.cls, box.y0, box.y1);
      const hr = colHeight(img, run.e - 1, yc, run.cls, box.y0, box.y1);
      centres.push(hr <= hl ? run.e - R : run.a + R);
    }
    const lower = run.cls === 'don' ? (big ? 'D' : 'd') : (big ? 'K' : 'k');
    for (const cx of centres) {
      if (cx < box.x0 - 3 || cx >= box.x1 - 3) continue;
      out.push({ x: Math.max(0, (cx - box.x0) / w), type: lower, r: R, overlap });
    }
  }
  return out;
}

// 長條：連打（黃，高 14）、大連打（黃，高 18）、氣球（橘）。回傳 { type, b0, x0, b1, x1 }（氣球另有 count，讀不到為 null），
// b 為小節索引（boxes 的順序），x 為小節內 0–1。跨行時右端碰到軌道盡頭、下一行左端碰到軌道起點即接續。
export function findSpans(img, boxes) {
  const spans = [];
  const byRow = new Map();
  boxes.forEach((b, i) => { if (!byRow.has(b.row)) byRow.set(b.row, []); byRow.get(b.row).push(i); });
  const locate = (idxs, x) => {
    let pick = idxs[idxs.length - 1];
    for (const i of idxs) if (x >= boxes[i].x0 - 3 && x < boxes[i].x1 - 3) { pick = i; break; }
    if (x < boxes[idxs[0]].x0 - 3) pick = idxs[0];
    const b = boxes[pick];
    return { b: pick, x: Math.min(1, Math.max(0, (x - b.x0) / (b.x1 - b.x0))) };
  };
  const spanOf = (s, end) => {
    const out = { type: s.type, b0: s.b, x0: s.x, b1: end.b, x1: end.x };
    if (s.type === 'balloon') out.count = s.count;
    return out;
  };
  let open = null;
  for (const idxs of [...byRow.values()]) {
    const first = boxes[idxs[0]], last = boxes[idxs[idxs.length - 1]];
    const scale = (first.y1 - first.y0) / REF_LANE;
    const yc = Math.round((first.y0 + first.y1) / 2);
    const rowStart = first.x0, rowEnd = last.x1;
    const ext = Math.ceil(12 * scale);
    let runs = runsOn(img, yc, Math.floor(rowStart) - ext, Math.ceil(rowEnd) + ext, ['roll', 'balloon']);
    // 氣球圓頭被文字切成數段：同色、間隔 ≤ 16px 者合併
    const merged = [];
    for (const r of runs) {
      const p = merged[merged.length - 1];
      if (p && p.cls === 'balloon' && r.cls === 'balloon' && r.a - p.e <= 16 * scale) p.e = r.e;
      else merged.push({ ...r });
    }
    // 太短的當雜訊；但跨行的長條可能只在行尾露出一小截、或在下一行開頭只剩一小截，要留著
    runs = merged.filter((r) => {
      const w = r.e - r.a;
      if (w >= 20 * scale) return true;
      if (w < 3 * scale) return false;
      return (r.a < rowEnd - 3 && r.e >= rowEnd - 3) || (!!open && r.a <= rowStart + 3);
    });
    let continued = false;
    for (const r of runs) {
      const h = maxHeight(img, r, yc, first.y0, first.y1);
      const type = r.cls === 'balloon' ? 'balloon' : (h > (first.y1 - first.y0) * 0.5 ? 'bigroll' : 'roll');
      const R = (type === 'bigroll' ? 9 : 7) * scale;
      let start;
      if (open && !continued && r.a <= rowStart + 3) { start = open; continued = true; }
      else {
        const cx = r.cls === 'balloon' ? r.a + 4 * scale : r.a + R;
        start = { type, ...locate(idxs, cx) };
        if (type === 'balloon') start.count = readCount(img, cx, yc);
      }
      if (r.e >= rowEnd - 3) { open = start; continue; }
      const end = locate(idxs, r.e - 7 * scale);
      spans.push(spanOf(start, end));
      if (start === open) open = null;
    }
    if (open && !continued && !runs.some((r) => r.e >= rowEnd - 3)) {
      spans.push(spanOf(open, { b: idxs[0] - 1, x: 1 }));
      open = null;
    }
  }
  return spans;
}
