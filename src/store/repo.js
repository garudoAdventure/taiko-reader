import { localStamp } from '../model/chart.js';
import { countPractice } from '../model/annotations.js';
import { applySongInfo } from '../model/songInfo.js';

const COLLS = { songs: 'songs', charts: 'charts', marks: 'marks', prefs: 'prefs' };
const clone = (x) => structuredClone(x);

export function memoryBackend(seed = {}) {
  const store = new Map();
  const coll = (c) => { if (!store.has(c)) store.set(c, new Map()); return store.get(c); };
  for (const [c, docs] of Object.entries(seed)) {
    for (const [id, obj] of Object.entries(docs)) coll(c).set(id, clone(obj));
  }
  const listeners = [];
  const notify = (c) => { for (const l of listeners) if (l.coll === c) l.fire(); };
  const rows = (c, field, value) =>
    [...coll(c).values()].filter((o) => field === undefined || o[field] === value).map(clone);
  return {
    async get(c, id) { const o = coll(c).get(id); return o === undefined ? null : clone(o); },
    async put(c, id, obj) { coll(c).set(id, clone(obj)); notify(c); },
    async del(c, id) { coll(c).delete(id); notify(c); },
    async where(c, field, value) { return rows(c, field, value); },
    async all(c) { return rows(c); },
    watch(c, field, value, cb) {
      const l = { coll: c, fire: () => cb(rows(c, field, value)) };
      listeners.push(l);
      return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
    },
  };
}

function songMeta(c) {
  const meta = {
    id: c.id, title: c.title, course: c.course, level: c.level,
    measureCount: c.measures.length, updatedAt: c.updatedAt,
  };
  return applySongInfo(meta, c);
}

export function createRepo(backend) {
  const byUpdated = (a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0);
  return {
    async listSongs() { return (await backend.all(COLLS.songs)).sort(byUpdated); },
    // 清單用：每首歌的練習段數量（見 countPractice）
    async practiceCounts() { return countPractice(await backend.all(COLLS.marks)); },
    getChart(id) { return backend.get(COLLS.charts, id); },
    async saveChart(chart) {
      const saved = { ...chart, updatedAt: localStamp() };
      await backend.put(COLLS.charts, saved.id, saved);
      await backend.put(COLLS.songs, saved.id, songMeta(saved));
      return saved;
    },
    // 改標籤與難易度：不動更新時間（清單順序不跳），回傳新的 meta
    async setSongInfo(id, info) {
      const chart = await backend.get(COLLS.charts, id);
      if (!chart) throw new Error('找不到這首歌');
      const saved = applySongInfo(chart, info);
      const meta = songMeta(saved);
      await backend.put(COLLS.charts, id, saved);
      await backend.put(COLLS.songs, id, meta);
      return meta;
    },
    async deleteSong(id) {
      const marks = await backend.where(COLLS.marks, 'songId', id);
      await Promise.all(marks.map((m) => backend.del(COLLS.marks, m.id)));
      await backend.del(COLLS.charts, id);
      await backend.del(COLLS.songs, id);
      await backend.del(COLLS.prefs, id);
    },
    // 每首歌的個人設定（目前只有 hs 倍率）：{ id: songId, hs }
    getSongPref(id) { return backend.get(COLLS.prefs, id); },
    putSongPref(pref) { return backend.put(COLLS.prefs, pref.id, pref); },
    listMarks(songId) { return backend.where(COLLS.marks, 'songId', songId); },
    putMark(mark) { return backend.put(COLLS.marks, mark.id, mark); },
    delMark(id) { return backend.del(COLLS.marks, id); },
    // 後端不支援 watch 時回傳 null
    watchMarks(songId, cb, onError) { return backend.watch ? backend.watch(COLLS.marks, 'songId', songId, cb, onError) : null; },
  };
}
