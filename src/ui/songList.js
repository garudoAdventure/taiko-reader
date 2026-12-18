import { openDialog } from './dialog.js';
import { parseImport, exportSong, resolveImport, importBundle } from '../store/transfer.js';
import { authErrorMessage } from '../store/cloud.js';

const READ_TIMEOUT_MS = 10000;

// 只認簡單 hash（#import、#song-<id>、#edit-<id>），絕不用 #/
export function parseRoute(hash) {
  const h = String(hash || '').replace(/^#/, '');
  if (h === '') return { name: 'list' };
  if (h === 'import') return { name: 'import' };
  const m = /^(song|edit)-([A-Za-z0-9_.~:@+-]+)$/.exec(h);
  if (m) return { name: m[1], id: m[2] };
  return { name: 'unknown' };
}

// 更新時間是本地 'YYYY-MM-DD HH:mm'，字串比較即可；新到舊，缺時間排最後
export function sortSongs(songs) {
  return [...songs].sort((a, b) => {
    const x = a.updatedAt || '', y = b.updatedAt || '';
    return x < y ? 1 : x > y ? -1 : 0;
  });
}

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

// downloads.save 失敗時要顯示的字；使用者自己取消（declined）回傳 null＝不顯示
export function exportErrorMessage(e) {
  const code = e && e.code;
  if (code === 'declined') return null;
  if (code === 'rate_limited') return '請稍候再試';
  return `匯出失敗：${e && e.message ? e.message : e}`;
}

const STATE_TEXT = {
  loading: '正在連線…（第一次可能要等一下）',
  nodb: '請登入 claude.ai 才能存檔。目前無法匯入或編輯譜面。',
  timeout: '讀取逾時，請重新整理',
};

// ctx：{ repo, caps, state }，state 為 'loading'｜'ready'｜'nodb'；main.js 在能力到齊後更新 ctx 並呼叫 refresh()
export function mountSongList(root, ctx, { message = '' } = {}) {
  let alive = true, songs = null, loadError = '', loading = false, notice = message, noticeKind = message ? 'info' : '';

  const wrap = el('div', 'songlist');
  const bar = el('div', 'toolbar');
  const heading = el('h1', 'song-title', '太鼓譜面閱讀器');
  const bNew = button('匯入新譜面', 'primary');
  bNew.addEventListener('click', () => { location.hash = '#import'; });
  const bBackup = button('匯入備份', '');
  const fileInput = el('input', 'imp-file', null, { type: 'file', accept: '.json,application/json', 'aria-label': '選擇備份檔', tabindex: '-1' });
  bBackup.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) importBackup(f);
  });
  // 雲端同步（只有獨立 App 且設定了 Firebase 才有 ctx.sync）
  const bSync = button('', 'sync-btn');
  bSync.addEventListener('click', () => (ctx.sync && ctx.sync.user ? accountDialog() : signInDialog()));
  bar.append(heading, bNew, bBackup, bSync, fileInput);
  const msg = el('p', 'list-msg', '', { role: 'status' });
  const listHost = el('div', 'list-body');
  wrap.append(bar, msg, listHost);
  root.replaceChildren(wrap);

  const say = (text, kind = 'info') => { notice = text; noticeKind = kind; renderMsg(); };

  function renderMsg() {
    const bootText = ctx.repo ? '' : ctx.state === 'failed' ? `啟動失敗：${ctx.detail || ''}` : STATE_TEXT[ctx.state] || '';
    const text = loadError || bootText || notice || (ctx.sync && ctx.sync.error) || '';
    const kind = loadError || ['nodb', 'timeout', 'failed'].includes(ctx.state) || (!notice && ctx.sync && ctx.sync.error) ? 'error' : noticeKind;
    msg.textContent = text;
    msg.hidden = !text;
    msg.className = `list-msg ${kind}`;
    msg.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  }

  function renderSync() {
    const sy = ctx.sync;
    bSync.hidden = !sy || !sy.cloud;
    if (bSync.hidden) return;
    bSync.textContent = sy.user ? '☁ 已同步' : '☁ 登入同步';
    bSync.title = sy.user ? `已登入：${sy.user.email || ''}` : '登入後，手機和電腦的譜面與筆記會自動同步';
  }

  async function signInDialog() {
    const cloud = ctx.sync && ctx.sync.cloud;
    if (!cloud) return;
    const body = el('div', 'sync-form');
    const email = el('input', 'annot-input', null, { type: 'email', autocomplete: 'email', 'aria-label': 'Email', placeholder: 'Email' });
    const pw = el('input', 'annot-input', null, { type: 'password', autocomplete: 'current-password', 'aria-label': '密碼', placeholder: '密碼（至少 6 個字元）' });
    body.append(
      el('p', 'sync-note', '登入後，譜面、筆記、練習紀錄和 HS 設定會在所有登入同一帳號的裝置間自動同步（原圖不同步）。這台裝置原有的資料會併進帳號。'),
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
    renderSync();
    renderMsg();
    const canWrite = !!ctx.repo;
    bNew.disabled = !canWrite; bBackup.disabled = !canWrite;
    if (!ctx.repo || loadError) { listHost.replaceChildren(); return; }
    if (songs === null) { listHost.replaceChildren(el('p', 'panel-empty', '載入中…')); return; }
    if (!songs.length) { listHost.replaceChildren(el('p', 'panel-empty', '還沒有譜面，按「匯入新譜面」開始')); return; }
    const ul = el('ul', 'song-items');
    for (const s of sortSongs(songs)) {
      const li = el('li', 'song-item');
      const open = el('button', 'song-open', null, { type: 'button' });
      open.append(
        el('span', 'song-name', s.title || '（未命名）'),
        el('span', 'song-meta', [s.course, s.level ? `★${s.level}` : '', `${s.measureCount ?? 0} 小節`, s.updatedAt].filter(Boolean).join('　')),
      );
      open.addEventListener('click', () => { location.hash = `#song-${s.id}`; });
      li.append(open);
      if (ctx.caps.downloads) {
        const bx = button('匯出', '', { 'aria-label': `匯出「${s.title}」` });
        bx.addEventListener('click', () => doExport(s));
        li.append(bx);
      }
      const bd = button('刪除', 'danger', { 'aria-label': `刪除「${s.title}」` });
      bd.addEventListener('click', () => doDelete(s));
      li.append(bd);
      ul.append(li);
    }
    listHost.replaceChildren(ul);
  }

  async function load() {
    if (!ctx.repo || loading) return;
    loading = true; loadError = '';
    try {
      const list = await withTimeout(ctx.repo.listSongs(), READ_TIMEOUT_MS);
      if (alive) songs = list;
    } catch (e) {
      if (alive) loadError = e && e.timeout ? '讀取逾時，請重新整理' : `無法讀取歌曲清單：${e && e.message ? e.message : e}`;
    } finally { loading = false; }
    if (alive) renderList();
  }

  async function doExport(s) {
    try { await exportSong(ctx.repo, ctx.caps.downloads, s.id); say(`已匯出「${s.title}」`); } catch (e) {
      const text = exportErrorMessage(e);
      if (text) say(text, 'error'); else say('');
    }
  }

  async function doDelete(s) {
    const body = el('p', null, `確定要刪除「${s.title}」嗎？這首歌的譜面、筆記與練習紀錄都會一起刪掉，無法復原。`);
    const ok = await openDialog({ title: '刪除歌曲', body, actions: [{ label: '取消', value: false }, { label: '刪除', value: true, primary: true }] });
    if (!ok || !alive) return;
    try {
      await ctx.repo.deleteSong(s.id);
      songs = songs.filter((x) => x.id !== s.id);
      say(`已刪除「${s.title}」`);
    } catch (e) { say(`刪除失敗：${e && e.message ? e.message : e}`, 'error'); }
    if (alive) renderList();
  }

  async function importBackup(file) {
    try {
      const parsed = parseImport(await file.text());
      if (!parsed.ok) { say(`無法匯入：${parsed.error}`, 'error'); return; }
      let { data } = parsed;
      const exists = !!(await ctx.repo.getChart(data.chart.id));
      let plan = resolveImport(data, exists);
      if (plan.action === 'ask') {
        const body = el('p', null, `「${data.chart.title}」已經在清單裡了。要覆蓋現有的內容，還是另存一份？`);
        const choice = await openDialog({
          title: '這首歌已存在', body,
          actions: [{ label: '取消', value: null }, { label: '覆蓋', value: 'overwrite' }, { label: '另存一份', value: 'copy', primary: true }],
        });
        plan = resolveImport(data, true, choice);
      }
      if (plan.action !== 'write' || !alive) return;
      data = plan.data;
      await importBundle(ctx.repo, data);
      if (!alive) return;
      songs = await ctx.repo.listSongs();
      say(`已匯入「${data.chart.title}」`);
      renderList();
    } catch (e) { say(`匯入失敗：${e && e.message ? e.message : e}`, 'error'); }
  }

  renderList();
  load();
  return {
    refresh() { if (!alive) return; renderList(); if (songs === null) load(); },
    destroy() { alive = false; root.replaceChildren(); },
  };
}
