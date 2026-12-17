import { test } from 'node:test'; import assert from 'node:assert/strict';
import { createChart } from '../src/model/chart.js';
import { memoryBackend, claudeBackend, createRepo } from '../src/store/repo.js';

const mk = (title = 'a') => { const c = createChart({ title });
  c.measures = [{ beats: 4, grid: 4, gogo: false, notes: [] }, { beats: 4, grid: 4, gogo: false, notes: [] }];
  c.events = [{ m: 0, t: 0, bpm: 120 }]; return c; };

test('saveChart 後 listSongs 有一筆且 measureCount 正確', async () => {
  const repo = createRepo(memoryBackend()); const c = mk();
  await repo.saveChart(c);
  const songs = await repo.listSongs();
  assert.equal(songs.length, 1); assert.equal(songs[0].measureCount, 2); assert.equal(songs[0].id, c.id);
  assert.equal((await repo.getChart(c.id)).title, 'a');
});
test('deleteSong 刪掉該歌 marks/logs，不影響其他歌', async () => {
  const repo = createRepo(memoryBackend()); const a = mk('a'), b = mk('b');
  await repo.saveChart(a); await repo.saveChart(b);
  for (const s of [a, b]) {
    await repo.putMark({ id: 'm' + s.id, songId: s.id, kind: 'mnote', m: 0, text: 'x' });
    await repo.addLog({ id: 'l' + s.id, songId: s.id, rangeId: 'r', ok: true });
  }
  await repo.deleteSong(a.id);
  assert.deepEqual(await repo.listMarks(a.id), []); assert.deepEqual(await repo.listLogs(a.id), []);
  assert.equal((await repo.listMarks(b.id)).length, 1); assert.equal((await repo.listLogs(b.id)).length, 1);
  assert.deepEqual((await repo.listSongs()).map((s) => s.id), [b.id]);
  assert.equal(await repo.getChart(a.id), null);
});
test('後端 all 拋錯時 listSongs 也拋錯', async () => {
  const be = memoryBackend(); be.all = async () => { throw { code: 'unavailable' }; };
  await assert.rejects(() => createRepo(be).listSongs());
});
test('delMark', async () => {
  const repo = createRepo(memoryBackend());
  await repo.putMark({ id: 'x', songId: 's', kind: 'mnote', m: 0, text: '' });
  await repo.delMark('x'); assert.deepEqual(await repo.listMarks('s'), []);
});

// --- claudeBackend with a fake db ---
function fakeDb(opts = {}) {
  const paths = []; const docs = new Map();
  const snap = (id, d) => ({ id, exists: d !== undefined, data: () => d, metadata: { fromCache: false } });
  const db = {
    paths,
    collection(path) {
      paths.push(path);
      const q = (filter) => ({
        async get() {
          if (opts.failGet) throw { code: 'unavailable', message: 'down' };
          const ds = [...docs.entries()].filter(([k]) => k.startsWith(path + '/')).map(([k, v]) => snap(k, v))
            .filter((s) => !filter || s.data()[filter[0]] === filter[1]);
          return { docs: ds, empty: ds.length === 0, metadata: { fromCache: false } };
        },
      });
      return {
        ...q(),
        where: (f, op, v) => { assert.equal(op, '=='); return q([f, v]); },
        doc: (id) => ({
          async get() {
            if (opts.failGet) throw { code: 'unavailable', message: 'down' };
            return snap(id, docs.get(`${path}/${id}`));
          },
          async set(o) { docs.set(`${path}/${id}`, Object.freeze(structuredClone(o))); },
          async delete() { docs.delete(`${path}/${id}`); },
        }),
      };
    },
  };
  return db;
}

test('claudeBackend 路徑、回傳複本', async () => {
  const db = fakeDb(); const be = claudeBackend(db, 'u1');
  await be.put('songs', 's1', { id: 's1', n: { a: 1 } });
  assert.ok(db.paths.every((p) => p === 'data/users/u1/lists/songs'));
  const got = await be.get('songs', 's1');
  assert.doesNotThrow(() => { got.n.a = 2; got.extra = 1; });
  assert.equal((await be.get('songs', 's1')).n.a, 1);
  const all = await be.all('songs'); assert.doesNotThrow(() => { all[0].x = 1; });
  assert.equal((await be.where('songs', 'id', 's1')).length, 1);
  assert.equal(await be.get('songs', 'nope'), null);
  await be.del('songs', 's1'); assert.equal(await be.get('songs', 's1'), null);
});
test('claudeBackend 讀取失敗透過 repo.listSongs 以 rejection 傳出', async () => {
  const repo = createRepo(claudeBackend(fakeDb({ failGet: true }), 'u1'));
  await assert.rejects(() => repo.listSongs(), (e) => e.code === 'unavailable');
});

test('delLog 只刪指定的那一筆', async () => {
  const repo = createRepo(memoryBackend());
  await repo.addLog({ id: 'l1', songId: 's', rangeId: 'r', ok: true });
  await repo.addLog({ id: 'l2', songId: 's', rangeId: 'r', ok: false });
  await repo.delLog('l1');
  assert.deepEqual((await repo.listLogs('s')).map((l) => l.id), ['l2']);
});
