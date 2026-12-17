import { newId, validateChart } from '../model/chart.js';

const FORMAT = 'taiko-reader';
const VERSION = 1;
const KINDS = ['mnote', 'range', 'hands'];
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

export function buildExport(chart, marks, logs) {
  return { format: FORMAT, version: VERSION, chart, marks, logs };
}

export function parseImport(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, error: '檔案不是有效的 JSON，可能已損壞' }; }
  if (!isObj(data) || data.format !== FORMAT) return { ok: false, error: '這不是太鼓譜面閱讀器的備份檔' };
  if (typeof data.version !== 'number') return { ok: false, error: '備份檔缺少版本資訊' };
  if (data.version > VERSION) return { ok: false, error: '這個備份檔來自較新版本，請先更新閱讀器再匯入' };
  if (data.version !== VERSION) return { ok: false, error: '不支援的備份檔版本' };
  if (!isObj(data.chart)) return { ok: false, error: '備份檔缺少譜面資料' };
  const errs = validateChart(data.chart);
  if (errs.length) return { ok: false, error: `譜面資料有問題：${errs[0]}` };
  if (typeof data.chart.id !== 'string' || !data.chart.id) return { ok: false, error: '譜面缺少編號' };
  if (!Array.isArray(data.marks)) return { ok: false, error: '備份檔的筆記資料格式不正確' };
  if (!Array.isArray(data.logs)) return { ok: false, error: '備份檔的練習紀錄格式不正確' };
  for (const mk of data.marks) {
    if (!isObj(mk) || typeof mk.id !== 'string' || !mk.id) return { ok: false, error: '備份檔的筆記缺少編號' };
    if (mk.songId !== data.chart.id) return { ok: false, error: '備份檔的筆記不屬於這首歌' };
    if (!KINDS.includes(mk.kind)) return { ok: false, error: '備份檔的筆記種類不明' };
    if (mk.kind === 'hands' && !isObj(mk.map)) return { ok: false, error: '備份檔的手順資料格式不正確' };
  }
  for (const lg of data.logs) {
    if (!isObj(lg) || typeof lg.id !== 'string' || !lg.id) return { ok: false, error: '備份檔的練習紀錄缺少編號' };
    if (typeof lg.rangeId !== 'string' || typeof lg.ok !== 'boolean') {
      return { ok: false, error: '備份檔的練習紀錄格式不正確' };
    }
  }
  return { ok: true, data };
}

export function asCopy(data) {
  const out = structuredClone(data);
  const songId = newId();
  out.chart.id = songId;
  out.chart.title = `${out.chart.title}（副本）`;
  const rangeIds = new Map();
  for (const mk of out.marks) {
    const old = mk.id;
    mk.songId = songId;
    mk.id = mk.kind === 'hands' ? `${songId}-h${mk.m}` : newId();
    if (mk.kind === 'range') rangeIds.set(old, mk.id);
  }
  for (const lg of out.logs) {
    lg.id = newId();
    lg.songId = songId;
    lg.rangeId = rangeIds.get(lg.rangeId) ?? lg.rangeId;
  }
  return out;
}
