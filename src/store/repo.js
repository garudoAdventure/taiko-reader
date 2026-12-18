import { localStamp } from '../model/chart.js';

const COLLS = { songs: 'songs', charts: 'charts', marks: 'marks', logs: 'logs', prefs: 'prefs' };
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn) {
  try { return await fn(); } catch (e) {
    if (e && e.code === 'unavailable') {
      await sleep(200 + Math.random() * 400);
      return fn();
    }
    throw e;
  }
}

export function claudeBackend(db, uid) {
  const col = (c) => db.collection(`data/users/${uid}/lists/${c}`);
  const dataOf = (snap) => clone(snap.data());
  return {
    async get(c, id) {
      const snap = await withRetry(() => col(c).doc(id).get());
      return snap.exists ? dataOf(snap) : null;
    },
    async put(c, id, obj) { await withRetry(() => col(c).doc(id).set(clone(obj))); },
    async del(c, id) { await withRetry(() => col(c).doc(id).delete()); },
    async where(c, field, value) {
      const snap = await withRetry(() => col(c).where(field, '==', value).get());
      return snap.docs.map(dataOf);
    },
    async all(c) {
      const snap = await withRetry(() => col(c).get());
      return snap.docs.map(dataOf);
    },
    watch(c, field, value, cb, onError) {
      const q = field === undefined ? col(c) : col(c).where(field, '==', value);
      return q.onSnapshot((snap) => {
        if (snap.metadata?.fromCache && snap.empty) return;
        cb(snap.docs.map(dataOf));
      }, onError);
    },
  };
}

export function createRepo(backend) {
  const byUpdated = (a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0);
  return {
    async listSongs() { return (await backend.all(COLLS.songs)).sort(byUpdated); },
    getChart(id) { return backend.get(COLLS.charts, id); },
    async saveChart(chart) {
      const saved = { ...chart, updatedAt: localStamp() };
      const meta = {
        id: saved.id, title: saved.title, course: saved.course, level: saved.level,
        measureCount: saved.measures.length, updatedAt: saved.updatedAt,
      };
      await backend.put(COLLS.charts, saved.id, saved);
      await backend.put(COLLS.songs, saved.id, meta);
      return saved;
    },
    async deleteSong(id) {
      const [marks, logs] = await Promise.all([
        backend.where(COLLS.marks, 'songId', id), backend.where(COLLS.logs, 'songId', id),
      ]);
      await Promise.all([
        ...marks.map((m) => backend.del(COLLS.marks, m.id)),
        ...logs.map((l) => backend.del(COLLS.logs, l.id)),
      ]);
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
    listLogs(songId) { return backend.where(COLLS.logs, 'songId', songId); },
    addLog(log) { return backend.put(COLLS.logs, log.id, log); },
    delLog(id) { return backend.del(COLLS.logs, id); },
  };
}
