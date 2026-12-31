// 讀軌道上方的變速標記：紅色 HS（例 HS0.75）、藍色 BPM（例 BPM166.5）。只用陣列運算，瀏覽器與 Node 通用。
// 實測（四張範例圖）：點陣字高 5px，幾乎無抗鋸齒；HS 頂端在軌道上框上方 18px、BPM 在 12px，兩行可上下緊貼。
// 標記太密時會上下錯開，高的那組再往上 12px（HS 頂端 30px、BPM 24px，見 spdoto_x_2.png 第 13 小節）。
// 字元間空 1–2 欄，「.」左側可空到 5 欄；不同標記間距遠大於 6 欄。文字左緣＝事件位置 + 1px。
// 讀錯比沒讀更糟：任何一個字比對不上，該標記就不算，小節列入 failed。

// 範本：每個字 5 列，由上而下，以空白分隔；# 為有色。
const GLYPHS = {
  H: '#..# #..# #### #..# #..#',
  S: '.### #... .##. ...# ###.',
  B: '###. #..# ###. #..# ###.',
  P: '###. #..# ###. #... #...',
  M: '#...# ##.## #.#.# #...# #...#',
  0: '#### #..# #..# #..# ####',
  1: '.#. ##. .#. .#. ###',
  2: '#### ...# #### #... ####',
  3: '#### ...# .### ...# ####',
  4: '..#. #.#. #.#. #### ..#.',
  5: '#### #... #### ...# ####',
  6: '###. #... #### #..# ####',
  7: '#### #..# ...# ...# ...#',
  8: '#### #..# #### #..# ####',
  9: '#### #..# #### ...# .###',
  '.': '. . . . #',
};

// 字形 → 欄位字串（每欄由上而下 5 個 0/1，欄與欄以 | 相接）
const BY_KEY = new Map();
for (const [ch, pat] of Object.entries(GLYPHS)) {
  const rows = pat.split(' ');
  const cols = [];
  for (let x = 0; x < rows[0].length; x++) cols.push(rows.map((r) => (r[x] === '#' ? '1' : '0')).join(''));
  BY_KEY.set(cols.join('|'), ch);
}

const H = 5;          // 字高
const ABOVE = 32;     // 在軌道上框上方多少列內找字
const WORD_GAP = 6;   // 空欄超過這個數就是另一個標記
const SAME_X = 4;     // HS 與 BPM 左緣相差在此之內視為同一位置（文字寬約 20px 以上，不同事件不會這麼近）
const EMPTY = '0'.repeat(H);

const COLORS = [
  { field: 'hs', prefix: 'HS', is: (r, g, b) => r > 200 && g < 60 && b < 60 },
  { field: 'bpm', prefix: 'BPM', is: (r, g, b) => b > 200 && r < 60 && g < 60 },
];

const NUM = /^\d+(\.\d+)?$/;

// 一條 5 列高的文字帶 → [{ left, text | null }]；text 為 null 表示有字比對不上。
function readBand(img, y0, is, xa = 0, xb = img.width) {
  const { width, data } = img;
  const col = (x) => {
    let s = '';
    for (let y = y0; y < y0 + H; y++) {
      const i = (y * width + x) * 4;
      s += is(data[i], data[i + 1], data[i + 2]) ? '1' : '0';
    }
    return s;
  };
  const words = [];
  let word = null, ch = [], gap = Infinity;
  const endChar = () => {
    if (!ch.length) return;
    const c = BY_KEY.get(ch.join('|'));
    if (c === undefined) word.bad = true; else word.text += c;
    ch = [];
  };
  for (let x = xa; x < xb; x++) {
    const s = col(x);
    if (s === EMPTY) { gap++; continue; }
    if (gap > WORD_GAP) {
      if (word) { endChar(); words.push(word); }
      word = { left: x, text: '', bad: false };
    } else if (gap > 0) endChar();
    ch.push(s);
    gap = 0;
  }
  if (word) { endChar(); words.push(word); }
  return words.map((w) => ({ left: w.left, text: w.bad ? null : w.text }));
}

// 氣球圓頭裡的打數（黑字，與標記同一套字形）：cx＝圓頭中心、yc＝軌道中線。讀不出來回傳 null。
// 實測：數字頂端在中線上方 3px，反鋸齒的角最亮到 54，和圓頭外框一樣暗，所以從外框（中心左 8px）右邊一格開始掃。
const isInk = (r, g, b) => r < 60 && g < 60 && b < 60;
export function readCount(img, cx, yc) {
  const x = Math.round(cx);
  const words = readBand(img, yc - 3, isInk, Math.max(0, x - 7), Math.min(img.width, x + 13));
  if (words.length !== 1 || !/^\d+$/.test(words[0].text || '')) return null;
  return Number(words[0].text) || null;
}

// 連續正好 H 列含有該色的區段起點（排除標題大字這類較高的文字）。
function bandsIn(img, ya, yb, is) {
  const { width, data } = img;
  const has = (y) => {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (is(data[i], data[i + 1], data[i + 2])) return true;
    }
    return false;
  };
  const out = [];
  for (let y = ya; y <= yb; y++) {
    if (!has(y)) continue;
    let e = y;
    while (e + 1 <= yb && has(e + 1)) e++;
    if (e - y + 1 === H) out.push(y);
    y = e;
  }
  return out;
}

export function readMarkers(img, boxes) {
  const byRow = new Map();
  boxes.forEach((b, i) => { if (!byRow.has(b.row)) byRow.set(b.row, []); byRow.get(b.row).push(i); });
  const found = []; // { b, px, field?, value?, bad }
  for (const idxs of byRow.values()) {
    const top = boxes[idxs[0]].y0;
    const ya = Math.max(0, top - ABOVE), yb = top - 1;
    const locate = (px) => {
      let pick = idxs[idxs.length - 1];
      for (const i of idxs) if (px >= boxes[i].x0 - 3 && px < boxes[i].x1 - 3) { pick = i; break; }
      if (px < boxes[idxs[0]].x0 - 3) pick = idxs[0];
      return pick;
    };
    for (const { field, prefix, is } of COLORS) {
      for (const y of bandsIn(img, ya, yb, is)) {
        for (const w of readBand(img, y, is)) {
          const px = w.left - 1;
          const num = w.text && w.text.startsWith(prefix) ? w.text.slice(prefix.length) : null;
          const ok = num !== null && NUM.test(num) && Number(num) > 0;
          found.push({ b: locate(px), px, field, value: ok ? Number(num) : null, bad: !ok });
        }
      }
    }
  }
  const failed = [...new Set(found.filter((f) => f.bad).map((f) => f.b))].sort((a, b) => a - b);
  // 同一小節、同一位置的 HS 與 BPM 合併
  const merged = [];
  for (const f of found.filter((k) => !k.bad).sort((p, q) => p.b - q.b || p.px - q.px)) {
    const prev = merged[merged.length - 1];
    if (prev && prev.b === f.b && Math.abs(prev.px - f.px) <= SAME_X && !(f.field in prev.vals)) prev.vals[f.field] = f.value;
    else merged.push({ b: f.b, px: f.px, vals: { [f.field]: f.value } });
  }
  const marks = merged.map(({ b, px, vals }) => {
    const box = boxes[b];
    // 小節開頭的標記（最常見）直接算 0，避免小節線中心的半像素誤差
    const x = Math.abs(px - box.x0) <= SAME_X ? 0 : Math.min(Math.max((px - box.x0) / (box.x1 - box.x0), 0), 0.999);
    const out = { b, x };
    if ('bpm' in vals) out.bpm = vals.bpm;
    if ('hs' in vals) out.hs = vals.hs;
    return out;
  });
  return { marks, failed };
}
