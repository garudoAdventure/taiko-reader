import { createRepo, memoryBackend } from './store/repo.js';
import { mountReader } from './ui/reader.js';

const app = document.getElementById('app');
app.textContent = '太鼓譜面閱讀器';

// 開發模式（沒有 Claude artifact 環境）：記憶體後端＋種子譜面
if (typeof window.claude === 'undefined') {
  fetch('tests/fixtures/dev-seed.json').then((r) => r.json()).then(async (seed) => {
    const repo = createRepo(memoryBackend());
    await repo.saveChart(seed);
    const reader = mountReader(app, { repo, songId: seed.id, caps: { db: null, assets: null, sample: null, downloads: null, uid: null } });
    window.__reader = reader;
    Object.defineProperty(window, '__strip', { get: () => reader.strip, configurable: true });
    window.__view = reader.view;
  }).catch((e) => { app.textContent = `無法載入開發用譜面：${e.message}`; });
}
