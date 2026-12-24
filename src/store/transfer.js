import { newId, validateChart, measureTicks } from '../model/chart.js';
import { PRIORITIES, STATUSES, COUNT_MAX } from '../model/annotations.js';
import { songInfoProblem } from '../model/songInfo.js';

const FORMAT = 'taiko-reader';
const VERSION = 1;
const KINDS = ['mnote', 'range', 'hands', 'divider', 'count', 'dots'];
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

export function buildExport(chart, marks) {
  return { format: FORMAT, version: VERSION, chart, marks };
}

// 畫面會直接用這些欄位算座標與設定樣式，所以匯入時就擋掉不合法的值
const inMeasures = (m, measures) => Number.isInteger(m) && m >= 0 && m < measures.length;
// 小節筆記與範圍可超出譜面（閱讀器標示「超出譜面」），只要求非負整數
const isIdx = (m) => Number.isInteger(m) && m >= 0;
function markProblem(mk, measures) {
  if (mk.kind === 'mnote') {
    if (!isIdx(mk.m)) return '備份檔的小節筆記小節不正確';
    if (typeof mk.text !== 'string') return '備份檔的小節筆記缺少文字';
  } else if (mk.kind === 'range') {
    if (!isIdx(mk.m0) || !isIdx(mk.m1) || mk.m0 > mk.m1) return '備份檔的範圍標記小節不正確';
    // 拍子位置可省略（整小節）；有的話兩個都要有，且同一小節時起點要在終點前
    if (mk.t0 !== undefined || mk.t1 !== undefined) {
      if (!isIdx(mk.t0) || !Number.isInteger(mk.t1) || mk.t1 < 1 || (mk.m0 === mk.m1 && mk.t0 >= mk.t1)) return '備份檔的範圍標記位置不正確';
    }
    // color 是舊版欄位（現在顏色由難易度決定），有的話仍要是合法色碼
    if (mk.color !== undefined && !/^#[0-9a-f]{6}$/i.test(mk.color)) return '備份檔的範圍標記顏色不正確';
    if (mk.priority !== undefined && !PRIORITIES.includes(mk.priority)) return '備份檔的範圍標記難易度不正確';
    if (!STATUSES.includes(mk.status)) return '備份檔的範圍標記狀態不正確';
    if (mk.text !== undefined && typeof mk.text !== 'string') return '備份檔的範圍標記說明不正確';
  } else if (mk.kind === 'count') {
    if (!isIdx(mk.m0) || !isIdx(mk.m1) || mk.m0 > mk.m1 || !isIdx(mk.t0) || !Number.isInteger(mk.t1) || mk.t1 < 1
      || (mk.m0 === mk.m1 && mk.t0 >= mk.t1)) return '備份檔的數字標記不正確';
    if (!Number.isInteger(mk.n) || mk.n < 1 || mk.n > COUNT_MAX) return '備份檔的數字標記不正確';
  } else if (mk.kind === 'divider') {
    if (!isIdx(mk.m) || !isIdx(mk.t)) return '備份檔的分隔線位置不正確';
  } else if (mk.kind === 'hands' || mk.kind === 'dots') {
    const name = mk.kind === 'hands' ? '手順' : '紅藍點', ok = mk.kind === 'hands' ? ['L', 'R'] : ['d', 'k'];
    if (!isObj(mk.map)) return `備份檔的${name}資料格式不正確`;
    if (!inMeasures(mk.m, measures)) return `備份檔的${name}指到不存在的小節`;
    const len = measureTicks(measures[mk.m]);
    for (const [t, h] of Object.entries(mk.map)) {
      if (!/^\d+$/.test(t) || Number(t) >= len || !ok.includes(h)) return `備份檔的${name}內容不正確`;
    }
  }
  return null;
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
  const infoBad = songInfoProblem(data.chart);
  if (infoBad) return { ok: false, error: infoBad };
  if (!Array.isArray(data.marks)) return { ok: false, error: '備份檔的筆記資料格式不正確' };
  for (const mk of data.marks) {
    if (!isObj(mk) || typeof mk.id !== 'string' || !mk.id) return { ok: false, error: '備份檔的筆記缺少編號' };
    if (mk.songId !== data.chart.id) return { ok: false, error: '備份檔的筆記不屬於這首歌' };
    if (!KINDS.includes(mk.kind)) return { ok: false, error: '備份檔的筆記種類不明' };
    const bad = markProblem(mk, data.chart.measures);
    if (bad) return { ok: false, error: bad };
  }
  // 舊備份檔可能帶有已移除的練習紀錄（logs），直接略過
  const { logs: _dropped, ...rest } = data;
  return { ok: true, data: rest };
}

export function asCopy(data) {
  const out = structuredClone(data);
  const songId = newId();
  out.chart.id = songId;
  out.chart.title = `${out.chart.title}（副本）`;
  for (const mk of out.marks) {
    mk.songId = songId;
    mk.id = mk.kind === 'hands' ? `${songId}-h${mk.m}` : mk.kind === 'dots' ? `${songId}-o${mk.m}` : newId();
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
  const [chart, marks] = await Promise.all([repo.getChart(songId), repo.listMarks(songId)]);
  if (!chart) throw new Error('找不到這首歌');
  await downloads.save({ filename: exportFilename(chart), data: JSON.stringify(buildExport(chart, marks), null, 1) });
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

// 一份文件一次寫入；覆蓋時，最後才刪掉舊的、備份裡沒有的筆記
export async function importBundle(repo, data) {
  const id = data.chart.id;
  const oldMarks = await repo.listMarks(id);
  await repo.saveChart(data.chart);
  for (const m of data.marks) await repo.putMark(m);
  const keepM = new Set(data.marks.map((m) => m.id));
  for (const m of oldMarks) if (!keepM.has(m.id)) await repo.delMark(m.id);
  return id;
}
