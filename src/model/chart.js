export const TPB = 48;
export const GRIDS = [4, 6, 8, 12];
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
  if (!chart.measures || chart.measures.length === 0) errors.push('譜面沒有任何小節');
  const first = chart.events?.[0];
  if (!first || first.m !== 0 || first.t !== 0) errors.push('缺少第 1 小節開頭的事件');
  else if (!(first.bpm > 0)) errors.push('缺少 BPM：第 1 小節開頭必須設定 BPM');
  (chart.measures || []).forEach((measure, m) => {
    const len = measureTicks(measure);
    for (const n of measure.notes) {
      if (!Number.isInteger(n.t) || n.t < 0 || n.t >= len) {
        errors.push(`第 ${m + 1} 小節有音符超出小節範圍（位置 ${n.t}）`);
      }
    }
  });
  return errors;
}
