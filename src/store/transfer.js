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

export function exportFilename(chart) {
  const name = String(chart.title || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return `${name || '譜面'}.taiko.json`;
}

// downloads 為 null（沒有此能力）時回傳 false
export async function exportSong(repo, downloads, songId) {
  if (!downloads) return false;
  const [chart, marks, logs] = await Promise.all([repo.getChart(songId), repo.listMarks(songId), repo.listLogs(songId)]);
  if (!chart) throw new Error('找不到這首歌');
  await downloads.save({ filename: exportFilename(chart), data: JSON.stringify(buildExport(chart, marks, logs), null, 1) });
  return true;
}

// choice：undefined＝還沒問；'overwrite'／'copy'；其他（null、'cancel'）＝取消
export function resolveImport(data, exists, choice) {
  if (!exists) return { action: 'write', data };
  if (choice === undefined) return { action: 'ask' };
  if (choice === 'overwrite') return { action: 'write', data };
  if (choice === 'copy') return { action: 'write', data: asCopy(data) };
  return { action: 'cancel' };
}

// 一份文件一次寫入；覆蓋時，最後才刪掉舊的、備份裡沒有的筆記與紀錄
export async function importBundle(repo, data) {
  const id = data.chart.id;
  const [oldMarks, oldLogs] = await Promise.all([repo.listMarks(id), repo.listLogs(id)]);
  await repo.saveChart(data.chart);
  for (const m of data.marks) await repo.putMark(m);
  for (const l of data.logs) await repo.addLog(l);
  const keepM = new Set(data.marks.map((m) => m.id)), keepL = new Set(data.logs.map((l) => l.id));
  for (const m of oldMarks) if (!keepM.has(m.id)) await repo.delMark(m.id);
  for (const l of oldLogs) if (!keepL.has(l.id)) await repo.delLog(l.id);
  return id;
}
