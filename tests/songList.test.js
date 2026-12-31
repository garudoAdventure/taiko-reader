import { test } from 'node:test'; import assert from 'node:assert/strict';
import { parseRoute, sortSongs } from '../src/ui/songList.js';

test('parseRoute：清單、匯入、歌曲、編輯、未知', () => {
  for (const h of ['', '#', undefined]) assert.deepEqual(parseRoute(h), { name: 'list' });
  assert.deepEqual(parseRoute('#import'), { name: 'import' });
  assert.deepEqual(parseRoute('#song-abc1'), { name: 'song', id: 'abc1' });
  assert.deepEqual(parseRoute('#edit-abc1'), { name: 'edit', id: 'abc1' });
  for (const h of ['#song-', '#edit-', '#foo', '#/song-x', '#import-x', '#song-a/b']) {
    assert.equal(parseRoute(h).name, 'unknown', h);
  }
});
test('sortSongs 依更新時間新到舊，缺時間排最後，不改動原陣列', () => {
  const a = [{ id: 'a', updatedAt: '2026-12-01 10:00' }, { id: 'b', updatedAt: '2026-12-17 09:00' }, { id: 'c' }, { id: 'd', updatedAt: '2026-12-17 21:30' }];
  const copy = [...a];
  assert.deepEqual(sortSongs(a).map((s) => s.id), ['d', 'b', 'a', 'c']);
  assert.deepEqual(a, copy);
});
test('sortSongs 先依難易度易 → 普 → 難（沒設定當普），同難易度再依更新時間', () => {
  const a = [
    { id: 'hard', priority: 'high', updatedAt: '2026-12-24 10:00' },
    { id: 'none', updatedAt: '2026-12-01 10:00' },
    { id: 'easy', priority: 'low', updatedAt: '2026-01-01 10:00' },
    { id: 'mid', priority: 'mid', updatedAt: '2026-12-20 10:00' },
  ];
  assert.deepEqual(sortSongs(a).map((s) => s.id), ['easy', 'mid', 'none', 'hard']);
});

import { withTimeout } from '../src/ui/songList.js';

test('withTimeout：成功回傳值、失敗原樣拋出、逾時拋出 timeout 錯誤', async () => {
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7);
  const boom = new Error('boom');
  await assert.rejects(withTimeout(Promise.reject(boom), 50), (e) => e === boom);
  await assert.rejects(withTimeout(new Promise(() => {}), 20), (e) => e.timeout === true);
  // 逾時後才解開的 promise 不會再有影響
  let late;
  const slow = new Promise((r) => { late = r; });
  await assert.rejects(withTimeout(slow, 10), (e) => e.timeout === true);
  late(1);
});
import { shouldReroute } from '../src/ui/songList.js';
test('I1：只有等 repo 的清單在 repo 到時才重跑路由', () => {
  assert.equal(shouldReroute(true, { x: 1 }), true);
  assert.equal(shouldReroute(true, null), false);   // 還沒有 repo
  assert.equal(shouldReroute(false, { x: 1 }), false); // 閱讀器／匯入畫面不重掛
  assert.equal(shouldReroute(false, null), false);
});
test('parseRoute：重新匯入', () => {
  assert.deepEqual(parseRoute('#reimport-abc_1'), { name: 'reimport', id: 'abc_1' });
});

import { filterByTags } from '../src/ui/songList.js';

test('sortSongs 難易度可反向；依狀態數量排序，沒有練習段的一律最後，同分依難易度', () => {
  const a = [
    { id: 'none', priority: 'low' }, { id: 'x', priority: 'high' }, { id: 'y', priority: 'low' }, { id: 'z', priority: 'mid' },
  ];
  const n = (todo, doing, done) => ({ total: todo + doing + done, todo, doing, done });
  const practice = new Map([['x', n(1, 0, 3)], ['y', n(1, 2, 0)], ['z', n(4, 1, 0)]]);
  const ids = (o) => sortSongs(a, { practice, ...o }).map((s) => s.id);
  assert.deepEqual(ids({ key: 'prio', desc: true }), ['x', 'z', 'none', 'y']);
  assert.deepEqual(ids({ key: 'todo' }), ['z', 'y', 'x', 'none']);
  assert.deepEqual(ids({ key: 'todo', desc: false }), ['y', 'x', 'z', 'none']);
  assert.deepEqual(ids({ key: 'doing' }), ['y', 'z', 'x', 'none']);
  assert.deepEqual(ids({ key: 'done' }), ['x', 'y', 'z', 'none']);
});
test('filterByTags：沒選＝全部，選多個要全部都有', () => {
  const a = [{ id: 'a', tags: ['連打', '變速'] }, { id: 'b', tags: ['連打'] }, { id: 'c' }];
  const ids = (t) => filterByTags(a, t).map((s) => s.id);
  assert.deepEqual(ids([]), ['a', 'b', 'c']);
  assert.deepEqual(ids(['連打']), ['a', 'b']);
  assert.deepEqual(ids(new Set(['連打', '變速'])), ['a']);
  assert.deepEqual(ids(['沒有']), []);
});
