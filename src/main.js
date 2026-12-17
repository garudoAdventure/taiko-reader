import { buildTimeline } from './model/timing.js';
import { createStrip } from './ui/strip.js';

const app = document.getElementById('app');
app.textContent = '太鼓譜面閱讀器';

// 開發模式（沒有 Claude artifact 環境）：載入種子譜面顯示長帶
if (typeof window.claude === 'undefined') {
  fetch('tests/fixtures/dev-seed.json').then((r) => r.json()).then((chart) => {
    const host = document.createElement('div');
    host.className = 'strip-host';
    app.append(host);
    const tl = buildTimeline(chart);
    const view = { mode: 'game', ppb: 40, handMode: false, judge: false };
    const strip = createStrip(host, { getChart: () => chart, getTimeline: () => tl, getMarks: () => [], getView: () => view });
    strip.render();
    window.__strip = strip; window.__view = view;
  }).catch((e) => { app.textContent = `無法載入開發用譜面：${e.message}`; });
}
