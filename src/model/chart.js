export const TPB = 48;
export const GRIDS = [4, 6, 8, 12];
// 每拍 48 tick 切得出的所有格子：辨識 BPM 較慢的小節時可能用到 16、24（選單平常不列）
export const FINE_GRIDS = [4, 6, 8, 12, 16, 24];
export const NOTE_CYCLE = [null, 'd', 'k', 'D', 'K'];

const pad = (n) => String(n).padStart(2, '0');

export function newId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 12; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export function localStamp(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function createChart({ title = '', course = '', level = 0 } = {}) {
  const now = localStamp();
  return {
    version: 1, id: newId(), title, course, level,
    measures: [], events: [], spans: [], flags: {}, source: null,
    createdAt: now, updatedAt: now,
  };
}

export function measureTicks(measure) {
  return measure.beats * TPB;
}

export function snapTick(t, grid) {
  const step = TPB / grid;
  return Math.round(t / step) * step;
}

export function getNote(chart, m, t) {
  const n = chart.measures[m]?.notes.find((x) => x.t === t);
  return n ? n.type : null;
}

export function setNote(chart, m, t, type) {
  const measure = chart.measures[m];
  if (!measure) return;
  const notes = measure.notes;
  const i = notes.findIndex((x) => x.t === t);
  if (type == null) {
    if (i >= 0) notes.splice(i, 1);
    return;
  }
  if (i >= 0) { notes[i].type = type; return; }
  notes.push({ t, type });
  notes.sort((a, b) => a.t - b.t);
}

export function cycleNote(chart, m, t) {
  const cur = getNote(chart, m, t);
  const next = NOTE_CYCLE[(NOTE_CYCLE.indexOf(cur) + 1) % NOTE_CYCLE.length];
  setNote(chart, m, t, next);
  return next;
}

export function validateChart(chart) {
  const errors = [];
  if (!chart || typeof chart !== 'object') return ['譜面格式不正確'];
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  if (!Array.isArray(chart.measures) || chart.measures.length === 0) errors.push('譜面沒有任何小節');
  if (chart.events !== undefined && !Array.isArray(chart.events)) errors.push('事件清單格式不正確');
  if (chart.spans !== undefined && !Array.isArray(chart.spans)) errors.push('長條清單格式不正確');
  const first = Array.isArray(chart.events) ? chart.events[0] : undefined;
  if (!isObj(first) || first.m !== 0 || first.t !== 0) errors.push('缺少第 1 小節開頭的事件');
  else if (!(first.bpm > 0)) errors.push('缺少 BPM：第 1 小節開頭必須設定 BPM');
  if (Array.isArray(chart.measures)) {
    chart.measures.forEach((measure, m) => {
      if (!isObj(measure)) { errors.push(`第 ${m + 1} 小節格式不正確`); return; }
      if (!(Number.isFinite(measure.beats) && measure.beats > 0)) {
        errors.push(`第 ${m + 1} 小節的拍數必須大於 0`);
      }
      if (!Array.isArray(measure.notes)) { errors.push(`第 ${m + 1} 小節缺少音符清單`); return; }
      const len = Number.isFinite(measure.beats) && measure.beats > 0 ? measureTicks(measure) : Infinity;
      const seen = new Set();
      for (const n of measure.notes) {
        if (!isObj(n)) { errors.push(`第 ${m + 1} 小節有格式不正確的音符`); continue; }
        if (!Number.isInteger(n.t) || n.t < 0 || n.t >= len) {
          errors.push(`第 ${m + 1} 小節有音符超出小節範圍（位置 ${n.t}）`);
        }
        if (!['d', 'k', 'D', 'K'].includes(n.type)) {
          errors.push(`第 ${m + 1} 小節有未知的音符種類（${String(n.type)}）`);
        }
        if (seen.has(n.t)) errors.push(`第 ${m + 1} 小節在位置 ${n.t} 有重複的音符`);
        seen.add(n.t);
      }
    });
  }
  return errors;
}
