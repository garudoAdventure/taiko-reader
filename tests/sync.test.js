import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryBackend, createRepo } from '../src/store/repo.js';
import { mergeInto } from '../src/store/cloud.js';

test('mergeInto：雲端沒有的補上，較新的歌曲／譜面覆蓋，較舊的不覆蓋', async () => {
  const local = memoryBackend({
    songs: { a: { id: 'a', updatedAt: '2026-12-18 10:00' }, b: { id: 'b', updatedAt: '2026-12-18 09:00' } },
    charts: { a: { id: 'a', v: 'local', updatedAt: '2026-12-18 10:00' } },
    marks: { m1: { id: 'm1', songId: 'a' } },
    prefs: { a: { id: 'a', hs: 1.5 } },
  });
  const cloud = memoryBackend({
    songs: { b: { id: 'b', updatedAt: '2026-12-18 11:00' } },
    charts: { a: { id: 'a', v: 'cloud', updatedAt: '2026-12-18 08:00' } },
    marks: { m2: { id: 'm2', songId: 'a' } },
  });
  const n = await mergeInto(local, cloud);
  assert.equal(n, 4);
  assert.equal((await cloud.get('charts', 'a')).v, 'local');
  assert.equal((await cloud.get('songs', 'b')).updatedAt, '2026-12-18 11:00');
  assert.deepEqual((await cloud.all('marks')).map((m) => m.id).sort(), ['m1', 'm2']);
  assert.equal((await cloud.get('prefs', 'a')).hs, 1.5);
  assert.equal(await mergeInto(local, cloud), 0); // 再跑一次不重複寫
});

test('歌曲設定：存取，刪歌時一起刪', async () => {
  const repo = createRepo(memoryBackend());
  const saved = await repo.saveChart({ id: 's1', title: 't', measures: [] });
  await repo.putSongPref({ id: saved.id, hs: 1.2 });
  assert.equal((await repo.getSongPref('s1')).hs, 1.2);
  await repo.deleteSong('s1');
  assert.equal(await repo.getSongPref('s1'), null);
});
