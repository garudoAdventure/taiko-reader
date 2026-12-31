import { test } from 'node:test'; import assert from 'node:assert/strict';
import { createChart } from '../src/model/chart.js';
import { memoryBackend, createRepo } from '../src/store/repo.js';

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
test('deleteSong 刪掉該歌 marks，不影響其他歌', async () => {
  const repo = createRepo(memoryBackend()); const a = mk('a'), b = mk('b');
  await repo.saveChart(a); await repo.saveChart(b);
  for (const s of [a, b]) {
    await repo.putMark({ id: 'm' + s.id, songId: s.id, kind: 'mnote', m: 0, text: 'x' });
  }
  await repo.deleteSong(a.id);
  assert.deepEqual(await repo.listMarks(a.id), []);
  assert.equal((await repo.listMarks(b.id)).length, 1);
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
test('practiceCounts 依歌曲統計練習段狀態，只算範圍標記，狀態不明當生疏', async () => {
  const repo = createRepo(memoryBackend());
  const put = (id, songId, kind, status) => repo.putMark({ id, songId, kind, status });
  await put('1', 'a', 'range', 'todo'); await put('2', 'a', 'range', 'done'); await put('3', 'a', 'range', undefined);
  await put('4', 'a', 'mnote'); await put('5', 'b', 'range', 'doing'); await put('6', 'c', 'count');
  const n = await repo.practiceCounts();
  assert.deepEqual(n.get('a'), { total: 3, todo: 2, doing: 0, done: 1 });
  assert.deepEqual(n.get('b'), { total: 1, todo: 0, doing: 1, done: 0 });
  assert.equal(n.has('c'), false);
});
