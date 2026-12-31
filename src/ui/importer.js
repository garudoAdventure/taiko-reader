// 匯入流程：上傳 → 辨識 → 請 Claude 讀文字 → 總覽檢查 → 完成
import { createChart, validateChart, TPB } from '../model/chart.js';
import { buildTimeline, xAt } from '../model/timing.js';
import { recognize } from '../recognize/index.js';
import { RecognizeError } from '../recognize/layout.js';
import { drawRange, readColors } from './strip.js';
import { STRIP } from './geometry.js';
import { openMeasureEditor, handWrites } from './measureEditor.js';
import { openDialog } from './dialog.js';
import { withTimeout } from './songList.js';

const PER_ROW = 4;
const PPB = 60;
const CROP_PAD_TOP = 36;
const CROP_PAD_BOTTOM = 14;
const FLAG_LABEL = { overlap: '音符重疊', offgrid: '偏離格線', label: '文字讀取不一致', nobpm: '缺 BPM', marker: '標記讀取失敗', count: '氣球打數沒讀到' };

// ---- 純函式（有單元測試） ----

// 每 4 小節一組；換到下一列圖片就另起一組
export function groupMeasures(boxes, per = PER_ROW) {
  const groups = [];
  boxes.forEach((b, m) => {
    const g = groups[groups.length - 1];
    if (g && g.row === b.row && m - g.m0 < per) g.m1 = m;
    else groups.push({ m0: m, m1: m, row: b.row });
  });
  return groups;
}

// 原圖裁切範圍：組內小節的 x 範圍，加上軌道上方（標籤）與下方的邊界，夾在圖片內
export function cropRect(boxes, g, imgW, imgH) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let m = g.m0; m <= g.m1; m++) {
    const b = boxes[m];
    x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1);
  }
  const sx = Math.max(0, Math.floor(x0)), ex = Math.min(imgW, Math.ceil(x1));
  const sy = Math.max(0, Math.floor(y0 - CROP_PAD_TOP)), ey = Math.min(imgH, Math.ceil(y1 + CROP_PAD_BOTTOM));
  return { sx, sy, sw: ex - sx, sh: ey - sy };
}

// 組內每個小節在畫布上的 x 範圍（結果與原圖裁切共用，確保小節線對齊）
export function measureSlots(measures, g, ppb) {
  const out = [];
  let x = STRIP.pad;
  for (let m = g.m0; m <= g.m1; m++) {
    const w = measures[m].beats * ppb;
    out.push({ m, x, w });
    x += w;
  }
  return out;
}

// 點在總覽哪個小節：slots 來自 measureSlots；超出範圍就取最近的小節
export function measureAtX(slots, x) {
  if (!slots.length) return null;
  const hit = slots.find((s) => x >= s.x && x < s.x + s.w);
  if (hit) return hit.m;
  return x < slots[0].x ? slots[0].m : slots[slots.length - 1].m;
}

export function suspiciousList(flags, n) {
  return Object.keys(flags || {}).map(Number)
    .filter((m) => Number.isInteger(m) && m >= 0 && m < n && flags[m] && flags[m].length > 0)
    .sort((a, b) => a - b);
}

// dir = 1 下一個、-1 上一個；current 不一定在清單裡；繞回頭尾
export function stepSuspicious(list, current, dir) {
  if (!list.length) return null;
  if (dir >= 0) return list.find((m) => m > current) ?? list[0];
  return [...list].reverse().find((m) => m < current) ?? list[list.length - 1];
}

// 存檔的 source.boxes 是 [x0,y0,x1,y1,row]（舊檔沒有 row：x 往回跳就是下一列）。
// 還原成辨識時的 box 物件；格式不對或小節數對不上就回傳 null（不顯示原圖）
export function boxesFromSource(source, n) {
  const raw = source && source.boxes;
  if (!Array.isArray(raw) || raw.length !== n || n === 0) return null;
  const out = [];
  let row = 0;
  for (let i = 0; i < raw.length; i++) {
    const b = raw[i];
    if (!Array.isArray(b) || b.length < 4 || !b.slice(0, 4).every(Number.isFinite) || b[2] <= b[0] || b[3] <= b[1]) return null;
    if (Number.isFinite(b[4])) row = b[4];
    else if (i > 0 && b[0] < raw[i - 1][0]) row += 1;
    out.push({ x0: b[0], y0: b[1], x1: b[2], y1: b[3], row });
  }
  return out;
}

// 新匯入：沿用從原圖讀到的 BPM／HS 事件；確保第 1 小節開頭有事件、沒讀到 HS 就放 HS 1，
// 沒讀到 BPM 才標記缺 BPM（要使用者填）。不改動原稿
export function withStartEvent(draft) {
  const chart = structuredClone(draft);
  chart.flags ||= {};
  chart.events = Array.isArray(chart.events) ? chart.events : [];
  let first = chart.events.find((e) => e.m === 0 && e.t === 0);
  if (!first) { first = { m: 0, t: 0 }; chart.events.unshift(first); }
  if (!('hs' in first)) first.hs = 1;
  if (!(first.bpm > 0)) {
    (chart.flags[0] ||= []);
    if (!chart.flags[0].includes('nobpm')) chart.flags[0].push('nobpm');
  }
  return chart;
}

// 修改即時保存：debounce 後依序存檔；存檔中又有修改就接著再存一次。
// run() 回傳 { state: 'saved' | 'partial' | 'invalid', message? }；丟錯誤＝'error'
export function createAutosaver({ run, delay = 800, onState = () => {} }) {
  let timer = null, running = null, dirty = false, failed = false;
  async function loop() {
    while (dirty) {
      dirty = false; onState({ state: 'saving' });
      try {
        const r = await run();
        failed = r.state === 'invalid';
        onState(r);
      } catch (e) { failed = true; onState({ state: 'error', message: e && e.message ? e.message : String(e) }); }
    }
  }
  const kick = () => { if (!running) running = loop().finally(() => { running = null; }); return running; };
  return {
    touch() { dirty = true; clearTimeout(timer); timer = setTimeout(() => { timer = null; kick(); }, delay); },
    // 立刻存掉待存的修改並等它結束
    async flush() { if (timer) { clearTimeout(timer); timer = null; } if (dirty) kick(); if (running) await running; },
    // 不再存待存的修改，只等進行中的那次結束
    async settle() { if (timer) { clearTimeout(timer); timer = null; } dirty = false; failed = false; if (running) await running; },
    hasUnsaved: () => dirty || !!timer || failed,
  };
}

function loadImageCanvas(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        resolve(c);
      } catch (e) { reject(e); }
    };
    img.onerror = () => reject(new Error('原圖載入失敗'));
    img.src = url;
  });
}

// ---- 畫面 ----

function el(tag, cls, text, attrs) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}
const button = (label, cls, attrs) => el('button', `btn ${cls || ''}`.trim(), label, { type: 'button', ...attrs });

function field(label, input, cls) {
  const wrap = el('label', `imp-field ${cls || ''}`.trim());
  wrap.append(el('span', 'imp-label', label), input);
  return wrap;
}
function textInput(value, attrs) {
  const i = el('input', 'imp-input', null, { type: 'text', ...attrs });
  i.value = value ?? '';
  return i;
}

async function decodeToCanvas(file) {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width; canvas.height = bmp.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  return { canvas, img: ctx.getImageData(0, 0, canvas.width, canvas.height) };
}

// 重新匯入：沿用原本的譜（id、歌名、難度等），只換掉音符相關欄位；回傳新舊小節數。
// BPM／HS：原圖有讀到標記就換成新讀的；完全沒讀到、或有標記讀取失敗時沿用原本的（避免把手動設定清空）
export function replaceNotes(old, rec, source) {
  const draft = { ...structuredClone(old), measures: rec.measures, spans: rec.spans || [], flags: rec.flags || {}, source };
  const anyFailed = Object.values(rec.flags || {}).some((f) => f.includes('marker'));
  if (!anyFailed && Array.isArray(rec.events) && rec.events.length) {
    // 第 1 小節開頭沒讀到的 BPM／HS 沿用原本的，譜面才不會變成缺 BPM
    const events = structuredClone(rec.events);
    const oldFirst = (old.events || []).find((e) => e.m === 0 && e.t === 0) || {};
    let first = events.find((e) => e.m === 0 && e.t === 0);
    if (!first) { first = { m: 0, t: 0 }; events.unshift(first); }
    for (const f of ['bpm', 'hs']) if (!(f in first) && f in oldFirst) first[f] = oldFirst[f];
    draft.events = events;
  }
  return { draft, before: old.measures.length, after: rec.measures.length };
}

export function mountImporter(root, { repo, caps = {}, editSongId, replaceSongId } = {}) {
  let original = null; // 重新匯入時的原本譜面
  let alive = true, draft = null, tl = null, file = null, sourceCanvas = null, boxes = null, savedId = null;
  let groups = [], cards = [], susp = [], cur = -1, editor = null;
  let colors = readColors(document.documentElement);

  const wrap = el('div', 'importer');
  const bar = el('div', 'toolbar');
  const back = button('← 返回', 'back', { 'aria-label': '返回' });
  const saveState = el('span', 'imp-save', '', { role: 'status', 'aria-live': 'polite' });
  bar.append(back, el('h1', 'song-title', editSongId ? '編輯譜面' : replaceSongId ? '重新匯入譜面' : '匯入譜面'), saveState);

  // 編輯既有譜面：修改即時保存（只在 validateChart 通過時存）；新匯入：到「完成」才進 db
  const saver = editSongId ? createAutosaver({
    async run() {
      const problems = validateChart(draft);
      if (problems.length) return { state: 'invalid', message: problems[0] };
      const { handsError } = await persist();
      return handsError ? { state: 'partial', message: handsError } : { state: 'saved' };
    },
    onState(r) {
      if (!alive) return;
      saveState.classList.toggle('bad', r.state !== 'saved' && r.state !== 'saving');
      saveState.textContent = { saving: '儲存中…', saved: '已儲存', partial: r.message, invalid: `尚未儲存：${r.message}`, error: `無法儲存：${r.message}` }[r.state] || '';
    },
  }) : null;
  const touched = () => { if (saver) saver.touch(); };
  const unsaved = () => (saver ? saver.hasUnsaved() : !!draft && !savedId);

  // 儲存譜面，再整理手順標記（音符被修正掉之後對應的手順要一起處理）。手順整理失敗不代表譜面沒存
  async function persist() {
    const saved = await repo.saveChart(draft);
    try {
      const w = handWrites((await repo.listMarks(saved.id)).filter((k) => k.kind === 'hands' || k.kind === 'dots'), saved);
      await Promise.all([...w.put.map((d) => repo.putMark(d)), ...w.del.map((id) => repo.delMark(id))]);
    } catch (e) { return { saved, handsError: `譜面已儲存，但手順／紅藍點整理失敗：${e && e.message ? e.message : e}` }; }
    return { saved, handsError: null };
  }

  back.addEventListener('click', async () => {
    if (saver) await saver.flush();
    if (unsaved()) {
      const p = el('p', null, editSongId ? '目前的修改有問題，還沒有存到。離開會失去這些修改。'
        : replaceSongId ? '這次重新匯入還沒有儲存，離開後原本的譜面不會改變。' : '這次匯入還沒有儲存，離開會失去辨識與修正的結果。');
      const ok = await openDialog({ title: editSongId ? '放棄尚未儲存的修改？' : replaceSongId ? '放棄這次重新匯入？' : '放棄這次匯入？', body: p, actions: [{ label: '繼續編輯', value: 'stay', primary: true }, { label: '放棄', value: 'leave' }] });
      if (ok !== 'leave' || !alive) return;
    }
    // 編輯與重新匯入都是從那首歌進來的，返回就回到那首歌
    const from = editSongId || replaceSongId;
    location.hash = from ? `#song-${from}` : '';
  });
  const body = el('div', 'imp-body');
  wrap.append(bar, body);
  root.replaceChildren(wrap);

  const setBody = (...nodes) => body.replaceChildren(...nodes);

  // 1) 上傳
  function showUpload(message) {
    const input = el('input', 'imp-file', null, { type: 'file', accept: 'image/*', id: 'imp-file' });
    const drop = el('label', 'imp-drop', null, { for: 'imp-file' });
    drop.append(el('strong', null, '選擇譜面圖片，或把圖片拖到這裡'), el('span', 'imp-hint', replaceSongId
      ? `重新匯入「${original ? original.title : ''}」：會換掉音符，保留筆記與歌名、BPM／HS`
      : '請使用 wiki 的譜面圖，一首歌一張圖'));
    const err = el('p', 'imp-error', message || '', { role: 'alert' });
    err.hidden = !message;
    for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
    for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) start(f);
    });
    input.addEventListener('change', () => { const f = input.files && input.files[0]; if (f) start(f); });
    setBody(drop, input, err);
  }

  // 2) 辨識中
  function showProgress() {
    const status = el('p', 'imp-status', '讀取圖片…', { role: 'status' });
    const track = el('div', 'imp-bar', null, { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', 'aria-label': '辨識進度' });
    const fill = el('div', 'imp-bar-fill');
    track.append(fill);
    setBody(status, track);
    return {
      text(t) { status.textContent = t; },
      set(p) { const v = Math.round(Math.min(1, Math.max(0, p)) * 100); fill.style.width = `${v}%`; track.setAttribute('aria-valuenow', String(v)); },
    };
  }

  async function start(f) {
    file = f;
    const prog = showProgress();
    try {
      let decoded;
      try { decoded = await decodeToCanvas(f); } catch { if (alive) showUpload('無法讀取這個檔案，請選擇圖片檔（PNG／JPG）'); return; }
      if (!alive) return;
      sourceCanvas = decoded.canvas;
      prog.text('辨識譜面中…');
      let rec;
      try {
        rec = await recognize(decoded.img, (p) => { if (alive) prog.set(p); });
      } catch (e) {
        if (!alive) return;
        showUpload(e instanceof RecognizeError ? '這張圖片看起來不是 wiki 譜面圖' : `辨識時發生錯誤：${e && e.message ? e.message : e}`);
        return;
      }
      if (!alive) return;
      prog.set(1);
      boxes = rec.boxes;
      const source = { assetId: null, width: sourceCanvas.width, height: sourceCanvas.height, boxes: boxes.map((b) => [b.x0, b.y0, b.x1, b.y1, b.row]) };
      if (original) {
        const r = replaceNotes(original, rec, source);
        draft = r.draft; // 不經過 withStartEvent：沒讀到標記時 BPM／HS 沿用原本的
        showReview(r.before !== r.after
          ? `小節數和原本不同（原本 ${r.before}、這次 ${r.after}），筆記可能會錯位。確定要換掉就按完成，否則按返回放棄`
          : '已換上新辨識的音符，筆記會保留。檢查後按完成');
        return;
      }
      const base = createChart({ course: 'おに', level: 10 }); // 預設難度おに ★10，可在總覽修改
      base.measures = rec.measures; base.spans = rec.spans; base.flags = rec.flags; base.events = rec.events || [];
      draft = withStartEvent(base);
      draft.source = source;
      showReview('請填寫歌名與 BPM／HS（難度預設おに ★10）');
    } catch (e) {
      if (alive) showUpload(`發生錯誤：${e && e.message ? e.message : e}`);
    }
  }

  // 3) 總覽檢查
  function showReview(manualNote) {
    tl = buildTimeline(draft);
    groups = boxes ? groupMeasures(boxes, PER_ROW) : groupByCount(draft.measures.length);
    cur = -1;

    const head = el('div', 'imp-head');
    const fTitle = textInput(draft.title, { 'aria-label': '歌名', autocomplete: 'off' });
    const fCourse = textInput(draft.course, { 'aria-label': '難度', autocomplete: 'off' });
    const fLevel = textInput(draft.level ? String(draft.level) : '', { 'aria-label': '星數', inputmode: 'numeric', autocomplete: 'off' });
    const ev0 = () => draft.events[0];
    const fBpm = textInput(ev0() && ev0().bpm ? String(ev0().bpm) : '', { 'aria-label': '第 1 小節 BPM', inputmode: 'decimal', autocomplete: 'off', placeholder: '必填' });
    const fHs = textInput(ev0() && typeof ev0().hs === 'number' ? String(ev0().hs) : '1', { 'aria-label': '第 1 小節 HS', inputmode: 'decimal', autocomplete: 'off' });
    head.append(field('歌名', fTitle, 'wide'), field('難度', fCourse), field('星數', fLevel), field('BPM（第 1 小節）', fBpm), field('HS（第 1 小節）', fHs));

    const note = el('p', 'imp-note', manualNote || '', { role: 'status' });
    note.hidden = !manualNote;

    const nav = el('div', 'imp-nav');
    const count = el('span', 'imp-count', '', { 'aria-live': 'polite' });
    const bPrev = button('上一個', '', { 'aria-label': '上一個可疑小節' });
    const bNext = button('下一個可疑', '');
    const bEdit = button('修正小節', '', { 'aria-label': '修正目前或第一個小節' });
    const where = el('span', 'imp-where', '');
    nav.append(count, bPrev, bNext, bEdit, where);

    const list = el('div', 'imp-rows');
    const foot = el('div', 'imp-foot');
    const errs = el('ul', 'imp-errors');
    const done = button('完成', 'primary');
    const saveMsg = el('p', 'imp-error', '', { role: 'alert' });
    saveMsg.hidden = true;
    foot.append(done, errs, saveMsg);

    setBody(head, note, foot, nav, list);

    function refreshStatus() {
      susp = suspiciousList(draft.flags, draft.measures.length);
      count.textContent = `可疑小節：${susp.length} 個`;
      bNext.disabled = bPrev.disabled = susp.length === 0;
      if (!susp.includes(cur)) where.textContent = '';
      const problems = validateChart(draft);
      errs.replaceChildren(...problems.slice(0, 6).map((p) => el('li', null, p)));
      if (problems.length > 6) errs.append(el('li', null, `還有 ${problems.length - 6} 項…`));
      done.disabled = problems.length > 0;
    }

    function repaint() { cards.forEach(paintResult); }

    function applyHead() {
      draft.title = fTitle.value.trim();
      draft.course = fCourse.value.trim();
      const lv = Number(fLevel.value);
      draft.level = Number.isFinite(lv) && lv > 0 ? lv : 0;
      const bpm = Number(fBpm.value), hs = Number(fHs.value);
      const e = draft.events[0] && draft.events[0].m === 0 && draft.events[0].t === 0 ? draft.events[0] : (draft.events.unshift({ m: 0, t: 0 }), draft.events[0]);
      if (fBpm.value.trim() !== '' && Number.isFinite(bpm) && bpm > 0) e.bpm = bpm; else delete e.bpm;
      if (fHs.value.trim() !== '' && Number.isFinite(hs) && hs > 0) e.hs = hs; else delete e.hs;
      const fl = (draft.flags[0] ||= []);
      const i = fl.indexOf('nobpm');
      if (e.bpm > 0 && i >= 0) fl.splice(i, 1);
      else if (!(e.bpm > 0) && i < 0) fl.push('nobpm');
      if (!fl.length) delete draft.flags[0];
      tl = buildTimeline(draft);
      refreshStatus(); repaint(); touched();
    }
    for (const f of [fTitle, fCourse, fLevel, fBpm, fHs]) f.addEventListener('input', applyHead);

    // 每組一張卡：原圖裁切（上）與辨識結果（下），寬度對齊
    cards = groups.map((g) => {
      const card = el('section', 'imp-card', null, { 'aria-label': `第 ${g.m0 + 1}–${g.m1 + 1} 小節` });
      const cropCanvas = boxes && sourceCanvas ? el('canvas', 'imp-crop') : null;
      const resCanvas = el('canvas', 'imp-res');
      if (cropCanvas) card.append(cropCanvas);
      card.append(resCanvas);
      list.append(card);
      for (const cv of [cropCanvas, resCanvas]) {
        if (!cv) continue;
        cv.addEventListener('click', (e) => {
          const x = e.clientX - cv.getBoundingClientRect().left;
          const m = measureAtX(measureSlots(draft.measures, g, PPB), x);
          if (m !== null) openEditor(m);
        });
      }
      return { g, card, cropCanvas, resCanvas, cssW: 0 };
    });
    if (!boxes) list.prepend(el('p', 'imp-note', '原圖無法對照，只顯示辨識結果'));
    cards.forEach(paintCrop);

    function groupWidth(g) {
      return xAt(tl, tl.measureTick0[g.m1] + draft.measures[g.m1].beats * TPB, 'even', PPB) - xAt(tl, tl.measureTick0[g.m0], 'even', PPB) + STRIP.pad * 2;
    }

    function paintResult(c) {
      const { g, resCanvas } = c;
      const w = Math.ceil(groupWidth(g)), dpr = window.devicePixelRatio || 1;
      resCanvas.width = Math.round(w * dpr); resCanvas.height = Math.round(STRIP.height * dpr);
      resCanvas.style.width = `${w}px`; resCanvas.style.height = `${STRIP.height}px`;
      c.cssW = w;
      const ctx = resCanvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = colors.bg; ctx.fillRect(0, 0, w, STRIP.height);
      const originX = STRIP.pad - xAt(tl, tl.measureTick0[g.m0], 'even', PPB);
      const X = (m) => originX + xAt(tl, tl.measureTick0[m], 'even', PPB);
      for (let m = g.m0; m <= g.m1; m++) {
        if (!draft.flags[m] || !draft.flags[m].length) continue;
        const xs = X(m), xe = originX + xAt(tl, tl.measureTick0[m] + draft.measures[m].beats * TPB, 'even', PPB);
        ctx.fillStyle = '#ffe36b'; ctx.fillRect(xs, 0, xe - xs, STRIP.height);
      }
      drawRange(ctx, { chart: draft, tl, view: { mode: 'even', ppb: PPB, colors }, m0: g.m0, m1: g.m1, originX, height: STRIP.height });
    }

    function paintCrop(c) {
      if (!c.cropCanvas) return;
      const r = cropRect(boxes, c.g, sourceCanvas.width, sourceCanvas.height);
      const w = Math.ceil(groupWidth(c.g)), srcW = measureSlots(draft.measures, c.g, PPB).reduce((a, sl) => a + boxes[sl.m].x1 - boxes[sl.m].x0, 0), h = Math.max(1, Math.round(r.sh * (w - STRIP.pad * 2) / Math.max(1, srcW))), dpr = window.devicePixelRatio || 1;
      c.cropCanvas.width = Math.round(w * dpr); c.cropCanvas.height = Math.round(h * dpr);
      c.cropCanvas.style.width = `${w}px`; c.cropCanvas.style.height = `${h}px`;
      const ctx = c.cropCanvas.getContext('2d');
      ctx.fillStyle = colors.bg; ctx.fillRect(0, 0, c.cropCanvas.width, c.cropCanvas.height);
      // 逐小節繪製：原圖該小節的 x 範圍 → 結果使用的同一段 x 範圍，小節線一定對齊
      for (const slot of measureSlots(draft.measures, c.g, PPB)) {
        const b = boxes[slot.m];
        ctx.drawImage(sourceCanvas, b.x0, r.sy, b.x1 - b.x0, r.sh, slot.x * dpr, 0, slot.w * dpr, c.cropCanvas.height);
      }
    }

    function select(m) {
      cur = m;
      cards.forEach((c) => c.card.classList.toggle('cur', m >= c.g.m0 && m <= c.g.m1));
      const target = cards.find((c) => m >= c.g.m0 && m <= c.g.m1);
      if (target) target.card.scrollIntoView({ block: 'center' });
      showWhere();
    }
    function showWhere() {
      const fl = draft.flags[cur];
      where.textContent = cur >= 0 ? `第 ${cur + 1} 小節${fl && fl.length ? `：${fl.map((f) => FLAG_LABEL[f] || f).join('、')}` : ''}` : '';
    }
    function go(dir) {
      const m = stepSuspicious(susp, cur, dir);
      if (m === null) return;
      select(m);
      openEditor(m);
    }
    function openEditor(m) {
      if (editor) { editor.show(m); select(m); return; }
      select(m);
      editor = openMeasureEditor(wrap, {
        chart: draft, m, imageCanvas: sourceCanvas,
        onChange(mm) {
          tl = buildTimeline(draft);
          const c = cards.find((x) => mm >= x.g.m0 && mm <= x.g.m1);
          refreshStatus(); repaint(); if (c) paintCrop(c);
          showWhere(); touched();
        },
        onNavigate(mm) { select(mm); },
        onClose() { editor = null; },
      });
    }
    bNext.addEventListener('click', () => go(1));
    bPrev.addEventListener('click', () => go(-1));
    bEdit.addEventListener('click', () => openEditor(cur >= 0 ? cur : 0));

    done.addEventListener('click', async () => {
      if (savedId) { location.hash = `#song-${savedId}`; return; }
      if (validateChart(draft).length) return;
      done.disabled = true; done.textContent = '儲存中…'; saveMsg.hidden = true;
      try {
        if (saver) await saver.settle();
        const notes = [];
        // assets 可能晚到：按下完成時才讀 caps
        if (file && caps.assets && !draft.source.assetId) {
          try {
            const r = await caps.assets.upload(file);
            draft.source.assetId = typeof r === 'string' ? r : (r && (r.id ?? r.assetId)) ?? null;
          } catch { notes.push('已儲存。原圖上傳失敗，之後無法對照原圖'); }
        }
        if (!draft.title) draft.title = '未命名譜面';
        const result = await persist();
        savedId = result.saved.id;
        if (!alive) return;
        if (result.handsError) notes.push(result.handsError);
        if (notes.length) {
          // 已儲存，但讓使用者先看到提示再前往閱讀器
          saveMsg.textContent = notes.join('；');
          saveMsg.hidden = false;
          done.textContent = '前往閱讀器'; done.disabled = false;
          return;
        }
        location.hash = `#song-${savedId}`;
      } catch (e) {
        if (!alive) return;
        saveMsg.textContent = `無法儲存：${e && e.message ? e.message : e}`;
        saveMsg.hidden = false;
        done.textContent = '完成';
        refreshStatus();
      }
    });

    refreshStatus();
    repaint();
  }

  // 編輯既有譜面時沒有原圖框資料：每 4 小節一組
  function groupByCount(n) {
    const out = [];
    for (let m = 0; m < n; m += PER_ROW) out.push({ m0: m, m1: Math.min(n - 1, m + PER_ROW - 1), row: m / PER_ROW });
    return out;
  }

  if (editSongId) {
    setBody(el('p', 'imp-status', '載入譜面…', { role: 'status' }));
    repo.getChart(editSongId).then(async (c) => {
      if (!alive) return;
      if (!c) { setBody(el('p', 'imp-error', '找不到這首歌', { role: 'alert' })); return; }
      draft = structuredClone(c); draft.flags ||= {}; draft.events ||= [];
      // 原圖：找得到就載入並還原框；任何一步失敗就退回只顯示辨識結果
      let url = null;
      if (caps.assets && caps.assets.resolve) { try { url = await caps.assets.resolve(draft.source); } catch { url = null; } }
      if (!alive) return;
      const restored = boxesFromSource(draft.source, draft.measures.length);
      if (url && restored) {
        setBody(el('p', 'imp-status', '載入原圖…', { role: 'status' }));
        try { sourceCanvas = await withTimeout(loadImageCanvas(url), 15000); boxes = restored; } catch { sourceCanvas = null; boxes = null; }
        if (!alive) return;
      }
      showReview('');
      if (saver) saveState.textContent = '已儲存';
    }).catch((e) => { if (alive) setBody(el('p', 'imp-error', `無法讀取譜面：${e && e.message ? e.message : e}`, { role: 'alert' })); });
  } else if (replaceSongId) {
    setBody(el('p', 'imp-status', '載入譜面…', { role: 'status' }));
    repo.getChart(replaceSongId).then((c) => {
      if (!alive) return;
      if (!c) { setBody(el('p', 'imp-error', '找不到這首歌', { role: 'alert' })); return; }
      original = c;
      showUpload('');
    }).catch((e) => { if (alive) setBody(el('p', 'imp-error', `無法讀取譜面：${e && e.message ? e.message : e}`, { role: 'alert' })); });
  } else {
    showUpload('');
  }

  return {
    destroy() {
      alive = false;
      if (editor) editor.close();
      if (saver) saver.flush(); // 離開前把待存的修改存掉
      root.replaceChildren();
    },
  };
}
