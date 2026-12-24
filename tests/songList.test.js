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

import { withTimeout, exportErrorMessage } from '../src/ui/songList.js';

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
test('exportErrorMessage：declined 不顯示、rate_limited 請稍候、其他保留原訊息', () => {
  assert.equal(exportErrorMessage({ code: 'declined' }), null);
  assert.equal(exportErrorMessage({ code: 'rate_limited', message: 'x' }), '請稍候再試');
  assert.equal(exportErrorMessage({ code: 'unavailable', message: '壞了' }), '匯出失敗：壞了');
  assert.equal(exportErrorMessage(new Error('e')), '匯出失敗：e');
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
