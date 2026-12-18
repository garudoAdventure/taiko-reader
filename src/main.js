import { createRepo, memoryBackend, claudeBackend } from './store/repo.js';
import { idbBackend, localAssets, localDownloads } from './store/local.js';
import { createCloud, mergeInto } from './store/cloud.js';
import { FIREBASE_CONFIG } from './store/firebase-config.js';
import { mountReader } from './ui/reader.js';
import { mountImporter } from './ui/importer.js';
import { closeAllDialogs } from './ui/dialog.js';
import { mountSongList, parseRoute, withTimeout, shouldReroute } from './ui/songList.js';

const app = document.getElementById('app');
// 三種執行環境：claude.ai artifact（window.claude）、獨立 App（存在本機）、開發模式（網址加 ?dev，記憶體＋種子譜面）
const IN_CLAUDE = typeof window.claude !== 'undefined';
const DEV = !IN_CLAUDE && new URLSearchParams(location.search).has('dev');
const STANDALONE = !IN_CLAUDE && !DEV;

// 共用狀態：能力還沒到之前 repo 是 null，畫面先以清單框架出現
const ctx = { repo: null, state: 'loading', caps: { db: null, user: null, assets: null, sample: null, downloads: null, uid: null } };

let current = null;   // 目前畫面（都有 destroy）
let waiting = false;  // 目前顯示的是「等能力」的清單，repo 就緒後要重跑路由
let seq = 0;

// 先銷毀舊畫面再掛新的（兩者共用同一個根節點）
function show(mount) {
  closeAllDialogs();
  if (current) current.destroy();
  current = null;
  waiting = false;
  current = mount();
  return current;
}

function showList(message, isWaiting = false) {
  show(() => mountSongList(app, ctx, { message }));
  waiting = isWaiting; // show() 會清掉旗標，所以放在掛上畫面之後
}

// 不存在的歌或看不懂的網址：回清單並顯示原因（把網址換回清單，不留下錯誤的歷史紀錄）
function fallBackToList(message) {
  history.replaceState(null, '', location.pathname + location.search);
  showList(message);
}

async function route() {
  const mine = ++seq;
  closeAllDialogs();
  const r = parseRoute(location.hash);
  if (r.name === 'list') { showList(''); return; }
  if (r.name === 'unknown') { fallBackToList('找不到這個頁面，已回到歌曲清單'); return; }
  if (!ctx.repo) { showList('', true); return; }
  if (r.name === 'import') { show(() => mountImporter(app, { repo: ctx.repo, caps: ctx.caps })); return; }
  let chart;
  try { chart = await withTimeout(ctx.repo.getChart(r.id), 10000); } catch (e) {
    if (mine === seq) fallBackToList(e && e.timeout ? '讀取逾時，請重新整理' : `無法讀取譜面：${e && e.message ? e.message : e}`);
    return;
  }
  if (mine !== seq) return;
  if (!chart) { fallBackToList('找不到這首歌，可能已被刪除'); return; }
  if (r.name === 'edit') { show(() => mountImporter(app, { repo: ctx.repo, caps: ctx.caps, editSongId: r.id })); return; }
  const reader = show(() => mountReader(app, { repo: ctx.repo, songId: r.id, caps: ctx.caps }));
  if (DEV) {
    window.__reader = reader;
    Object.defineProperty(window, '__strip', { get: () => reader.strip, configurable: true });
    window.__view = reader.view;
  }
}

// 能力或 repo 有變：只有「等 repo 的清單」在 repo 到了時才重跑路由；
// 其他畫面（閱讀器、匯入）不重掛，它們每次用到才讀 ctx.caps（已就地更新）
function changed() {
  if (shouldReroute(waiting, ctx.repo)) { route(); return; }
  if (current && current.refresh) current.refresh();
}

async function boot() {
  if (DEV) {
    // 開發模式（沒有 Claude artifact 環境）：記憶體後端＋種子譜面；downloads 沒有，匯出鈕隱藏
    const repo = createRepo(memoryBackend());
    try { await repo.saveChart(await (await fetch('tests/fixtures/dev-seed.json')).json()); } catch (e) {
      app.textContent = `無法載入開發用譜面：${e.message}`; return;
    }
    ctx.repo = repo; ctx.state = 'ready';
    window.__app = { ctx, changed };
    changed();
    return;
  }
  if (STANDALONE) {
    // 獨立 App：資料存在這台裝置；沒有 Claude 可讀 HS／BPM（改手動填寫）
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    let backend;
    try { backend = await idbBackend(); } catch (e) {
      ctx.state = 'failed'; ctx.detail = `無法開啟本機資料庫：${e && e.message ? e.message : e}`; changed(); return;
    }
    ctx.caps.assets = localAssets(backend);
    ctx.caps.downloads = localDownloads();
    if (FIREBASE_CONFIG) await startSync(backend);
    if (!ctx.repo) ctx.repo = createRepo(backend);
    ctx.state = 'ready';
    changed();
    return;
  }
  // 每個能力都可能是 null 或等很久：各自等到了再更新畫面
  const optional = (name) => Promise.resolve().then(() => window.claude.use(name)).catch(() => null);
  for (const name of ['assets', 'sample', 'downloads']) {
    optional(name).then((cap) => { ctx.caps[name] = cap || null; changed(); });
  }
  // 取得 db／user／uid 共用 10 秒；逾時後才解開的結果不得再掛任何東西
  let timedOut = false;
  const connect = async () => {
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    const uid = user ? await user.id() : null;
    return { db, user, uid };
  };
  let got;
  try { got = await withTimeout(connect(), 10000); } catch (e) {
    if (e && e.timeout) { timedOut = true; ctx.state = 'timeout'; } else { ctx.state = 'failed'; ctx.detail = e && e.message ? e.message : String(e); }
    changed();
    return;
  }
  if (timedOut) return;
  ctx.caps.db = got.db; ctx.caps.user = got.user; ctx.caps.uid = got.uid || null;
  if (!got.db || !got.user || !got.uid) { ctx.state = 'nodb'; changed(); return; }
  ctx.repo = createRepo(claudeBackend(got.db, got.uid));
  ctx.state = 'ready';
  changed();
}

// 雲端同步：登入時用 Firestore（第一次登入會把這台裝置原有的資料併上去），沒登入就用本機資料
async function startSync(local) {
  let cloud;
  try { cloud = await withTimeout(createCloud(FIREBASE_CONFIG), 15000); } catch (e) {
    ctx.sync = { cloud: null, user: null, error: '無法載入同步功能，目前只用這台裝置的資料（請連上網路後重新開啟）' };
    return;
  }
  ctx.sync = { cloud, user: null, error: '' };
  async function use(u) {
    ctx.sync.user = u || null;
    ctx.sync.error = '';
    if (!u) { ctx.repo = createRepo(local); return; }
    const be = cloud.backend(u.uid), key = `taiko.reader.merged.${u.uid}`;
    try {
      if (!localStorage.getItem(key)) { await mergeInto(local, be); localStorage.setItem(key, '1'); }
    } catch (e) { ctx.sync.error = `把這台裝置的資料併到雲端時失敗：${e && e.message ? e.message : e}`; }
    ctx.repo = createRepo(be);
  }
  try { await use(await withTimeout(cloud.ready(), 10000)); } catch { await use(null); }
  // 之後登入／登出（第一次回報與上面相同的使用者時直接略過）
  cloud.onUser(async (u) => {
    if ((u && u.uid) === (ctx.sync.user && ctx.sync.user.uid)) return;
    await use(u);
    route();
  });
}

window.addEventListener('hashchange', route);
app.textContent = '';
route();
boot().catch((e) => { ctx.state = 'failed'; ctx.detail = e && e.message ? e.message : String(e); changed(); });
