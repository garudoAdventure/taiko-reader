import { buildTimeline, measureAtTick, xAt } from '../model/timing.js';
import { createStrip } from './strip.js';
import { createOverview } from './overview.js';
import { createPlayback } from './playback.js';
import { renderPanel } from './panels.js';
import { createUndo } from '../model/undo.js';
import { createAnnotator } from './annotate.js';
import { createSerialUndo, patchMarks } from './annotateState.js';
import { exportErrorMessage } from './songList.js';
import { exportSong } from '../store/transfer.js';
import { rangeSpan } from '../model/annotations.js';

// 每拍基本寬度（HS 1）；「時間」模式再乘上各段的 HS 與這首歌自己的 HS 倍率
const PPB = 90;
const PREF_KEY = 'taiko.reader.panel';
// 整條譜面的縮放（所有歌共用）：100% 為最大，只能縮小看更多範圍
const SCALE_MIN = 0.5, SCALE_STEP = 0.1;
const clampScale = (v) => Math.round(Math.min(1, Math.max(SCALE_MIN, v)) * 10) / 10;
// 每首歌的 HS 倍率（存在這台裝置）：0.5～4，每次 0.1
const HS_KEY = 'taiko.reader.hs', HS_MIN = 0.5, HS_MAX = 4, HS_STEP = 0.1;
const clampHs = (v) => Math.round(Math.min(HS_MAX, Math.max(HS_MIN, v)) * 10) / 10;
function loadSongHs(id) {
  try { const v = JSON.parse(localStorage.getItem(HS_KEY) || '{}')[id]; return Number.isFinite(v) ? clampHs(v) : 1; } catch { return 1; }
}
function saveSongHs(id, v) {
  try {
    const all = JSON.parse(localStorage.getItem(HS_KEY) || '{}');
    if (v === 1) delete all[id]; else all[id] = v;
    localStorage.setItem(HS_KEY, JSON.stringify(all));
  } catch { /* 無法存取 localStorage 時略過 */ }
}

function loadPref() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    const scale = Number.isFinite(p.scale) ? clampScale(p.scale) : 1;
    return { scale, overviewFolded: !!p.overviewFolded };
  } catch { return { scale: 1, overviewFolded: false }; }
}
function savePref(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* 無法存取 localStorage 時略過 */ } }

function el(tag, cls, text, attrs) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}
const button = (label, cls, attrs) => el('button', `btn ${cls || ''}`.trim(), label, { type: 'button', ...attrs });

// 編輯列的圖示（固定字串，不含使用者資料）
const svg = (inner, extra = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" ${extra}>${inner}</svg>`;
const STROKE = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const ICONS = {
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>', STROKE),
  done: svg('<path d="M5 12l5 5 9-10"/>', STROKE),
  divider: svg('<path d="M12 3v4M12 10v4M12 17v4"/>', STROKE),
  practice: svg('<rect x="3" y="7" width="18" height="10" rx="2"/>', STROKE),
  dots: svg('<circle cx="8" cy="12" r="5" fill="var(--don)" stroke="var(--card)" stroke-width="1.5"/><circle cx="16" cy="12" r="5" fill="var(--ka)" stroke="var(--card)" stroke-width="1.5"/>'),
  count: svg('<path d="M4 14v4h16v-4"/><path d="M10 5h4l-3 6"/>', STROKE),
  undo: svg('<path d="M9 7L4 12l5 5"/><path d="M4 12h11a5 5 0 0 1 0 10h-3"/>', STROKE),
  redo: svg('<path d="M15 7l5 5-5 5"/><path d="M20 12H9a5 5 0 0 0 0 10h3"/>', STROKE),
};
function iconButton(icon, label, cls, attrs) {
  const b = el('button', cls, null, { type: 'button', ...attrs });
  b.innerHTML = ICONS[icon];
  if (label) b.append(el('span', null, label));
  return b;
}

export function mountReader(root, { repo, songId, caps = {} }) {
  const pref = loadPref();
  let songHs = loadSongHs(songId);
  // 長帶一律照時間比例（'game'）；等寬（'even'）只剩匯入畫面的預覽在用
  // mirror：鏡像（紅藍互換），只在這次開啟有效、不存檔
  const view = { mode: 'game', ppb: PPB * songHs, scale: pref.scale, mirror: false };
  let chart = null, tl = null, marks = [], strip = null, alive = true, annotator = null, unwatch = null, overview = null;
  const undo = createUndo(50);
  const serial = createSerialUndo(undo, { onError: (e) => annotator && annotator.showError(e), onSettle: () => syncUndo() });

  const wrap = el('div', 'reader');
  const bar = el('div', 'toolbar');
  const back = button('← 返回', 'back', { 'aria-label': '返回歌曲清單' });
  back.addEventListener('click', () => { location.hash = ''; });
  const title = el('h1', 'song-title', '載入中…');
  const hsGrp = el('div', 'seg', null, { role: 'group', 'aria-label': '這首歌的 HS' });
  const bHsDown = button('－', 'seg-btn', { 'aria-label': 'HS 減 0.1' });
  const hsLbl = el('span', 'hs-lbl', '', { 'aria-live': 'polite' });
  const bHsUp = button('＋', 'seg-btn', { 'aria-label': 'HS 加 0.1' });
  hsGrp.append(bHsDown, hsLbl, bHsUp);
  const zoomGrp = el('div', 'seg', null, { role: 'group', 'aria-label': '譜面縮放' });
  const bZoomOut = button('－', 'seg-btn', { 'aria-label': '縮小譜面' });
  const zoomLbl = el('span', 'hs-lbl', '', { 'aria-live': 'polite' });
  const bZoomIn = button('＋', 'seg-btn', { 'aria-label': '放大譜面' });
  zoomGrp.append(bZoomOut, zoomLbl, bZoomIn);
  // 鏡像開關（紅藍互換），不存檔
  const bMirror = button('鏡像', '', { 'aria-pressed': 'false', title: '鏡像：紅藍互換（不存檔，離開這首歌就恢復）' });
  bMirror.addEventListener('click', () => setMirror(!view.mirror));
  const bPlay = button('▶ 播放', 'play', { disabled: '', 'aria-pressed': 'false' });
  const bEdit = iconButton('edit', '編輯', 'btn edit-btn', { disabled: '', 'aria-pressed': 'false' });
  // 編輯模式：長帶正下方的工具列，一次只能選一個工具
  const tool = (icon, label, title) => iconButton(icon, label, 'tool', { 'aria-pressed': 'false', title });
  const bDiv = tool('divider', '分隔線', '點軌道插入分隔線（32 分音符），點線刪除，拖曳線移動');
  const bPrac = tool('practice', '練習段', '在軌道上拖曳選取，新增練習段');
  const bDots = tool('dots', '紅藍點', '點音符標紅點／藍點（一下打掉的音符）：紅 → 藍 → 取消');
  const bCount = tool('count', '數字', '在軌道上拖過一段音符，標記共幾顆；點括號可修改');
  const bUndo = iconButton('undo', null, 'btn flat', { disabled: '', 'aria-label': '復原', title: '復原（Ctrl＋Z）' });
  const bRedo = iconButton('redo', null, 'btn flat', { disabled: '', 'aria-label': '重做', title: '重做（Ctrl＋Shift＋Z）' });
  const editBar = el('nav', 'edit-bar', null, { 'aria-label': '筆記工具' });
  editBar.hidden = true;
  editBar.append(bPrac, bDiv, bDots, bCount, el('span', 'edit-sep'), bUndo, bRedo);
  const bMore = button('⋯', '', { 'aria-label': '更多', 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
  // 中間的控制項放進可橫向捲動的群組：標題先縮短（省略號），再不夠就捲動；← 與「編輯」「⋯」固定在兩端、不會被裁掉
  const mid = el('div', 'tb-mid');
  mid.append(title, hsGrp, zoomGrp, bMirror, bPlay);
  bar.append(back, mid, bEdit, bMore);

  // 「⋯」選單：匯出、編輯譜面
  let menu = null;
  function closeMenu() {
    if (!menu) return;
    menu.remove(); menu = null;
    bMore.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onMenuOutside, true);
    document.removeEventListener('keydown', onMenuKey, true);
  }
  function onMenuOutside(e) { if (menu && !menu.contains(e.target) && e.target !== bMore) closeMenu(); }
  function onMenuKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); bMore.focus(); } }
  bMore.addEventListener('click', () => {
    if (menu) { closeMenu(); return; }
    menu = el('div', 'menu', null, { role: 'menu' });
    // downloads 能力可能晚到：每次開選單才看；沒有就不顯示匯出
    if (caps.downloads) {
      const bExport = button('匯出', 'menu-item', { role: 'menuitem' });
      bExport.addEventListener('click', async () => {
        closeMenu();
        try { await exportSong(repo, caps.downloads, songId); } catch (e) {
          const text = exportErrorMessage(e);
          if (text && alive && annotator) annotator.showText(text);
        }
      });
      menu.append(bExport);
    }
    const bEditChart = button('編輯譜面', 'menu-item', { role: 'menuitem' });
    bEditChart.addEventListener('click', () => { closeMenu(); location.hash = `#edit-${songId}`; });
    menu.append(bEditChart);
    const bReimport = button('重新匯入譜面', 'menu-item', { role: 'menuitem', title: '上傳新圖重新辨識，換掉音符、保留筆記' });
    bReimport.addEventListener('click', () => { closeMenu(); location.hash = `#reimport-${songId}`; });
    menu.append(bReimport);
    wrap.append(menu);
    const r = bMore.getBoundingClientRect();
    menu.style.top = `${r.bottom + 4}px`;
    menu.style.right = `${Math.max(4, document.documentElement.clientWidth - r.right)}px`;
    bMore.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onMenuOutside, true);
    document.addEventListener('keydown', onMenuKey, true);
  });

  const noticeHost = el('div', 'notice-host');
  const overviewHost = el('div', 'overview-host');
  // 總覽右端的收起／展開按鈕；收起後只剩一條細列，狀態記在偏好裡
  const bOvFold = el('button', 'overview-fold', '', { type: 'button' });
  const syncOverviewFold = () => {
    overviewHost.classList.toggle('folded', pref.overviewFolded);
    bOvFold.textContent = pref.overviewFolded ? '▾ 總覽' : '▴';
    bOvFold.setAttribute('aria-label', pref.overviewFolded ? '展開整首總覽' : '收起整首總覽');
    bOvFold.setAttribute('aria-expanded', String(!pref.overviewFolded));
  };
  bOvFold.addEventListener('click', () => { pref.overviewFolded = !pref.overviewFolded; savePref(pref); syncOverviewFold(); });
  overviewHost.append(bOvFold);
  syncOverviewFold();
  const stripHost = el('div', 'strip-host');
  const panel = el('section', 'panel');
  const body = el('div', 'panel-body', null, { role: 'region', 'aria-label': '練習段' });
  panel.append(body);
  wrap.append(bar, overviewHost, stripHost, editBar, noticeHost, panel);
  root.replaceChildren(wrap);

  // 練習段面板的畫面狀態（開著的難易度選單、正在改名的練習段）
  const prac = { prioOpen: null, renaming: null, offMenu: null };

  function syncPanel() {
    // 正在改名時不重畫（例如雲端同步進來），免得打到一半被洗掉
    if (prac.renaming && document.activeElement && document.activeElement.classList.contains('prac-rename') && body.contains(document.activeElement)) return;
    renderPanel(body, {
      chart, marks, practice: prac, rerender: syncPanel,
      // 練習段預覽的間距跟長帶一樣（隨 HS）；以 HS 1 的拍數為單位
      previewX: tl ? (tick) => xAt(tl, tick, view.mode, view.ppb) / PPB : undefined,
      onStatus: (id, st) => annotator && annotator.setStatus(id, st),
      onPriority: (id, p) => annotator && annotator.setPriority(id, p),
      onRename: (id, text) => annotator && annotator.rename(id, text),
      // 跳到練習段：段落起點（含小節中間的位置）放在畫面左邊 10%
      onJump: (r) => {
        if (!strip) return;
        const sp = rangeSpan(tl, r);
        if (!sp) return;
        stopPlay(); strip.scrollToTick(sp.s, 0.1); noteSet();
      },
      onEditRange: (id) => annotator && annotator.editRange(id),
    });
  }

  function syncToolbar() {
    hsLbl.textContent = `HS ${songHs.toFixed(1)}`;
    bHsDown.disabled = songHs <= HS_MIN;
    bHsUp.disabled = songHs >= HS_MAX;
    zoomLbl.textContent = `${Math.round(view.scale * 100)}%`;
    bZoomOut.disabled = view.scale <= SCALE_MIN;
    bZoomIn.disabled = view.scale >= 1;
    syncUndo();
  }
  function syncUndo() {
    bUndo.disabled = !strip || serial.isBusy() || !serial.canUndo();
    bRedo.disabled = !strip || serial.isBusy() || !serial.canRedo();
  }
  bUndo.addEventListener('click', () => serial.undo());
  bRedo.addEventListener('click', () => serial.redo());

  // scrollLeft 會被瀏覽器對齊到裝置像素，判定線可能落在小節起點下方一點點，加 epsilon 修正
  const JUDGE_EPS = 0.5;
  const judgeMeasure = () => measureAtTick(tl, strip.judgeTick() + JUDGE_EPS);

  // 記下程式最後一次設定的捲動位置：之後的 scroll 事件若差超過 1px，就是使用者自己捲的
  let lastSetX = 0;
  const noteSet = () => { lastSetX = strip.getScrollX(); };
  const scrollToTick = (tick) => { strip.scrollToTick(tick); noteSet(); };

  // 播放：每個影格由時鐘換算 tick，再把該 tick 對到判定線
  let lastNumberTap = null;
  const playback = createPlayback({
    getTimeline: () => tl,
    onTick: (tick) => { scrollToTick(tick); syncPlay(); },
  });
  let shownPlaying = null;
  function syncPlay() {
    const on = playback.isPlaying();
    if (on === shownPlaying) return;
    shownPlaying = on;
    bPlay.textContent = on ? '⏸ 暫停' : '▶ 播放';
    bPlay.setAttribute('aria-pressed', String(on));
  }
  function startPlay() {
    let from = lastNumberTap != null ? tl.measureTick0[Math.min(lastNumberTap, tl.measureTick0.length - 1)] : strip.judgeTick();
    lastNumberTap = null;
    if (from >= tl.totalTicks - 48) from = 0; // 一拍內視為已到結尾（捲動寬度取整可能差幾個 tick）
    scrollToTick(from);
    playback.play(from);
    syncPlay();
  }
  // 任何方式暫停（或使用者互動）都會作廢「剛點過的小節號碼」
  function stopPlay() { lastNumberTap = null; if (playback.isPlaying()) playback.pause(); syncPlay(); }
  bPlay.addEventListener('click', () => { if (!strip) return; if (playback.isPlaying()) stopPlay(); else startPlay(); });

  // 使用者自己捲動長帶就暫停（程式捲動不會觸發這些輸入事件）
  const userScrolled = stopPlay;
  stripHost.addEventListener('wheel', (e) => { if (!e.ctrlKey) userScrolled(); }, { passive: true });
  stripHost.addEventListener('touchmove', (e) => { if (e.touches.length === 1) userScrolled(); }, { passive: true });
  stripHost.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) stopPlay(); }, true);

  // 這首歌的 HS 倍率：音符間距（與播放捲動速度）跟著放大縮小，判定線上的位置不變
  // fromRepo：從（雲端）設定讀到的值，只套用不回存
  function setSongHs(next, fromRepo = false) {
    const v = clampHs(next);
    if (!strip || v === songHs) return;
    const tick = strip.judgeTick();
    songHs = v; saveSongHs(songId, v);
    if (!fromRepo && repo.putSongPref) repo.putSongPref({ id: songId, hs: v }).catch(() => {});
    view.ppb = PPB * v;
    strip.render();
    strip.scrollToTick(tick);
    noteSet();
    syncToolbar();
    syncPanel();
  }
  // 鏡像：根元素加 data-mirror，CSS 對調 --don／--ka，長帶、總覽與練習段預覽都跟著換色
  function setMirror(on) {
    view.mirror = on;
    document.documentElement.toggleAttribute('data-mirror', on);
    bMirror.classList.toggle('on', on);
    bMirror.setAttribute('aria-pressed', String(on));
    if (strip) strip.render();
    syncPanel();
  }
  // 譜面縮放：整條長帶（音符、軌道、文字）等比縮小，判定線上的位置不變
  function setScale(next) {
    const v = clampScale(next);
    if (!strip || v === view.scale) return;
    const tick = strip.judgeTick();
    view.scale = v; pref.scale = v; savePref(pref);
    strip.render();
    strip.scrollToTick(tick);
    noteSet();
    syncToolbar();
  }
  bZoomOut.addEventListener('click', () => setScale(view.scale - SCALE_STEP));
  bZoomIn.addEventListener('click', () => setScale(view.scale + SCALE_STEP));
  bHsDown.addEventListener('click', () => setSongHs(songHs - HS_STEP));
  bHsUp.addEventListener('click', () => setSongHs(songHs + HS_STEP));

  // 編輯模式：開了才出現工具列；結束時選著的工具一併取消
  let editing = false;
  function setEditing(on) {
    editing = on;
    if (!on) setTool(null);
    editBar.hidden = !on;
    bEdit.classList.toggle('on', on);
    bEdit.setAttribute('aria-pressed', String(on));
    bEdit.innerHTML = ICONS[on ? 'done' : 'edit'];
    bEdit.append(el('span', null, on ? '完成' : '編輯'));
    bEdit.title = on ? '結束編輯' : '編輯筆記（分隔線、練習段、紅藍點、數字）';
  }
  bEdit.addEventListener('click', () => { if (strip) setEditing(!editing); });
  setEditing(false);

  // 工具：分隔線／練習段／數字／紅藍點（同時只開一種；選別的會切換過去；Esc 或再按一次取消）
  function setTool(t) {
    view.tool = editing && t && view.tool !== t ? t : null;
    for (const [b, id] of [[bDiv, 'divider'], [bPrac, 'practice'], [bCount, 'count'], [bDots, 'dots']]) {
      b.classList.toggle('on', view.tool === id);
      b.setAttribute('aria-pressed', String(view.tool === id));
    }
    stripHost.classList.toggle('tool-divider', view.tool === 'divider');
    stripHost.classList.toggle('tool-practice', view.tool === 'practice');
    stripHost.classList.toggle('tool-count', view.tool === 'count');
    stripHost.classList.toggle('tool-dots', view.tool === 'dots');
  }
  bDiv.addEventListener('click', () => { if (strip) setTool('divider'); });
  bPrac.addEventListener('click', () => { if (strip) setTool('practice'); });
  bCount.addEventListener('click', () => { if (strip) setTool('count'); });
  bDots.addEventListener('click', () => { if (strip) setTool('dots'); });
  function onToolKey(e) {
    if (e.key !== 'Escape' || !view.tool || document.querySelector('.dlg-backdrop')) return;
    e.preventDefault(); setTool(null);
  }
  document.addEventListener('keydown', onToolKey);

  // 鍵盤 ← → 跳一小節
  function onKey(e) {
    if (!strip || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (document.querySelector('.dlg-backdrop')) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    userScrolled();
    const m = judgeMeasure();
    const atStart = strip.judgeTick() + JUDGE_EPS <= tl.measureTick0[m] + 1;
    const next = e.key === 'ArrowRight' ? m + 1 : atStart ? m - 1 : m;
    strip.scrollToMeasure(next);
    noteSet();
  }
  document.addEventListener('keydown', onKey);

  // Ctrl＋Z 復原、Ctrl＋Shift＋Z（或 Ctrl＋Y）重做；輸入框與對話框內交給瀏覽器
  function onUndoKey(e) {
    if (!strip || e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    if (document.querySelector('.dlg-backdrop')) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    if (k === 'y' || e.shiftKey) serial.redo(); else serial.undo();
  }
  document.addEventListener('keydown', onUndoKey);

  syncToolbar();
  syncPanel();

  (async () => {
    try {
      const [c, mk] = await Promise.all([repo.getChart(songId), repo.listMarks(songId)]);
      if (!alive) return;
      if (!c) { title.textContent = '找不到這首歌'; return; }
      chart = c; marks = mk || []; tl = buildTimeline(chart);
      title.textContent = [chart.title, chart.course && `${chart.course}${chart.level ? `★${chart.level}` : ''}`].filter(Boolean).join('　');
      title.title = title.textContent;
      strip = createStrip(stripHost, { getChart: () => chart, getTimeline: () => tl, getMarks: () => marks, getView: () => view });
      overview = createOverview(overviewHost, { strip, getChart: () => chart, getTimeline: () => tl, getMarks: () => marks, getView: () => view, onPress: stopPlay });
      // 播放中點小節號碼不記錄（避免之後暫停再播放跳回去）；只有暫停狀態下的點擊才當作起點
      annotator = createAnnotator({
        repo, songId, strip, undo, host: noticeHost, getView: () => view, getChart: () => chart, getTimeline: () => tl,
        getMarks: () => marks, setMarks: (list) => { marks = list; },
        onChange: () => { syncUndo(); syncPanel(); },
      });
      // 播放中所有點擊都不動作；暫停時點號碼＝記錄起點並開筆記
      strip.on('tap', (hit) => {
        if (playback.isPlaying()) return;
        if (hit && hit.kind === 'number' && !view.tool) lastNumberTap = hit.m;
        annotator.handleTap(hit);
      });
      strip.on('longpress', (hit) => { if (!playback.isPlaying()) annotator.handleLongPress(hit); });
      strip.on('dragnumbers', (range) => { if (!playback.isPlaying()) annotator.handleDragNumbers(range); });
      strip.on('dragpractice', (range) => { if (!playback.isPlaying()) annotator.handleDragPractice(range); });
      strip.on('dragcount', (range) => { if (!playback.isPlaying()) annotator.handleDragCount(range); });
      strip.on('counttap', ({ id }) => { if (!playback.isPlaying()) annotator.editCount(id); });
      strip.on('countcancel', () => annotator.cancelCountDrag());
      strip.on('dividertap', (ev) => { if (!playback.isPlaying()) annotator.toggleDivider(ev); });
      strip.on('dividermove', ({ id, pos }) => { if (!playback.isPlaying()) annotator.moveDivider(id, pos); });
      strip.on('dividermoveend', ({ id, pos }) => { annotator.moveDividerEnd(id, playback.isPlaying() ? null : pos); });
      strip.on('resizerange', ({ id, range }) => { if (!playback.isPlaying()) annotator.handleResize(id, range); });
      strip.on('resizeend', ({ id, range }) => { annotator.handleResizeEnd(id, playback.isPlaying() ? null : range); });
      unwatch = repo.watchMarks ? repo.watchMarks(songId, (list) => {
        const next = patchMarks(marks, list);
        if (next !== marks) { marks = next; strip.render(); syncPanel(); }
      }, (e) => annotator.showError(e)) : null;
      // 後備偵測：輸入事件白名單以外的捲動（空白鍵、PageDown、觸控板、捲軸拖曳、輔助科技）
      strip.on('scroll', ({ x }) => { if (playback.isPlaying() && Math.abs(x - lastSetX) > 1) stopPlay(); });
      bPlay.disabled = false; bEdit.disabled = false;
      strip.render();
      syncToolbar();
      syncPanel();
      api.strip = strip; api.view = view;
      // HS 倍率：先用這台裝置記的值顯示，再以帳號裡的設定為準（同步用）
      if (repo.getSongPref) repo.getSongPref(songId).then((p) => { if (alive && p && Number.isFinite(p.hs)) setSongHs(p.hs, true); }).catch(() => {});
    } catch (err) {
      if (alive) title.textContent = `無法讀取譜面：${err && err.message ? err.message : err}`;
    }
  })();

  const api = {
    strip: null, view,
    destroy() { alive = false; document.documentElement.removeAttribute('data-mirror'); document.removeEventListener('keydown', onToolKey); playback.pause(); closeMenu(); if (unwatch) unwatch(); if (annotator) annotator.destroy(); if (overview) overview.destroy(); if (strip) strip.destroy(); document.removeEventListener('keydown', onKey); document.removeEventListener('keydown', onUndoKey); root.replaceChildren(); },
  };
  return api;
}
