import { createRepo, memoryBackend } from './store/repo.js';
import { mountReader } from './ui/reader.js';
import { mountImporter } from './ui/importer.js';

const app = document.getElementById('app');
app.textContent = '太鼓譜面閱讀器';

// 開發模式（沒有 Claude artifact 環境）：記憶體後端＋種子譜面。
// 暫時的 hash 路由（Task 16 會取代）：'' → 種子譜面；#import → 匯入；#edit-<id> → 編輯該歌譜面；#song-<id> → 該歌的閱讀器
if (typeof window.claude === 'undefined') {
  const caps = { db: null, assets: null, sample: null, downloads: null, uid: null };
  let current = null;
  fetch('tests/fixtures/dev-seed.json').then((r) => r.json()).then(async (seed) => {
    const repo = createRepo(memoryBackend());
    await repo.saveChart(seed);
    const route = () => {
      if (current) current.destroy();
      const h = location.hash.slice(1);
      if (h === 'import') { current = mountImporter(app, { repo, caps }); return; }
      if (h.startsWith('edit-')) { current = mountImporter(app, { repo, caps, editSongId: h.slice(5) }); return; }
      const id = h.startsWith('song-') ? h.slice(5) : seed.id;
      const reader = mountReader(app, { repo, songId: id, caps });
      current = reader;
      window.__reader = reader;
      Object.defineProperty(window, '__strip', { get: () => reader.strip, configurable: true });
      window.__view = reader.view;
    };
    window.addEventListener('hashchange', route);
    route();
  }).catch((e) => { app.textContent = `無法載入開發用譜面：${e.message}`; });
}
