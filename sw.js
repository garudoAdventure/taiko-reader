// 離線用：先拿網路上的最新版，沒網路時用快取（只處理同源 GET）
const CACHE = 'taiko-reader-v10';
// Firebase SDK（有版本號，不會變）：快取優先，離線也能開啟同步功能。
// 另外存一份，App 更新換 CACHE 名稱時不會被清掉（清掉後第一次離線開啟會讀不到帳號的資料）
const SDK_CACHE = 'taiko-reader-sdk';
const SDK = 'https://www.gstatic.com/firebasejs/';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'src/main.js',
  'src/model/annotations.js', 'src/model/chart.js', 'src/model/songInfo.js', 'src/model/timing.js', 'src/model/undo.js',
  'src/recognize/index.js', 'src/recognize/layout.js', 'src/recognize/markers.js', 'src/recognize/notes.js',
  'src/recognize/palette.js', 'src/recognize/quantize.js',
  'src/store/cloud.js', 'src/store/firebase-config.js', 'src/store/local.js', 'src/store/repo.js',
  'src/ui/annotate.js', 'src/ui/annotateState.js', 'src/ui/dialog.js', 'src/ui/geometry.js', 'src/ui/importer.js',
  'src/ui/measureEditor.js', 'src/ui/overview.js', 'src/ui/panels.js', 'src/ui/playback.js', 'src/ui/reader.js', 'src/ui/songList.js',
  'src/ui/strip.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(cleanUp().then(() => self.clients.claim()));
});

// 清掉舊版快取；舊版把 SDK 存在同一份裡，先搬到 SDK_CACHE 再刪
async function cleanUp() {
  const sdk = await caches.open(SDK_CACHE);
  for (const k of await caches.keys()) {
    if (k === CACHE || k === SDK_CACHE) continue;
    const old = await caches.open(k);
    for (const req of await old.keys()) {
      if (!req.url.startsWith(SDK)) continue;
      const res = await old.match(req);
      if (res) await sdk.put(req, res);
    }
    await caches.delete(k);
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (req.url.startsWith(SDK)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SDK_CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))));
});
