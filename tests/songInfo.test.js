import { test } from 'node:test'; import assert from 'node:assert/strict';
import { normalizeTags, collectTags, applySongInfo, songInfoProblem, songPriority } from '../src/model/songInfo.js';
import { createChart } from '../src/model/chart.js';
import { memoryBackend, createRepo } from '../src/store/repo.js';

test('normalizeTags：去空白、去重、去空字串、略過非字串', () => {
  assert.deepEqual(normalizeTags([' 練習中 ', '練習中', '', '  ', 3, '段位  道場']), ['練習中', '段位 道場']);
  assert.deepEqual(normalizeTags(undefined), []);
});
test('collectTags：所有歌的標籤聯集', () => {
  assert.deepEqual(collectTags([{ tags: ['b', 'a'] }, { tags: ['a', 'c'] }, {}]), ['a', 'b', 'c']);
});
test('applySongInfo：空標籤與無難易度會移除欄位', () => {
  assert.deepEqual(applySongInfo({ id: 'x', tags: ['a'], priority: 'high' }, { tags: [], priority: null }), { id: 'x' });
  assert.deepEqual(applySongInfo({ id: 'x' }, { tags: ['a'], priority: 'low' }), { id: 'x', tags: ['a'], priority: 'low' });
  assert.equal(songPriority({ priority: 'bad' }), 'mid');
  assert.equal(songPriority({}), 'mid');
  assert.equal(songPriority({ priority: 'low' }), 'low');
});
test('songInfoProblem：擋掉不合法的標籤與難易度', () => {
  assert.equal(songInfoProblem({}), null);
  assert.ok(songInfoProblem({ tags: 'a' }));
  assert.ok(songInfoProblem({ tags: [1] }));
  assert.ok(songInfoProblem({ priority: 'top' }));
});
test('setSongInfo 存到譜面與清單、不改更新時間；saveChart 保留標籤', async () => {
  const repo = createRepo(memoryBackend());
  const c = createChart({ title: 'a' });
  c.measures = [{ beats: 4, grid: 4, gogo: false, notes: [] }]; c.events = [{ m: 0, t: 0, bpm: 120 }];
  const saved = await repo.saveChart(c);
  const meta = await repo.setSongInfo(c.id, { tags: ['x', 'x', 'y'], priority: 'high' });
  assert.deepEqual(meta.tags, ['x', 'y']); assert.equal(meta.priority, 'high');
  assert.equal(meta.updatedAt, saved.updatedAt);
  const chart = await repo.getChart(c.id);
  assert.deepEqual(chart.tags, ['x', 'y']);
  await repo.saveChart(chart);
  const [s] = await repo.listSongs();
  assert.deepEqual(s.tags, ['x', 'y']); assert.equal(s.priority, 'high');
  await assert.rejects(() => repo.setSongInfo('nope', { tags: [] }));
});
