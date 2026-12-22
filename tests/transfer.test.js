import { test } from 'node:test'; import assert from 'node:assert/strict';
import { createChart } from '../src/model/chart.js';
import { buildExport, parseImport, asCopy } from '../src/store/transfer.js';

const fixture = () => { const c = createChart({ title: '曲' });
  c.measures = [{ beats: 4, grid: 4, gogo: false, notes: [{ t: 0, type: 'd' }] }];
  c.events = [{ m: 0, t: 0, bpm: 120 }];
  const marks = [
    { id: 'n1', songId: c.id, kind: 'mnote', m: 0, text: 'hi', updatedAt: 'x' },
    { id: 'r1', songId: c.id, kind: 'range', m0: 0, m1: 0, color: '#9b7bff', text: '', practice: true, status: 'todo', updatedAt: 'x' },
    { id: `${c.id}-h0`, songId: c.id, kind: 'hands', m: 0, map: { 0: 'L' } },
  ];
  const logs = [{ id: 'l1', songId: c.id, rangeId: 'r1', at: 'x', ok: true, memo: '' }];
  return { c, marks, logs };
};
const text = (o) => JSON.stringify(o);

test('parseImport 壞 JSON / format 不符 / 較新版本 / chart 無效', () => {
  const { c, marks, logs } = fixture(); const ex = buildExport(c, marks, logs);
  assert.equal(parseImport('{').ok, false);
  assert.equal(parseImport(text({ ...ex, format: 'zzz' })).ok, false);
  const v2 = parseImport(text({ ...ex, version: 2 })); assert.equal(v2.ok, false); assert.match(v2.error, /較新版本/);
  const bad = structuredClone(ex); bad.chart.events = [];
  assert.equal(parseImport(text(bad)).ok, false);
  const nonotes = structuredClone(ex); delete nonotes.chart.measures[0].notes;
  assert.equal(parseImport(text(nonotes)).ok, false);
});
test('parseImport 驗證 marks 與 logs 形狀', () => {
  const { c, marks, logs } = fixture();
  const tryMut = (f) => { const ex = structuredClone(buildExport(c, marks, logs)); f(ex); return parseImport(text(ex)); };
  assert.equal(tryMut((e) => { e.marks[0].id = 5; }).ok, false);
  assert.equal(tryMut((e) => { e.marks[0].songId = 'other'; }).ok, false);
  assert.equal(tryMut((e) => { e.marks[0].kind = 'zzz'; }).ok, false);
  assert.equal(tryMut((e) => { delete e.marks[2].map; }).ok, false);
  assert.equal(tryMut((e) => { delete e.logs[0].rangeId; }).ok, false);
  assert.equal(tryMut((e) => { e.logs[0].ok = 'yes'; }).ok, false);
  assert.equal(tryMut((e) => { e.marks = null; }).ok, false);
  assert.equal(tryMut(() => {}).ok, true);
});
test('buildExport → JSON → parseImport 往返相等', () => {
  const { c, marks, logs } = fixture(); const ex = buildExport(c, marks, logs);
  const r = parseImport(JSON.stringify(ex)); assert.equal(r.ok, true);
  assert.deepEqual(r.data, ex);
});
test('asCopy 換新 id 並重新指向', () => {
  const { c, marks, logs } = fixture(); const ex = buildExport(c, marks, logs);
  const before = structuredClone(ex); const cp = asCopy(ex);
  assert.deepEqual(ex, before);
  assert.notEqual(cp.chart.id, c.id); assert.equal(cp.chart.title, '曲（副本）');
  for (const [o, n] of marks.map((o, i) => [o, cp.marks[i]])) { assert.notEqual(n.id, o.id); assert.equal(n.songId, cp.chart.id); }
  assert.equal(cp.marks[2].id, `${cp.chart.id}-h0`);
  assert.notEqual(cp.logs[0].id, 'l1'); assert.equal(cp.logs[0].rangeId, cp.marks[1].id);
  assert.equal(cp.logs[0].songId, cp.chart.id);
  assert.equal(parseImport(JSON.stringify(cp)).ok, true);
});

import { createRepo, memoryBackend } from '../src/store/repo.js';
import { exportFilename, exportSong, resolveImport, importBundle } from '../src/store/transfer.js';

test('exportFilename 去掉檔名不能用的字元', () => {
  assert.equal(exportFilename({ title: 'A/B:C?' }), 'A_B_C_.taiko.json');
  assert.equal(exportFilename({ title: '  ' }), '譜面.taiko.json');
});
test('exportSong 以 downloads.save 存出完整資料；downloads 為 null 回 false', async () => {
  const { c, marks, logs } = fixture();
  const repo = createRepo(memoryBackend());
  const saved = await repo.saveChart(c);
  for (const m of marks) await repo.putMark(m);
  for (const l of logs) await repo.addLog(l);
  assert.equal(await exportSong(repo, null, c.id), false);
  let call = null;
  assert.equal(await exportSong(repo, { save: async (a) => { call = a; } }, c.id), true);
  assert.equal(call.filename, '曲.taiko.json');
  const back = parseImport(call.data);
  assert.equal(back.ok, true);
  assert.equal(back.data.chart.updatedAt, saved.updatedAt);
  assert.equal(back.data.marks.length, 3);
  assert.equal(back.data.logs.length, 1);
});
test('resolveImport：無衝突直接寫、衝突要問、覆蓋／另存／取消', () => {
  const { c, marks, logs } = fixture(); const data = buildExport(c, marks, logs);
  assert.deepEqual(resolveImport(data, false), { action: 'write', data });
  assert.deepEqual(resolveImport(data, true), { action: 'ask' });
  assert.deepEqual(resolveImport(data, true, 'overwrite'), { action: 'write', data });
  const cp = resolveImport(data, true, 'copy');
  assert.equal(cp.action, 'write'); assert.notEqual(cp.data.chart.id, c.id);
  assert.deepEqual(resolveImport(data, true, null), { action: 'cancel' });
  assert.deepEqual(resolveImport(data, true, 'cancel'), { action: 'cancel' });
});
test('importBundle 寫入譜面、筆記、紀錄；覆蓋時清掉舊的多餘筆記與紀錄', async () => {
  const { c, marks, logs } = fixture();
  const repo = createRepo(memoryBackend());
  await repo.saveChart(c);
  await repo.putMark({ id: 'stale', songId: c.id, kind: 'mnote', m: 0, text: 'old', updatedAt: 'x' });
  await repo.addLog({ id: 'stale-log', songId: c.id, rangeId: 'r1', at: 'x', ok: false, memo: '' });
  await importBundle(repo, buildExport(c, marks, logs));
  assert.deepEqual((await repo.listMarks(c.id)).map((m) => m.id).sort(), marks.map((m) => m.id).sort());
  assert.deepEqual((await repo.listLogs(c.id)).map((l) => l.id), ['l1']);
  assert.equal((await repo.listSongs()).length, 1);
});

test('F3 parseImport：筆記的小節、顏色、狀態、手順位置都要合法', () => {
  const { c, marks, logs } = fixture();
  const bad = (f) => { const ex = structuredClone(buildExport(c, marks, logs)); f(ex); const r = parseImport(text(ex)); assert.equal(r.ok, false); assert.ok(r.error); return r.error; };
  bad((e) => { e.marks[0].m = 1.5; });
  bad((e) => { e.marks[0].m = -1; });
  bad((e) => { e.marks[0].text = 5; });
  bad((e) => { e.marks[1].m0 = '0'; });
  bad((e) => { e.marks[1].m0 = 1; e.marks[1].m1 = 0; });
  bad((e) => { e.marks[1].color = 'red;background:url(x)'; });
  bad((e) => { e.marks[1].status = 'zzz'; });
  bad((e) => { delete e.marks[1].status; });
  bad((e) => { e.marks[2].m = 7; });
  bad((e) => { e.marks[2].map = { '-1': 'L' }; });
  bad((e) => { e.marks[2].map = { '1.5': 'L' }; });
  bad((e) => { e.marks[2].map = { 0: 'X' }; });
  bad((e) => { e.marks[2].map = { 99999: 'L' }; });
});

test('超出譜面的小節筆記與範圍仍可匯入（之後標示「超出譜面」）', () => {
  const { c, marks, logs } = fixture();
  const ex = structuredClone(buildExport(c, marks, logs));
  ex.marks[0].m = 5; ex.marks[1].m0 = 2; ex.marks[1].m1 = 9;
  const r = parseImport(text(ex));
  assert.equal(r.ok, true, r.error);
});

test('匯入：範圍標記的拍子位置（t0/t1）可省略；有的話要合理', () => {
  const { c, marks, logs } = fixture();
  const tryRange = (extra) => { const ex = structuredClone(buildExport(c, marks, logs)); Object.assign(ex.marks[1], extra); return parseImport(text(ex)).ok; };
  assert.equal(tryRange({}), true);
  assert.equal(tryRange({ t0: 48, t1: 96 }), true);
  assert.equal(tryRange({ t0: 96, t1: 48 }), false);
  assert.equal(tryRange({ t0: 48 }), false);
  assert.equal(tryRange({ t0: 1.5, t1: 96 }), false);
});
test('匯入：分隔線位置要是非負整數', () => {
  const { c, marks, logs } = fixture();
  const tryDiv = (d) => { const ex = structuredClone(buildExport(c, marks, logs)); ex.marks.push({ id: 'd1', songId: c.id, kind: 'divider', ...d }); return parseImport(text(ex)).ok; };
  assert.equal(tryDiv({ m: 0, t: 6 }), true);
  assert.equal(tryDiv({ m: 0, t: -6 }), false);
  assert.equal(tryDiv({ m: 0.5, t: 0 }), false);
});
test('匯入：數字標記位置與數字要合法', () => {
  const { c, marks, logs } = fixture();
  const tryCount = (d) => { const ex = structuredClone(buildExport(c, marks, logs)); ex.marks.push({ id: 'c1', songId: c.id, kind: 'count', ...d }); return parseImport(text(ex)).ok; };
  const pos = { m0: 0, t0: 0, m1: 0, t1: 48 };
  assert.equal(tryCount({ ...pos, n: 7 }), true);
  assert.equal(tryCount({ ...pos, n: 0 }), false);
  assert.equal(tryCount({ ...pos, n: 1.5 }), false);
  assert.equal(tryCount({ ...pos, n: 1000 }), false);
  assert.equal(tryCount({ ...pos }), false);
  assert.equal(tryCount({ m0: 1, t0: 0, m1: 0, t1: 48, n: 7 }), false);
  assert.equal(tryCount({ m0: 0, m1: 0, n: 7 }), false);
});
test('匯入：紅藍點內容要合法；另存副本時 id 換成新歌', () => {
  const { c, marks, logs } = fixture();
  const withDots = (map, m = 0) => { const ex = structuredClone(buildExport(c, marks, logs)); ex.marks.push({ id: `${c.id}-o${m}`, songId: c.id, kind: 'dots', m, map }); return ex; };
  assert.equal(parseImport(text(withDots({ 0: 'd' }))).ok, true);
  assert.equal(parseImport(text(withDots({ 0: 'L' }))).ok, false);
  assert.equal(parseImport(text(withDots({ 999: 'k' }))).ok, false);
  assert.equal(parseImport(text(withDots({ 0: 'd' }, 5))).ok, false);
  const cp = asCopy(withDots({ 0: 'k' }));
  const d = cp.marks.find((k) => k.kind === 'dots');
  assert.equal(d.id, `${cp.chart.id}-o0`);
});
