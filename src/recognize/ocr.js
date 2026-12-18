// 請 Claude 讀圖上的文字（HS、BPM、氣球打數、歌名）。小節號碼對外一律 1 起算。

export function chunkRows(boxes, maxRows = 8) {
  const byRow = new Map();
  boxes.forEach((b, i) => {
    const r = byRow.get(b.row) || { row: b.row, first: i + 1, last: i + 1, y1: b.y1 };
    r.first = Math.min(r.first, i + 1);
    r.last = Math.max(r.last, i + 1);
    r.y1 = Math.max(r.y1, b.y1);
    byRow.set(b.row, r);
  });
  const rows = [...byRow.values()].sort((a, b) => a.row - b.row);
  const chunks = [];
  let prevBottom = 0;
  for (let i = 0; i < rows.length; i += maxRows) {
    const part = rows.slice(i, i + maxRows);
    const last = part[part.length - 1];
    chunks.push({ y0: prevBottom, y1: last.y1, mFirst: part[0].first, mLast: last.last });
    prevBottom = last.y1;
  }
  return chunks;
}

export function buildOcrPrompt(chunk, isFirst) {
  const lines = [
    '這是太鼓達人譜面圖片的一段（由上到下，每列軌道上方有標示）。請只讀取文字，不要判斷音符。',
    `本段的小節號碼範圍是第 ${chunk.mFirst} 到第 ${chunk.mLast} 小節（小節號碼印在每個小節左上角，從 1 起算）。`,
    '紅色數字是 HS（流速倍率，例如 0.75、.5、1）；藍色數字是 BPM。',
    '橘色長條（氣球）左端的數字是氣球需要的打數。',
    '請列出每個出現 HS 或 BPM 標示的小節（measure 為該標示所在小節的號碼；沒有標示的欄位省略）。',
  ];
  if (isFirst) {
    lines.push('本段包含圖片最上方的標題區，請一併讀出歌名（title）、難度名稱（course，例如 おに）與星數（level，數字）。');
  } else {
    lines.push('本段不需要歌名與難度，title、course、level 請省略。');
  }
  lines.push(
    '只回傳 JSON，不要任何說明文字，格式如下：',
    '{ "title": "", "course": "", "level": 0, "labels": [{ "measure": 1, "hs": 1, "bpm": 120 }], "balloons": [{ "measure": 1, "count": 10 }] }',
    '沒有的項目請給空陣列。',
  );
  return lines.join('\n');
}

function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  return Number(s);
}

export function parseOcr(value, mFirst, mLast) {
  const out = { labels: [], balloons: [] };
  if (!value || typeof value !== 'object') return out;
  if (typeof value.title === 'string' && value.title.trim()) out.title = value.title.trim();
  if (typeof value.course === 'string' && value.course.trim()) out.course = value.course.trim();
  const level = num(value.level);
  if (level !== null && level > 0) out.level = level;
  const inRange = (m) => Number.isInteger(m) && m >= mFirst && m <= mLast;
  for (const l of Array.isArray(value.labels) ? value.labels : []) {
    if (!l || typeof l !== 'object') continue;
    const measure = num(l.measure);
    if (!inRange(measure)) continue;
    const hs = num(l.hs), bpm = num(l.bpm);
    const item = { measure };
    if (hs !== null && hs > 0) item.hs = hs;
    if (bpm !== null && bpm > 0) item.bpm = bpm;
    if (item.hs !== undefined || item.bpm !== undefined) out.labels.push(item);
  }
  for (const b of Array.isArray(value.balloons) ? value.balloons : []) {
    if (!b || typeof b !== 'object') continue;
    const measure = num(b.measure), count = num(b.count);
    if (!inRange(measure) || count === null || !Number.isInteger(count) || count <= 0) continue;
    out.balloons.push({ measure, count });
  }
  return out;
}

export function mergeOcr(draft, results) {
  const chart = structuredClone(draft);
  chart.flags ||= {};
  const addFlag = (m, f) => { (chart.flags[m] ||= []); if (!chart.flags[m].includes(f)) chart.flags[m].push(f); };
  const byM = new Map();
  const balloons = new Map();
  for (const r of results || []) {
    if (!r) continue;
    if (r.failed) for (let m = r.failed.mFirst - 1; m <= r.failed.mLast - 1; m++) if (m >= 0 && m < chart.measures.length) addFlag(m, 'label');
    if (r.title && !chart.title) chart.title = r.title;
    if (r.course && !chart.course) chart.course = r.course;
    if (r.level && !chart.level) chart.level = r.level;
    for (const l of r.labels || []) {
      const m = l.measure - 1;
      const ev = byM.get(m) || { m, t: 0 };
      for (const k of ['hs', 'bpm']) {
        if (l[k] === undefined) continue;
        if (ev[k] === undefined) ev[k] = l[k];
        else if (ev[k] !== l[k]) addFlag(m, 'label');
      }
      byM.set(m, ev);
    }
    for (const b of r.balloons || []) {
      const m = b.measure - 1;
      if (balloons.has(m) && balloons.get(m) !== b.count) addFlag(m, 'label');
      else balloons.set(m, b.count);
    }
  }
  const events = [...byM.values()].sort((a, b) => a.m - b.m);
  if (!(events[0]?.m === 0 && events[0].bpm > 0)) {
    addFlag(0, 'nobpm');
    if (events[0]?.m === 0) events[0].hs ??= 1;
    else events.unshift({ m: 0, t: 0, hs: 1 });
  }
  chart.events = events;
  for (const s of chart.spans || []) {
    if (s.type === 'balloon' && (s.count == null) && balloons.has(s.m0)) s.count = balloons.get(s.m0);
  }
  return chart;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function toPng(c) {
  if (typeof c.convertToBlob === 'function') return c.convertToBlob({ type: 'image/png' });
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
}

// 讀不到的段落：留下空結果並記錄範圍，mergeOcr 會把這些小節標成「文字讀取不一致」請使用者檢查。
// 只有每一段都失敗（或被中止）才回傳 null。signal 中止時立刻停手，不再花使用者的用量
export async function readText(sample, canvas, boxes, { signal } = {}) {
  if (!sample) return null;
  const chunks = chunkRows(boxes);
  const results = [];
  let okCount = 0, denied = false;
  for (let i = 0; i < chunks.length; i++) {
    if (signal && signal.aborted) return null;
    const ch = chunks[i];
    // 使用者不同意（或授權被撤銷）就不要每一段再問一次
    if (denied) { results.push({ labels: [], balloons: [], failed: { mFirst: ch.mFirst, mLast: ch.mLast } }); continue; }
    try {
      const h = Math.max(1, Math.round(ch.y1 - ch.y0));
      const c = makeCanvas(canvas.width, h);
      c.getContext('2d').drawImage(canvas, 0, ch.y0, canvas.width, h, 0, 0, canvas.width, h);
      const blob = await toPng(c);
      const opts = { images: [blob], modelTier: 'default' };
      if (signal) opts.signal = signal;
      const value = await sample.json(buildOcrPrompt(ch, i === 0), opts);
      results.push(parseOcr(value, ch.mFirst, ch.mLast));
      okCount++;
    } catch (e) {
      if (signal && signal.aborted) return null;
      console.warn(`讀取第 ${ch.mFirst}–${ch.mLast} 小節的文字失敗：${(e && (e.code || e.message)) || e}`);
      if (e && (e.code === 'not_granted' || e.code === 'revoked')) denied = true;
      results.push({ labels: [], balloons: [], failed: { mFirst: ch.mFirst, mLast: ch.mLast } });
    }
  }
  return chunks.length && okCount === 0 ? null : results;
}
