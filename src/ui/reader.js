import { buildTimeline, measureAtTick } from '../model/timing.js';
import { createStrip } from './strip.js';
import { createPlayback } from './playback.js';
import { renderPanel, TABS } from './panels.js';
import { makeLog, isRetractable, RETRACT_MS } from '../model/annotations.js';
import { createUndo } from '../model/undo.js';
import { createAnnotator } from './annotate.js';
import { createSerialUndo, patchMarks } from './annotateState.js';
import { exportErrorMessage } from './songList.js';
import { exportSong } from '../store/transfer.js';

const PPB_MIN = 16, PPB_MAX = 180, PPB_DEFAULT = 60;
const PREF_KEY = 'taiko.reader.panel';

function loadPref() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    const ppb = Number.isFinite(p.ppb) ? Math.round(Math.min(PPB_MAX, Math.max(PPB_MIN, p.ppb))) : PPB_DEFAULT;
    return { tab: TABS.some((t) => t.id === p.tab) ? p.tab : 'practice', collapsed: !!p.collapsed, ppb };
  } catch { return { tab: 'practice', collapsed: false, ppb: PPB_DEFAULT }; }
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

export function mountReader(root, { repo, songId, caps = {} }) {
  const pref = loadPref();
  const view = { mode: 'game', ppb: pref.ppb, handMode: true, judge: true }; // 手順列永遠顯示，點音符即可標 L／R
  let chart = null, tl = null, marks = [], logs = [], strip = null, alive = true, annotator = null, unwatch = null;
  const undo = createUndo(50);
  const serial = createSerialUndo(undo, { onError: (e) => annotator && annotator.showError(e), onSettle: () => syncUndo() });

  const wrap = el('div', 'reader');
  const bar = el('div', 'toolbar');
  const back = button('← 返回', 'back', { 'aria-label': '返回歌曲清單' });
  back.addEventListener('click', () => { location.hash = ''; });
  const title = el('h1', 'song-title', '載入中…');
  const bMode = button('時間', 'mode-btn');
  const zoomGrp = el('div', 'seg', null, { role: 'group', 'aria-label': '縮放' });
  const bOut = button('－', 'seg-btn', { 'aria-label': '縮小' });
  const zoomLbl = el('span', 'zoom-lbl', '', { 'aria-live': 'polite' });
  const bIn = button('＋', 'seg-btn', { 'aria-label': '放大' });
  zoomGrp.append(bOut, zoomLbl, bIn);
  const bPlay = button('▶ 播放', 'play', { disabled: '', 'aria-pressed': 'false' });
  const bDiv = button('分隔線', '', { disabled: '', 'aria-pressed': 'false', title: '點軌道插入分隔線（32 分音符），點線刪除，拖曳線移動' });
  const bPrac = button('練習段', '', { disabled: '', 'aria-pressed': 'false', title: '在軌道上拖曳選取，新增練習段' });
  const bUndo = button('↶', '', { disabled: '', 'aria-label': '復原', title: '復原（Ctrl＋Z）' });
  const bRedo = button('↷', '', { disabled: '', 'aria-label': '重做', title: '重做（Ctrl＋Shift＋Z）' });
  const bMore = button('⋯', '', { 'aria-label': '更多', 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
  // 中間的控制項放進可橫向捲動的群組：標題先縮短（省略號），再不夠就捲動；← 與 ⋯ 固定在兩端、不會被裁掉
  const mid = el('div', 'tb-mid');
  mid.append(title, bMode, zoomGrp, bPlay, bDiv, bPrac, bUndo, bRedo);
  bar.append(back, mid, bMore);

  // 「⋯」選單：匯出、全螢幕、編輯譜面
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
    // 全螢幕：先試瀏覽器全螢幕（claude.ai 的框架可能不允許），不論成敗都進入專注模式
    const bFull = button('全螢幕', 'menu-item', { role: 'menuitem' });
    bFull.addEventListener('click', () => { closeMenu(); setFocus(true); });
    menu.append(bFull);
    const bEditChart = button('編輯譜面', 'menu-item', { role: 'menuitem' });
    bEditChart.addEventListener('click', () => { closeMenu(); location.hash = `#edit-${songId}`; });
    menu.append(bEditChart);
    wrap.append(menu);
    const r = bMore.getBoundingClientRect();
    menu.style.top = `${r.bottom + 4}px`;
    menu.style.right = `${Math.max(4, document.documentElement.clientWidth - r.right)}px`;
    bMore.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onMenuOutside, true);
    document.addEventListener('keydown', onMenuKey, true);
  });

  // 專注模式：隱藏工具列與下方面板，只留長條與浮動的播放／離開按鈕
  const focusBar = el('div', 'focus-bar');
  const fPlay = button('▶', 'play', { 'aria-label': '播放／暫停' });
  const fExit = button('✕', '', { 'aria-label': '離開全螢幕' });
  focusBar.append(fPlay, fExit);
  fPlay.addEventListener('click', () => bPlay.click());
  fExit.addEventListener('click', () => setFocus(false));
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  function setFocus(on) {
    wrap.classList.toggle('focus', on);
    const de = document.documentElement;
    if (on && !fsEl()) {
      const req = de.requestFullscreen || de.webkitRequestFullscreen;
      if (req) Promise.resolve().then(() => req.call(de)).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {});
    } else if (!on && fsEl()) {
      const ex = document.exitFullscreen || document.webkitExitFullscreen;
      if (ex) Promise.resolve(ex.call(document)).catch(() => {});
    }
    if (strip) strip.render();
  }
  function onFsChange() { if (!fsEl() && wrap.classList.contains('focus') && fsWasOn) setFocus(false); fsWasOn = !!fsEl(); }
  let fsWasOn = false;
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);

  const noticeHost = el('div', 'notice-host');
  const stripHost = el('div', 'strip-host');
  const panel = el('section', 'panel');
  const tabRow = el('div', 'tabs', null, { role: 'tablist' });
  const tabBtns = TABS.map((t) => {
    const b = el('button', 'tab', t.label, { type: 'button', role: 'tab', id: `tab-${t.id}` });
    b.addEventListener('click', () => { pref.tab = t.id; pref.collapsed = false; savePref(pref); syncPanel(); });
    tabRow.append(b);
    return b;
  });
  const bFold = el('button', 'tab-fold', '', { type: 'button' });
  bFold.addEventListener('click', () => { pref.collapsed = !pref.collapsed; savePref(pref); syncPanel(); });
  tabRow.append(bFold);
  const body = el('div', 'panel-body', null, { role: 'tabpanel' });
  panel.append(tabRow, body);
  wrap.append(bar, stripHost, noticeHost, panel, focusBar);
  root.replaceChildren(wrap);

  // 練習段分頁的畫面狀態（篩選、展開、剛記錄／可撤銷）
  const prac = { filter: 'all', expanded: new Set(), recent: new Map() };
  const pracTimers = new Set();
  const later = (fn, ms) => { const id = setTimeout(() => { pracTimers.delete(id); if (alive) fn(); }, ms); pracTimers.add(id); };
  const reportErr = (e) => { if (annotator) annotator.showError(e); };

  async function logPractice(rangeId, ok) {
    const log = makeLog(songId, rangeId, ok);
    const entry = { rangeId, addedAt: Date.now(), saved: false };
    logs = [...logs, log];
    prac.recent.set(log.id, entry);
    // 視窗從點下去算起，不等 db 回應
    later(() => { prac.recent.delete(log.id); syncPanel(); }, RETRACT_MS);
    syncPanel();
    try { await repo.addLog(log); } catch (e) {
      logs = logs.filter((l) => l.id !== log.id); prac.recent.delete(log.id);
      syncPanel(); reportErr(e); return;
    }
    entry.saved = true;
    syncPanel();
  }
  async function retractLog(id) {
    const log = logs.find((l) => l.id === id);
    const e = prac.recent.get(id);
    if (!log || !e || !e.saved || !isRetractable(e.addedAt, Date.now())) return;
    logs = logs.filter((l) => l.id !== id); prac.recent.delete(id);
    syncPanel();
    try { await repo.delLog(id); } catch (err) { logs = [...logs, log]; syncPanel(); reportErr(err); }
  }
  async function saveMemo(id, memo) {
    const old = logs.find((l) => l.id === id);
    if (!old || (old.memo || '') === memo) return;
    const next = { ...old, memo };
    logs = logs.map((l) => (l.id === id ? next : l));
    try { await repo.addLog(next); } catch (e) { logs = logs.map((l) => (l.id === id ? old : l)); reportErr(e); }
  }

  function syncPanel() {
    tabBtns.forEach((b, i) => {
      const on = TABS[i].id === pref.tab;
      b.setAttribute('aria-selected', String(on));
      b.classList.toggle('on', on);
    });
    body.setAttribute('aria-labelledby', `tab-${pref.tab}`);
    body.hidden = pref.collapsed;
    panel.classList.toggle('collapsed', pref.collapsed);
    bFold.textContent = pref.collapsed ? '▲' : '▼';
    bFold.setAttribute('aria-label', pref.collapsed ? '展開面板' : '收合面板');
    bFold.setAttribute('aria-expanded', String(!pref.collapsed));
    // 正在輸入備註時不重畫，免得打到一半被洗掉
    if (pref.tab === 'practice' && document.activeElement && document.activeElement.classList.contains('prac-memo') && body.contains(document.activeElement)) return;
    if (!pref.collapsed) renderPanel(body, pref.tab, {
      chart, marks, logs, songId, caps, repo, practice: prac, rerender: syncPanel, later,
      onStatus: (id, st) => annotator && annotator.setStatus(id, st),
      onLog: logPractice, onRetract: retractLog, onMemo: saveMemo,
      onJump: (m) => { if (strip) { stopPlay(); strip.scrollToMeasure(m); noteSet(); } },
      onEditNote: (m) => annotator && annotator.editMeasureNote(m),
      onEditRange: (id) => annotator && annotator.editRange(id),
      onDelete: (id) => annotator && annotator.removeMark(id),
    });
  }

  function syncToolbar() {
    const game = view.mode === 'game';
    bMode.textContent = game ? '時間' : '等寬';
    bMode.setAttribute('aria-label', game ? '長帶模式：時間比例，按下切換為等寬' : '長帶模式：等寬，按下切換為時間比例');
    bMode.title = bMode.getAttribute('aria-label');
    zoomLbl.textContent = `${view.ppb}`;
    bOut.disabled = view.ppb <= PPB_MIN;
    bIn.disabled = view.ppb >= PPB_MAX;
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
    fPlay.textContent = on ? '⏸' : '▶';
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

  function setMode(mode) {
    if (!strip || mode === view.mode) return;
    const m = judgeMeasure(), tick = strip.judgeTick();
    view.mode = mode;
    strip.render();
    if (playback.isPlaying()) scrollToTick(tick); else { strip.scrollToMeasure(m); noteSet(); }
    syncToolbar();
  }

  function setPpb(next) {
    const ppb = Math.round(Math.min(PPB_MAX, Math.max(PPB_MIN, next)));
    if (!strip || ppb === view.ppb) return;
    const tick = strip.judgeTick();
    view.ppb = ppb;
    pref.ppb = ppb; savePref(pref);
    strip.render();
    strip.scrollToTick(tick);
    noteSet();
    syncToolbar();
  }

  bMode.addEventListener('click', () => setMode(view.mode === 'game' ? 'even' : 'game'));
  bOut.addEventListener('click', () => setPpb(view.ppb / 1.25));
  bIn.addEventListener('click', () => setPpb(view.ppb * 1.25));

  // Ctrl＋滾輪縮放
  stripHost.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setPpb(view.ppb * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });

  // 雙指捏合
  let pinch = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  stripHost.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) pinch = { d: dist(e.touches), ppb: view.ppb };
  }, { passive: true });
  stripHost.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 2 || !pinch) return;
    if (e.cancelable) e.preventDefault();
    const d = dist(e.touches);
    if (pinch.d > 0 && d > 0) setPpb(pinch.ppb * (d / pinch.d));
  }, { passive: false });
  const endPinch = (e) => { if (e.touches.length < 2) pinch = null; };
  stripHost.addEventListener('touchend', endPinch, { passive: true });
  stripHost.addEventListener('touchcancel', endPinch, { passive: true });

  // 工具模式：分隔線／練習段（同時只開一種；Esc 或再按一次離開）
  function setTool(t) {
    view.tool = t && view.tool !== t ? t : null;
    for (const [b, id] of [[bDiv, 'divider'], [bPrac, 'practice']]) {
      b.classList.toggle('on', view.tool === id);
      b.setAttribute('aria-pressed', String(view.tool === id));
    }
    stripHost.classList.toggle('tool-divider', view.tool === 'divider');
    stripHost.classList.toggle('tool-practice', view.tool === 'practice');
  }
  bDiv.addEventListener('click', () => { if (strip) setTool('divider'); });
  bPrac.addEventListener('click', () => { if (strip) setTool('practice'); });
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
      const [c, mk, lg] = await Promise.all([repo.getChart(songId), repo.listMarks(songId), repo.listLogs(songId)]);
      if (!alive) return;
      if (!c) { title.textContent = '找不到這首歌'; return; }
      chart = c; marks = mk || []; logs = lg || []; tl = buildTimeline(chart);
      title.textContent = [chart.title, chart.course && `${chart.course}${chart.level ? `★${chart.level}` : ''}`].filter(Boolean).join('　');
      title.title = title.textContent;
      strip = createStrip(stripHost, { getChart: () => chart, getTimeline: () => tl, getMarks: () => marks, getView: () => view });
      // 播放中點小節號碼不記錄（避免之後暫停再播放跳回去）；只有暫停狀態下的點擊才當作起點
      annotator = createAnnotator({
        repo, songId, strip, undo, host: noticeHost, getView: () => view, getChart: () => chart, getTimeline: () => tl,
        getMarks: () => marks, setMarks: (list) => { marks = list; },
        onChange: () => { syncUndo(); syncPanel(); },
      });
      // 播放中所有點擊都不動作；暫停時點號碼＝記錄起點並開筆記
      strip.on('tap', (hit) => {
        if (playback.isPlaying()) return;
        if (hit && hit.kind === 'number') lastNumberTap = hit.m;
        annotator.handleTap(hit);
      });
      strip.on('longpress', (hit) => { if (!playback.isPlaying()) annotator.handleLongPress(hit); });
      strip.on('dragnumbers', (range) => { if (!playback.isPlaying()) annotator.handleDragNumbers(range); });
      strip.on('dragpractice', (range) => { if (!playback.isPlaying()) annotator.handleDragPractice(range); });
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
      bPlay.disabled = false; bDiv.disabled = false; bPrac.disabled = false;
      strip.render();
      syncToolbar();
      syncPanel();
      api.strip = strip; api.view = view;
    } catch (err) {
      if (alive) title.textContent = `無法讀取譜面：${err && err.message ? err.message : err}`;
    }
  })();

  const api = {
    strip: null, view,
    destroy() { alive = false; document.removeEventListener('keydown', onToolKey); document.removeEventListener('fullscreenchange', onFsChange); document.removeEventListener('webkitfullscreenchange', onFsChange); if (fsEl()) { const ex = document.exitFullscreen || document.webkitExitFullscreen; if (ex) Promise.resolve(ex.call(document)).catch(() => {}); } pracTimers.forEach(clearTimeout); playback.pause(); closeMenu(); if (unwatch) unwatch(); if (annotator) annotator.destroy(); if (strip) strip.destroy(); document.removeEventListener('keydown', onKey); document.removeEventListener('keydown', onUndoKey); root.replaceChildren(); },
  };
  return api;
}
