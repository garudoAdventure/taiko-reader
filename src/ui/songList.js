import { openDialog } from './dialog.js';
import { authErrorMessage } from '../store/cloud.js';
import { PRIORITIES, PRIORITY_LABEL, PRIORITY_COLOR, STATUSES, STATUS_LABEL } from '../model/annotations.js';
import { normalizeTags, collectTags, songPriority, TAG_MAX } from '../model/songInfo.js';

const READ_TIMEOUT_MS = 10000;

// 只認簡單 hash（#import、#song-<id>、#edit-<id>），絕不用 #/
export function parseRoute(hash) {
  const h = String(hash || '').replace(/^#/, '');
  if (h === '') return { name: 'list' };
  if (h === 'import') return { name: 'import' };
  const m = /^(song|edit|reimport)-([A-Za-z0-9_.~:@+-]+)$/.exec(h);
  if (m) return { name: m[1], id: m[2] };
  return { name: 'unknown' };
}

// 排序方式：難易度（prio），或某個練習段狀態的數量（todo／doing／done）
export const SORT_KEYS = ['prio', ...STATUSES];
const defaultDesc = (key) => key !== 'prio'; // 難易度預設易 → 難；數量預設多 → 少

// 依選的方式排；同分再依難易度易 → 難，再依更新時間新到舊、缺時間排最後
// practice：Map<songId, 數量>（見 countPractice）。依數量排時，沒有練習段的歌不管方向一律排最後
// 更新時間是本地 'YYYY-MM-DD HH:mm'，字串比較即可
export function sortSongs(songs, { key = 'prio', desc = defaultDesc(key), practice = new Map() } = {}) {
  const prio = (s) => PRIORITIES.indexOf(songPriority(s));
  const sign = desc ? -1 : 1;
  return [...songs].sort((a, b) => {
    if (key !== 'prio') {
      const m = practice.get(a.id), n = practice.get(b.id);
      if (!m !== !n) return m ? -1 : 1;
      if (m && m[key] !== n[key]) return sign * (m[key] - n[key]);
    }
    const d = prio(a) - prio(b);
    if (d) return key === 'prio' ? sign * d : d;
    const x = a.updatedAt || '', y = b.updatedAt || '';
    return x < y ? 1 : x > y ? -1 : 0;
  });
}

// 標籤篩選：選了多個就要全部都有；沒選＝全部
export function filterByTags(songs, tags) {
  const want = [...tags];
  return want.length ? songs.filter((s) => { const have = normalizeTags(s.tags); return want.every((t) => have.includes(t)); }) : songs;
}

// 排序方式記在這台裝置；標籤篩選只記到關掉 App 為止（從歌曲回到清單時還在）
const SORT_STORE = 'taiko-list-sort';
function loadSort() {
  try {
    const v = JSON.parse(localStorage.getItem(SORT_STORE) || 'null');
    if (v && SORT_KEYS.includes(v.key) && typeof v.desc === 'boolean') return { key: v.key, desc: v.desc };
  } catch { /* 無法存取 localStorage 時用預設 */ }
  return { key: 'prio', desc: false };
}
function saveSort(v) { try { localStorage.setItem(SORT_STORE, JSON.stringify(v)); } catch { /* 無法存取 localStorage 時略過 */ } }
const picked = new Set();

const el = (tag, cls, text, attrs) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const button = (label, cls, attrs) => el('button', `btn ${cls || ''}`.trim(), label, { type: 'button', ...attrs });

// 只有「正在等 repo 的清單」在 repo 到了（null → 非 null）才重跑路由；
// 其他畫面不能因為晚到的能力被重掛（會毀掉匯入中的工作、播放與復原紀錄）
export function shouldReroute(waiting, repo) { return !!(waiting && repo); }

export function withTimeout(promise, ms) {
  let timer;
  const t = new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('timeout'), { timeout: true })), ms); });
  return Promise.race([promise, t]).finally(() => clearTimeout(timer));
}

// 工具列圖示（固定字串，不含使用者資料）
const icon = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const CLOUD = '<path d="M7 19a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.5 1.1A4 4 0 0 1 17.5 19z"/>';
const ICONS = {
  sort: icon('<path d="M4 7h16M7 12h10M10 17h4"/>'),
  signIn: icon(`${CLOUD}`),
  synced: icon(`${CLOUD}<path d="M9.3 14l2 2 3.6-3.8"/>`),
};

const STATE_TEXT = {
  loading: '載入中…',
};

// ctx：{ repo, caps, state }，state 為 'loading'｜'ready'｜'failed'；main.js 在能力到齊後更新 ctx 並呼叫 refresh()
export function mountSongList(root, ctx, { message = '' } = {}) {
  let practice = new Map(); // 每首歌的練習段數量
  let sort = loadSort(), controlsOpen = false;
  const pracRows = new Map(); // songId → 卡片上顯示長條與數量的區塊
  let alive = true, songs = null, loadError = '', loading = false, notice = message, noticeKind = message ? 'info' : '';

  const wrap = el('div', 'songlist');
  const bar = el('div', 'toolbar');
  const heading = el('h1', 'song-title', '太鼓譜面閱讀器');
  const bNew = button('匯入新譜面', 'primary');
  bNew.addEventListener('click', () => { location.hash = '#import'; });
  // 雲端同步（只有獨立 App 且設定了 Firebase 才有 ctx.sync）
  const bSync = button('', 'bar-btn');
  bSync.addEventListener('click', () => (ctx.sync && ctx.sync.user ? accountDialog() : signInDialog()));
  // 排序・篩選：按下展開工具列下方的面板；選了標籤就在按鈕上顯示數量
  const bSort = button('', 'bar-btn', { 'aria-expanded': 'false' });
  const sortCount = el('span', 'bar-count');
  bSort.innerHTML = ICONS.sort;
  bSort.append(el('span', 'bar-lbl', '排序・篩選'), sortCount);
  bSort.addEventListener('click', () => { controlsOpen = !controlsOpen; showControls(); });
  bar.append(heading, bSort, bSync, bNew);
  const msg = el('p', 'list-msg', '', { role: 'status' });
  const listHost = el('div', 'list-body');
  const controls = el('div', 'list-controls');
  wrap.append(bar, msg, controls, listHost);
  root.replaceChildren(wrap);

  const say = (text, kind = 'info') => { notice = text; noticeKind = kind; renderMsg(); };

  function renderMsg() {
    const bootText = ctx.repo ? '' : ctx.state === 'failed' ? `啟動失敗：${ctx.detail || ''}` : STATE_TEXT[ctx.state] || '';
    const text = loadError || bootText || notice || (ctx.sync && ctx.sync.error) || '';
    const kind = loadError || ctx.state === 'failed' || (!notice && ctx.sync && ctx.sync.error) ? 'error' : noticeKind;
    msg.textContent = text;
    msg.hidden = !text;
    msg.className = `list-msg ${kind}`;
    msg.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  }

  function renderSync() {
    const sy = ctx.sync;
    bSync.hidden = !sy || !sy.cloud;
    if (bSync.hidden) return;
    const label = sy.user ? '已同步' : '登入同步';
    bSync.innerHTML = ICONS[sy.user ? 'synced' : 'signIn'];
    bSync.append(el('span', 'bar-lbl', label));
    bSync.setAttribute('aria-label', label); // 手機只顯示圖示
    bSync.title = sy.user ? `已登入：${sy.user.email || ''}` : '登入後，手機和電腦的譜面與筆記會自動同步';
  }

  async function signInDialog() {
    const cloud = ctx.sync && ctx.sync.cloud;
    if (!cloud) return;
    const body = el('div', 'sync-form');
    const email = el('input', 'annot-input', null, { type: 'email', autocomplete: 'email', 'aria-label': 'Email', placeholder: 'Email' });
    const pw = el('input', 'annot-input', null, { type: 'password', autocomplete: 'current-password', 'aria-label': '密碼', placeholder: '密碼（至少 6 個字元）' });
    body.append(
      el('p', 'sync-note', '登入後，譜面、筆記、練習段和 HS 設定會在所有登入同一帳號的裝置間自動同步（原圖不同步）。這台裝置原有的資料會併進帳號。'),
      email, pw,
    );
    const choice = await openDialog({
      title: '登入同步',
      body,
      actions: [
        { label: '取消', value: null },
        { label: '用 Google 登入', value: 'google' },
        { label: '註冊新帳號', value: 'signup' },
        { label: '登入', value: 'email', primary: true },
      ],
    });
    if (!choice) return;
    try {
      say('登入中…');
      if (choice === 'google') await cloud.signInGoogle();
      else if (choice === 'signup') await cloud.signUpEmail(email.value.trim(), pw.value);
      else await cloud.signInEmail(email.value.trim(), pw.value);
      say('');
    } catch (e) {
      const text = authErrorMessage(e);
      if (text) say(text, 'error'); else say('');
    }
  }

  async function accountDialog() {
    const sy = ctx.sync;
    const body = el('div', 'sync-form');
    body.append(el('p', 'sync-note', `目前登入：${sy.user.email || '（無 Email）'}。資料會自動同步；離線時的修改會在連上網路後補傳。`));
    const choice = await openDialog({ title: '同步', body, actions: [{ label: '登出', value: 'out' }, { label: '關閉', value: null, primary: true }] });
    if (choice === 'out') {
      try { await sy.cloud.signOut(); say('已登出，現在顯示的是這台裝置本機的資料'); } catch (e) { say(`登出失敗：${e && e.message ? e.message : e}`, 'error'); }
    }
  }

  function renderList() {
    closeMenu();
    renderSync();
    renderMsg();
    renderControls();
    const canWrite = !!ctx.repo;
    bNew.disabled = !canWrite;
    if (!ctx.repo || loadError) { listHost.replaceChildren(); return; }
    if (songs === null) { listHost.replaceChildren(el('p', 'panel-empty', '載入中…')); return; }
    if (!songs.length) { listHost.replaceChildren(el('p', 'panel-empty', '還沒有譜面，按「匯入新譜面」開始')); return; }
    renderItems();
  }

  // 面板預設收起；沒有歌就連工具列上的按鈕也不顯示
  function showControls() {
    const has = !!ctx.repo && !loadError && !!songs && !!songs.length;
    bSort.hidden = !has;
    controls.hidden = !has || !controlsOpen;
    bSort.classList.toggle('on', !controls.hidden);
    bSort.setAttribute('aria-expanded', String(!controls.hidden));
  }

  // 面板內容：排序方式、方向、標籤；沒有任何標籤就只有排序
  function renderControls() {
    showControls();
    if (bSort.hidden) { controls.replaceChildren(); return; }
    const keyLabel = (k) => (k === 'prio' ? '難易度' : `${STATUS_LABEL[k]}數量`);
    const sel = el('select', 'btn sort-key', null, { 'aria-label': '排序方式' });
    for (const k of SORT_KEYS) sel.append(el('option', null, keyLabel(k), { value: k }));
    sel.value = sort.key;
    const dir = button('', 'sort-dir');
    const showState = () => {
      const [from, to] = sort.key === 'prio' ? [PRIORITY_LABEL.low, PRIORITY_LABEL.high] : ['少', '多'];
      const text = sort.desc ? `${to} → ${from}` : `${from} → ${to}`;
      dir.textContent = text;
      dir.setAttribute('aria-label', `排序方向：${text}，按下反轉`);
      const summary = [`${keyLabel(sort.key)} ${text}`, ...picked].join('・');
      bSort.title = summary;
      bSort.setAttribute('aria-label', `排序・篩選（目前：${summary}）`);
      sortCount.textContent = picked.size || '';
      sortCount.hidden = !picked.size;
    };
    const apply = (v) => { sort = v; saveSort(v); showState(); renderItems(); listHost.scrollTop = 0; };
    sel.addEventListener('change', () => apply({ key: sel.value, desc: defaultDesc(sel.value) }));
    dir.addEventListener('click', () => apply({ key: sort.key, desc: !sort.desc }));
    const sortRow = el('div', 'sort-row');
    sortRow.append(el('span', 'sort-label', '排序'), sel, dir);
    controls.replaceChildren(sortRow);

    const tags = collectTags(songs);
    for (const t of [...picked]) if (!tags.includes(t)) picked.delete(t); // 已經沒有歌在用的標籤
    showState();
    if (!tags.length) return;
    const chips = el('div', 'filter-chips', null, { role: 'group', 'aria-label': '依標籤篩選' });
    for (const t of tags) {
      const c = el('button', 'tag-chip', t, { type: 'button' });
      const show = () => { c.classList.toggle('on', picked.has(t)); c.setAttribute('aria-pressed', String(picked.has(t))); };
      c.addEventListener('click', () => {
        if (picked.has(t)) picked.delete(t); else picked.add(t);
        show(); showState(); renderItems(); listHost.scrollTop = 0;
      });
      show();
      chips.append(c);
    }
    controls.append(chips);
  }

  function renderItems() {
    closeMenu();
    const shown = sortSongs(filterByTags(songs, picked), { ...sort, practice });
    if (!shown.length) {
      pracRows.clear();
      const clear = button('清除篩選', '');
      clear.addEventListener('click', () => { picked.clear(); renderControls(); renderItems(); });
      const box = el('div', 'list-none');
      box.append(el('p', 'panel-empty', '沒有同時符合這些標籤的歌'), clear);
      listHost.replaceChildren(box);
      return;
    }
    const ul = el('ul', 'song-items');
    pracRows.clear();
    for (const s of shown) {
      const li = el('li', 'song-item');
      const open = el('button', 'song-open', null, { type: 'button' });
      const p = songPriority(s);
      const name = el('span', 'song-name-row');
      const dot = el('span', 'annot-dot song-prio', null, { title: `難易度：${PRIORITY_LABEL[p]}`, 'aria-label': `難易度${PRIORITY_LABEL[p]}`, role: 'img' });
      dot.style.background = PRIORITY_COLOR[p];
      // 色點與歌名綁在一起不拆行；標籤接在後面，放不下才換行
      const title = el('span', 'song-name-main');
      title.append(dot, el('span', 'song-name', s.title || '（未命名）'));
      name.append(title, ...normalizeTags(s.tags).map((t) => el('span', 'song-tag', t)));
      // 難度、星數、小節數、更新時間先不顯示（s.course／level／measureCount／updatedAt 都還在）
      open.append(name);
      const prac = el('span', 'song-prac');
      pracRows.set(s.id, prac);
      open.append(prac);
      open.addEventListener('click', () => { location.hash = `#song-${s.id}`; });
      const more = button('⋯', 'song-more', { 'aria-label': `「${s.title || '未命名'}」的更多動作`, 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
      more.addEventListener('click', () => toggleMenu(more, s));
      li.append(open, more);
      ul.append(li);
    }
    renderPractice();
    listHost.replaceChildren(ul);
  }

  // 比例長條＋「■ 熟練 1　■ 穩定 2　□ 生疏 2」，由熟到生；0 的狀態不列，沒有練習段就整塊不顯示
  function renderPractice() {
    for (const [id, box] of pracRows) {
      const n = practice.get(id);
      box.hidden = !n;
      if (!n) { box.replaceChildren(); continue; }
      const shown = [...STATUSES].reverse().filter((st) => n[st]);
      const bar = el('span', 'song-prac-bar', null, { 'aria-hidden': 'true' });
      const counts = el('span', 'song-prac-counts');
      for (const st of shown) {
        const seg = el('span', `st-${st}`);
        seg.style.flexGrow = n[st];
        bar.append(seg);
        const item = el('span', 'song-prac-st');
        item.append(el('span', `st-mark st-${st}`, null, { 'aria-hidden': 'true' }), `${STATUS_LABEL[st]} ${n[st]}`);
        counts.append(item);
      }
      box.replaceChildren(bar, counts);
    }
  }

  // 數量另外讀，不擋清單；到了只填那一塊（不重畫整個清單，開著的選單不會被關掉），依數量排序時才重排
  async function loadPractice() {
    try {
      const counts = await ctx.repo.practiceCounts();
      if (!alive) return;
      practice = counts;
      if (sort.key !== 'prio' && songs && songs.length && !loadError) renderItems(); else renderPractice();
    } catch (e) { console.warn('讀取練習段數量失敗', e); }
  }

  // 每首歌的「⋯」選單：標籤與難易度、刪除
  let menu = null, menuBtn = null;
  function closeMenu() {
    if (!menu) return;
    menu.remove(); menu = null;
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn = null;
    document.removeEventListener('pointerdown', onMenuOutside, true);
    document.removeEventListener('keydown', onMenuKey, true);
  }
  function onMenuOutside(e) { if (menu && !menu.contains(e.target) && e.target !== menuBtn) closeMenu(); }
  function onMenuKey(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    const b = menuBtn; closeMenu(); if (b) b.focus();
  }
  function toggleMenu(btn, s) {
    const same = menuBtn === btn;
    closeMenu();
    if (same) return;
    menu = el('div', 'menu', null, { role: 'menu' });
    const item = (label, cls, fn) => {
      const b = button(label, `menu-item ${cls}`.trim(), { role: 'menuitem' });
      b.addEventListener('click', () => { closeMenu(); fn(); });
      menu.append(b);
    };
    item('標籤與難易度', '', () => editInfo(s));
    item('刪除', 'danger', () => doDelete(s));
    wrap.append(menu);
    const r = btn.getBoundingClientRect();
    const h = menu.offsetHeight, vh = document.documentElement.clientHeight;
    // 下方放不下就往上開
    menu.style.top = `${r.bottom + 4 + h > vh ? Math.max(4, r.top - 4 - h) : r.bottom + 4}px`;
    menu.style.right = `${Math.max(4, document.documentElement.clientWidth - r.right)}px`;
    menuBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onMenuOutside, true);
    document.addEventListener('keydown', onMenuKey, true);
    menu.querySelector('.menu-item').focus();
  }

  // 標籤與難易度對話框：標籤從所有歌用過的裡面挑，也可以自己打新的
  async function editInfo(s) {
    let priority = songPriority(s);
    const chosen = new Set(normalizeTags(s.tags));
    const body = el('div', 'annot-form info-form');
    const prioRow = el('div', 'annot-colors', null, { role: 'radiogroup', 'aria-label': '難易度' });
    prioRow.append(el('span', 'annot-prio-k', '難易度'));
    for (const p of PRIORITIES) {
      const lab = el('label', 'annot-swatch annot-prio');
      const inp = el('input', null, null, { type: 'radio', name: 'song-prio', value: p });
      inp.checked = p === priority;
      inp.addEventListener('change', () => { priority = p; });
      const dot = el('span', 'annot-dot');
      dot.style.background = PRIORITY_COLOR[p];
      lab.append(inp, dot, el('span', null, PRIORITY_LABEL[p]));
      prioRow.append(lab);
    }
    const tagHead = el('span', 'annot-prio-k', '標籤');
    const chips = el('div', 'tag-chips', null, { role: 'group', 'aria-label': '標籤' });
    const known = collectTags(songs);
    for (const t of chosen) if (!known.includes(t)) known.push(t);
    const renderChips = () => {
      chips.replaceChildren(...known.map((t) => {
        const on = chosen.has(t);
        const c = el('button', `tag-chip${on ? ' on' : ''}`, t, { type: 'button', 'aria-pressed': String(on) });
        c.addEventListener('click', () => {
          if (chosen.has(t)) chosen.delete(t); else chosen.add(t);
          c.classList.toggle('on', chosen.has(t)); c.setAttribute('aria-pressed', String(chosen.has(t)));
        });
        return c;
      }));
      if (!known.length) chips.append(el('span', 'panel-empty', '還沒有標籤，在下面輸入新增'));
    };
    renderChips();
    const addRow = el('div', 'tag-add');
    const input = el('input', 'annot-input', null, { type: 'text', 'aria-label': '新標籤', placeholder: '新標籤', maxlength: String(TAG_MAX) });
    const bAdd = button('新增', '');
    const add = () => {
      const [t] = normalizeTags([input.value]);
      input.value = '';
      if (!t) return;
      if (!known.includes(t)) known.push(t);
      chosen.add(t);
      renderChips();
      input.focus();
    };
    bAdd.addEventListener('click', add);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } });
    addRow.append(input, bAdd);
    body.append(prioRow, tagHead, chips, addRow);
    const ok = await openDialog({ title: s.title || '（未命名）', body, actions: [{ label: '取消', value: false }, { label: '儲存', value: true, primary: true }] });
    if (!ok || !alive) return;
    // 輸入框裡打了字但沒按新增，也算進去
    const pending = normalizeTags([input.value]);
    const tags = [...known.filter((t) => chosen.has(t)), ...pending];
    try {
      const meta = await ctx.repo.setSongInfo(s.id, { tags, priority });
      songs = songs.map((x) => (x.id === s.id ? meta : x));
      say('');
    } catch (e) { say(`儲存失敗：${e && e.message ? e.message : e}`, 'error'); }
    if (alive) renderList();
  }

  async function load() {
    if (!ctx.repo || loading) return;
    loading = true; loadError = '';
    loadPractice();
    try {
      const list = await withTimeout(ctx.repo.listSongs(), READ_TIMEOUT_MS);
      if (alive) songs = list;
    } catch (e) {
      if (alive) loadError = e && e.timeout ? '讀取逾時，請重新整理' : `無法讀取歌曲清單：${e && e.message ? e.message : e}`;
    } finally { loading = false; }
    if (alive) renderList();
  }

  async function doDelete(s) {
    const body = el('p', null, `確定要刪除「${s.title}」嗎？這首歌的譜面、筆記與練習段都會一起刪掉，無法復原。`);
    const ok = await openDialog({ title: '刪除歌曲', body, actions: [{ label: '取消', value: false }, { label: '刪除', value: true, danger: true }] });
    if (!ok || !alive) return;
    try {
      await ctx.repo.deleteSong(s.id);
      songs = songs.filter((x) => x.id !== s.id);
      say(`已刪除「${s.title}」`);
    } catch (e) { say(`刪除失敗：${e && e.message ? e.message : e}`, 'error'); }
    if (alive) renderList();
  }

  renderList();
  load();
  return {
    refresh() { if (!alive) return; renderList(); if (songs === null) load(); },
    destroy() { alive = false; closeMenu(); root.replaceChildren(); },
  };
}
