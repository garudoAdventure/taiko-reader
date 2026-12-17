import { buildTimeline, xAt, measureAtTick } from '../model/timing.js';
import { createStrip, JUDGE_AT } from './strip.js';
import { STRIP } from './geometry.js';
import { createPlayback } from './playback.js';
import { renderPanel, TABS } from './panels.js';

const PPB_MIN = 12, PPB_MAX = 120, PPB_DEFAULT = 40;
const PREF_KEY = 'taiko.reader.panel';

function loadPref() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return { tab: TABS.some((t) => t.id === p.tab) ? p.tab : 'practice', collapsed: !!p.collapsed };
  } catch { return { tab: 'practice', collapsed: false }; }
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
  const view = { mode: 'game', ppb: PPB_DEFAULT, handMode: false, judge: true };
  const pref = loadPref();
  let chart = null, tl = null, marks = [], strip = null, alive = true;

  const wrap = el('div', 'reader');
  const bar = el('div', 'toolbar');
  const back = button('← 返回', 'back', { 'aria-label': '返回歌曲清單' });
  back.addEventListener('click', () => { location.hash = ''; });
  const title = el('h1', 'song-title', '載入中…');
  const modeGrp = el('div', 'seg', null, { role: 'group', 'aria-label': '長帶模式' });
  const bGame = button('時間比例', 'seg-btn');
  const bEven = button('等寬', 'seg-btn');
  modeGrp.append(bGame, bEven);
  const zoomGrp = el('div', 'seg', null, { role: 'group', 'aria-label': '縮放' });
  const bOut = button('－', 'seg-btn', { 'aria-label': '縮小' });
  const zoomLbl = el('span', 'zoom-lbl', '', { 'aria-live': 'polite' });
  const bIn = button('＋', 'seg-btn', { 'aria-label': '放大' });
  zoomGrp.append(bOut, zoomLbl, bIn);
  const bPlay = button('▶ 播放', 'play', { disabled: '', 'aria-pressed': 'false' });
  const bHands = button('手順', '', { disabled: '' });
  const bMore = button('⋯', '', { 'aria-label': '更多', 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
  bar.append(back, title, modeGrp, zoomGrp, bPlay, bHands, bMore);

  // 「⋯」選單：匯出、編輯譜面（之後的任務啟用）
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
    for (const label of ['匯出', '編輯譜面']) menu.append(button(label, 'menu-item', { role: 'menuitem', disabled: '' }));
    wrap.append(menu);
    const r = bMore.getBoundingClientRect();
    menu.style.top = `${r.bottom + 4}px`;
    menu.style.right = `${Math.max(4, document.documentElement.clientWidth - r.right)}px`;
    bMore.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onMenuOutside, true);
    document.addEventListener('keydown', onMenuKey, true);
  });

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
  wrap.append(bar, stripHost, panel);
  root.replaceChildren(wrap);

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
    if (!pref.collapsed) renderPanel(body, pref.tab, { chart, marks, songId, caps, repo });
  }

  function syncToolbar() {
    bGame.classList.toggle('on', view.mode === 'game');
    bEven.classList.toggle('on', view.mode === 'even');
    bGame.setAttribute('aria-pressed', String(view.mode === 'game'));
    bEven.setAttribute('aria-pressed', String(view.mode === 'even'));
    zoomLbl.textContent = `${view.ppb}`;
    bOut.disabled = view.ppb <= PPB_MIN;
    bIn.disabled = view.ppb >= PPB_MAX;
  }

  const visibleWidth = () => stripHost.querySelector('.strip-scroll')?.clientWidth || 0;
  // scrollLeft 會被瀏覽器對齊到裝置像素，判定線可能落在小節起點下方一點點，加 epsilon 修正
  const JUDGE_EPS = 0.5;
  const judgeMeasure = () => measureAtTick(tl, strip.judgeTick() + JUDGE_EPS);

  // 記下程式最後一次設定的捲動位置：之後的 scroll 事件若差超過 1px，就是使用者自己捲的
  let lastSetX = 0;
  const noteSet = () => { lastSetX = strip.getScrollX(); };
  const scrollToTick = (tick) => { strip.setScrollX(xAt(tl, tick, view.mode, view.ppb) + STRIP.pad - JUDGE_AT * visibleWidth()); noteSet(); };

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
    if (from >= tl.totalTicks - 1) from = 0;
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
    strip.render();
    strip.setScrollX(xAt(tl, tick, view.mode, ppb) + STRIP.pad - JUDGE_AT * visibleWidth());
    noteSet();
    syncToolbar();
  }

  bGame.addEventListener('click', () => setMode('game'));
  bEven.addEventListener('click', () => setMode('even'));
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

  syncToolbar();
  syncPanel();

  (async () => {
    try {
      const [c, mk] = await Promise.all([repo.getChart(songId), repo.listMarks(songId)]);
      if (!alive) return;
      if (!c) { title.textContent = '找不到這首歌'; return; }
      chart = c; marks = mk || []; tl = buildTimeline(chart);
      title.textContent = [chart.title, chart.course && `${chart.course}${chart.level ? `★${chart.level}` : ''}`].filter(Boolean).join('　');
      strip = createStrip(stripHost, { getChart: () => chart, getTimeline: () => tl, getMarks: () => marks, getView: () => view });
      // 播放中點小節號碼不記錄（避免之後暫停再播放跳回去）；只有暫停狀態下的點擊才當作起點
      strip.on('tap', (hit) => { if (hit && hit.kind === 'number' && !playback.isPlaying()) lastNumberTap = hit.m; });
      // 後備偵測：輸入事件白名單以外的捲動（空白鍵、PageDown、觸控板、捲軸拖曳、輔助科技）
      strip.on('scroll', ({ x }) => { if (playback.isPlaying() && Math.abs(x - lastSetX) > 1) stopPlay(); });
      bPlay.disabled = false;
      strip.render();
      syncPanel();
      api.strip = strip; api.view = view;
    } catch (err) {
      if (alive) title.textContent = `無法讀取譜面：${err && err.message ? err.message : err}`;
    }
  })();

  const api = {
    strip: null, view,
    destroy() { alive = false; playback.pause(); closeMenu(); document.removeEventListener('keydown', onKey); root.replaceChildren(); },
  };
  return api;
}
