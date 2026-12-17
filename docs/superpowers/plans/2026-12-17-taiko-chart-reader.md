# 太鼓譜面閱讀器 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把譜面 wiki 的譜面圖片辨識成資料，做成可左右捲動、可做筆記與練習追蹤、電腦與手機（橫放）同步的 Claude artifact 閱讀器。

**Architecture:** 無建置步驟的原生 ES modules 網頁，以多檔方式發布為 artifact（`index.html` + `css/` + `src/`）。純邏輯（資料模型、時間軸、統計、筆記錨點、辨識、OCR 解析、匯出入、儲存庫）放在 `src/model`、`src/recognize`、`src/store`，用 `node --test` 測試；畫面放在 `src/ui`，用本機靜態伺服器＋瀏覽器驗證。儲存走 artifact 的 `db` 能力（使用者私人區），本機開發時自動改用記憶體後端。

**Tech Stack:** HTML/CSS/原生 JavaScript（ES2022 modules），Canvas 2D，Node 22 內建 `node:test`，Claude artifact 能力：`db`、`user`、`assets`、`sample`（images）、`downloads`。不用任何第三方函式庫。

**Spec:** `docs/specs/2026-12-17-taiko-chart-reader-design.md`

## Global Constraints

- 介面文字一律繁體中文。
- 必須在電腦寬螢幕、約 700px 寬的 claude.ai 側邊窗格、**橫放手機（高度約 360–430px）**都好用；手機直放只需能用。觸控目標至少 44px，輸入框字級 16px。
- 不用 `alert`／`confirm`／`prompt`；所有對話框自製（`src/ui/dialog.js`）。
- 不 fetch 任何外部網址；圖片只能由使用者上傳。
- 來自 db、OCR、匯入檔的值一律用 `textContent` 或在 Canvas 上 `fillText` 呈現，絕不拼進 innerHTML。
- `claude.use(name)` 可能回傳 `null`（最久 60 秒以上）：畫面先出來，能力到了再啟用；`null` 時隱藏對應功能並顯示原因。
- db 路徑一律在使用者私人區：`data/users/<uid>/lists/<集合>`。**一個項目一份文件**；絕不在讀取完成前寫入預設資料；`set` 會整份覆蓋，所以只寫單一項目文件。
- 能力宣告（Task 17 用 `declare_capabilities`）：`{db:{}, user:{}, assets:{}, sample:{images:true}, downloads:true}`。
- 播放只有自動捲動，**沒有任何聲音**。
- 不支援分歧譜面；一首歌只有一張圖。
- 時間比例（預設）＝像遊戲：每拍寬度 ∝ HS；播放時捲動速度 ∝ BPM×HS。等寬＝每拍等寬。
- 位置單位：每拍 `TPB = 48` ticks；格子密度選項（每拍格數）`GRIDS = [4, 6, 8, 12]`（即 16／24／32／48 分）。
- 筆記錨點＝（小節索引 `m`，小節內 tick `t`），不依賴音符 id。
- 範圍標記 5 種顏色：`#9b7bff`、`#ff8a00`、`#2fbf71`、`#3fa7ff`、`#ff5fa2`。
- 練習狀態：`todo`（待練）→ `doing`（練習中）→ `done`（已熟練）。
- 所有 commit 訊息結尾加上 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。

## Review Focus

1. **db 不可用或很慢**（未登入、`use("db")` 回 `null`、首次讀取逾時）：畫面仍可開啟並明確說明「需要登入 claude.ai 才能存檔」，不寫入任何預設資料，已輸入的筆記不會被空白快照覆蓋。→ Task 5 測試 `repo` 在後端讀取失敗時拋錯而非回傳空清單；Task 16 手動驗證。
2. **HS 為 0、負數或缺少 BPM**：版面與播放不得出現 0 寬、NaN 或無限迴圈。→ Task 2 測試 `hs: 0`、`hs: -1` 會夾到 `0.1`；缺 BPM 時 `validateChart` 回錯誤、完成按鈕停用。
3. **上傳錯誤圖片**（非 wiki 譜面、找不到軌道）：清楚錯誤訊息、不存任何東西。→ Task 6 測試全白圖片拋出 `RecognizeError`。
4. **重新校正後小節數變少**：落在不存在小節上的筆記、範圍、手順不得讓畫面崩潰，要被標示出來。→ Task 4 測試 `clampRanges`、`pruneHands`。
5. **匯入檔損壞、版本較新、或同一首歌已存在**：損壞與較新版本被拒絕並顯示原因；已存在時詢問覆蓋或另存。→ Task 5 測試 `parseImport` 與 `asCopy`。

---

## 檔案結構

```
index.html                 外殼：載入 css/app.css 與 src/main.js
css/app.css                全部樣式
src/main.js                啟動、hash 路由、取得能力、建立 repo
src/model/chart.js         譜面資料模型與編輯
src/model/timing.js        時間軸：tick↔秒↔x
src/model/stats.js         基本統計
src/model/annotations.js   筆記／範圍／手順／練習紀錄邏輯
src/model/undo.js          復原堆疊
src/store/repo.js          儲存庫＋記憶體後端＋Claude db 後端
src/store/transfer.js      匯出／匯入
src/recognize/palette.js   由範例圖校準的顏色常數
src/recognize/layout.js    找軌道列、小節框、拍數、GOGO
src/recognize/notes.js     找音符與長條
src/recognize/quantize.js  對齊格子、判定可疑
src/recognize/index.js     recognize() 總入口
src/recognize/ocr.js       Claude 讀文字：分段、提示詞、解析、合併
src/ui/dialog.js           自製對話框
src/ui/geometry.js         長帶幾何與點擊判定（純函式）
src/ui/strip.js            Canvas 長帶（虛擬化繪製）
src/ui/playback.js         自動捲動
src/ui/reader.js           閱讀器畫面（工具列、長帶、可收合面板）
src/ui/panels.js           練習段／筆記／統計分頁
src/ui/annotate.js         新增與編輯三種筆記
src/ui/importer.js         上傳、辨識、總覽檢查
src/ui/measureEditor.js    單一小節修正
src/ui/songList.js         歌曲清單、匯入備份
tests/helpers/png.js       測試用 PNG 解碼（RGBA 8-bit、非交錯）
tests/fixtures/            測試資料與開發用種子譜面
tests/*.test.js
```

## 共用資料型別（所有任務都以此為準）

```js
// Chart（存在 charts 集合，id 同歌曲 id）
{ version: 1, id, title, course, level,          // course 例 "おに"，level 星數
  measures: [{ beats: 4, grid: 4, gogo: false, notes: [{ t, type }] }], // type: 'd'|'k'|'D'|'K'
  events:   [{ m, t, bpm?, hs? }],               // 依 (m,t) 排序；第一個必須是 m0 t0 且有 bpm
  spans:    [{ type, m0, t0, m1, t1, count? }],  // type: 'roll'|'bigroll'|'balloon'
  flags:    { [m]: string[] },                   // 'overlap'|'offgrid'|'label'|'nobpm'
  source:   { assetId, width, height, boxes: [[x0,y0,x1,y1], ...] } | null,
  createdAt, updatedAt }                          // 本地時間字串 'YYYY-MM-DD HH:mm'
// SongMeta（songs 集合）
{ id, title, course, level, measureCount, updatedAt }
// Mark（marks 集合）
{ id, songId, kind: 'mnote', m, text, updatedAt }
{ id, songId, kind: 'range', m0, m1, color, text, practice, status, updatedAt }
{ id: `${songId}-h${m}`, songId, kind: 'hands', m, map: { [t]: 'L'|'R' } }
// Log（logs 集合）
{ id, songId, rangeId, at, ok, memo }
```

小節索引 `m` 從 0 起算，畫面顯示 `m + 1`。

---

### Task 1: 專案骨架與譜面資料模型

**Files:**
- Create: `.gitignore`、`package.json`、`index.html`、`css/app.css`、`src/main.js`、`src/model/chart.js`
- Test: `tests/chart.test.js`

**Interfaces:**
- Produces（`src/model/chart.js`）：
  - `export const TPB = 48`、`export const GRIDS = [4, 6, 8, 12]`、`export const NOTE_CYCLE = [null, 'd', 'k', 'D', 'K']`
  - `newId(): string` — 12 字元 `[a-z0-9]`
  - `localStamp(date = new Date()): string` — 本地時間 `'YYYY-MM-DD HH:mm'`
  - `createChart({ title = '', course = '', level = 0 } = {}): Chart`
  - `measureTicks(measure): number` — `beats * TPB`
  - `snapTick(t, grid): number` — 對齊到 `TPB / grid` 的倍數
  - `getNote(chart, m, t): string | null`
  - `setNote(chart, m, t, type | null): void`（就地修改，保持 notes 依 t 排序）
  - `cycleNote(chart, m, t): string | null` — 依 `NOTE_CYCLE` 前進一格並回傳新類型
  - `validateChart(chart): string[]` — 回傳中文錯誤訊息，空陣列代表有效

- [ ] **Step 1: 初始化專案**

`git init`；`.gitignore` 含 `node_modules/`。`package.json`：`{"name":"taiko-chart-reader","private":true,"type":"module","scripts":{"test":"node --test tests/"}}`。`index.html` 含 viewport meta、`<title>太鼓譜面閱讀器</title>`、`claude:search` meta（描述：匯入太鼓譜面圖片，辨識成可左右捲動的長帶，加筆記與練習段）、`<main id="app">載入中…</main>`、`<script type="module" src="src/main.js">`。`src/main.js` 暫時只把 `#app` 文字設為「太鼓譜面閱讀器」。`css/app.css` 依 `sketches/layout.html` 的配色建立 CSS 變數（`--don:#e8432f`、`--ka:#3fb6d6`、`--roll:#f3d23a`、`--balloon:#f5a623`、`--gogo:#f6c3c3`、`--prac:#ff8a00`），支援 `data-theme` 亮暗色。

- [ ] **Step 2: 寫失敗的測試**

```js
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { TPB, createChart, setNote, getNote, cycleNote, snapTick, validateChart } from '../src/model/chart.js';
const two = () => { const c = createChart({ title: 'x' });
  c.measures = [{ beats: 4, grid: 4, gogo: false, notes: [] }, { beats: 4, grid: 4, gogo: false, notes: [] }];
  c.events = [{ m: 0, t: 0, bpm: 120, hs: 1 }]; return c; };
test('cycleNote 依序 空→d→k→D→K→空', () => { const c = two();
  assert.deepEqual([1,2,3,4,5].map(() => cycleNote(c, 0, 12)), ['d','k','D','K',null]); });
test('setNote 保持排序', () => { const c = two(); setNote(c,0,24,'k'); setNote(c,0,0,'d');
  assert.deepEqual(c.measures[0].notes.map(n => n.t), [0, 24]); assert.equal(getNote(c,0,24), 'k'); });
test('snapTick', () => { assert.equal(snapTick(13, 4), 12); assert.equal(snapTick(17, 6), 16); assert.equal(TPB, 48); });
test('validateChart 缺 BPM 報錯', () => { const c = two(); c.events = [{ m:0, t:0, hs:1 }];
  assert.ok(validateChart(c).length > 0); assert.deepEqual(validateChart(two()), []); });
test('validateChart 音符超出小節報錯', () => { const c = two(); c.measures[0].notes = [{ t: 4*48, type: 'd' }];
  assert.ok(validateChart(c).length > 0); });
```

- [ ] **Step 3: 執行確認失敗** — `npm test`，預期 FAIL（模組不存在）。
- [ ] **Step 4: 實作 `src/model/chart.js`**（介面如上）。
- [ ] **Step 5: 執行確認通過** — `npm test`，預期全部 PASS。
- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat: 專案骨架與譜面資料模型"`

---

### Task 2: 時間軸（tick ↔ 秒 ↔ x）

**Files:**
- Create: `src/model/timing.js`
- Test: `tests/timing.test.js`

**Interfaces:**
- Consumes: `TPB`、Chart
- Produces:
  - `buildTimeline(chart): Timeline` — `{ measureTick0: number[], totalTicks, segs: [{ tick0, tick1, bpm, hs, time0, gx0 }], duration }`；`gx0` 為以「拍×HS」計的遊戲座標起點（單位：拍）
  - `absTick(tl, m, t): number`
  - `measureAtTick(tl, tick): number`
  - `timeAt(tl, tick): number`（秒）、`tickAtTime(tl, sec): number`
  - `xAt(tl, tick, mode: 'game'|'even', ppb): number`、`tickAtX(tl, x, mode, ppb): number`（`ppb` = 每拍像素）

事件規則：BPM 與 HS 各自沿用上一個值；HS 預設 1；版面計算用 `Math.max(0.1, Math.abs(hs))`；BPM 缺少時沿用前值，第一個也缺則視為 120 並由 `validateChart` 擋下完成。

- [ ] **Step 1: 寫失敗的測試**

```js
const mk = (events, n = 2) => ({ measures: Array.from({ length: n }, () => ({ beats: 4, grid: 4, gogo: false, notes: [] })), events, spans: [] });
test('BPM120 一小節 2 秒', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:120,hs:1 }]));
  assert.equal(timeAt(tl, absTick(tl,1,0)), 2); assert.equal(tl.duration, 4); });
test('小節開頭變 BPM240', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:120,hs:1 },{ m:1,t:0,bpm:240 }]));
  assert.equal(tl.duration, 3); });
test('遊戲模式間距 ∝ HS，小節中途變速', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:120,hs:1 },{ m:1,t:96,hs:2 }]));
  assert.equal(xAt(tl, tl.totalTicks, 'game', 10), 100); assert.equal(xAt(tl, tl.totalTicks, 'even', 10), 80);
  assert.equal(tl.duration, 4); });
test('tickAtX 與 xAt 互逆', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:150,hs:0.5 },{ m:1,t:48,hs:1.5 }]));
  for (const k of [0, 30, 200, 380]) assert.ok(Math.abs(tickAtX(tl, xAt(tl,k,'game',20), 'game', 20) - k) < 1e-6); });
test('HS 0 夾到 0.1、負數取絕對值', () => { const tl = buildTimeline(mk([{ m:0,t:0,bpm:120,hs:0 },{ m:1,t:0,hs:-1 }]));
  assert.ok(Math.abs(xAt(tl, tl.totalTicks, 'game', 10) - 44) < 1e-9); });
test('變拍子 3/4', () => { const c = mk([{ m:0,t:0,bpm:120,hs:1 }]); c.measures[0].beats = 3;
  const tl = buildTimeline(c); assert.equal(absTick(tl,1,0), 144); assert.equal(measureAtTick(tl, 150), 1); });
```

- [ ] **Step 2: 執行確認失敗** — `npm test`
- [ ] **Step 3: 實作 `src/model/timing.js`**；`segs` 在每個事件與每個小節邊界切段，查詢用二分搜尋。
- [ ] **Step 4: 執行確認通過** — `npm test`
- [ ] **Step 5: Commit** — `feat: 時間軸計算`

---

### Task 3: 基本統計

**Files:**
- Create: `src/model/stats.js`
- Test: `tests/stats.test.js`

**Interfaces:**
- Consumes: `buildTimeline`、`absTick`
- Produces: `computeStats(chart): { total, don, ka, donRatio, longest: { count, startMeasure }, bpmMin, bpmMax, duration }` — 大音符算進咚／咔；`donRatio` 為 0–1；連段＝相鄰音符間隔 ≤ `TPB/4`（16 分）ticks，可跨小節；`startMeasure` 為 1 起算；長條（連打、氣球）不計入音符數。

- [ ] **Step 1: 寫失敗的測試** — 建一個 2 小節譜面：第 0 小節 t=0,12,24,36 為 d,k,D,K；第 1 小節 t=0 為 d、t=96 為 k；事件 BPM 120 與第 1 小節的 BPM 180。斷言：`total 6`、`don 3`、`ka 3`、`donRatio 0.5`、`longest {count:4, startMeasure:1}`（第 1 小節的 t=0 距前一音符 156 ticks，不相連）、`bpmMin 120`、`bpmMax 180`、`duration` 等於 `2 + 4*60/180`。空譜面：`total 0`、`donRatio 0`、`longest.count 0`。
- [ ] **Step 2: 執行確認失敗**
- [ ] **Step 3: 實作**
- [ ] **Step 4: 執行確認通過**
- [ ] **Step 5: Commit** — `feat: 基本統計`

---

### Task 4: 筆記、手順、練習紀錄邏輯與復原堆疊

**Files:**
- Create: `src/model/annotations.js`、`src/model/undo.js`
- Test: `tests/annotations.test.js`、`tests/undo.test.js`

**Interfaces:**
- Consumes: `newId`、`localStamp`、`getNote`、Chart
- Produces（`annotations.js`）：
  - `RANGE_COLORS`（Global Constraints 的 5 色）、`STATUSES = ['todo','doing','done']`
  - `makeMeasureNote(songId, m, text): Mark`
  - `makeRange(songId, a, b, { color, text, practice }): Mark` — 自動排序 `m0 ≤ m1`；`status: 'todo'`
  - `cycleHand(doc | null, songId, m, t): Mark` — 該 t：無→L→R→無
  - `pruneHands(handDocs, chart): Mark[]` — 只回傳有變動的文件；刪掉沒有音符的 t；`m ≥ measures.length` 的文件 map 清空
  - `clampRanges(ranges, measureCount): (Mark & { outOfRange: boolean })[]`
  - `filterPractice(ranges, status | 'all'): Mark[]` — 只含 `practice: true`，依 `m0` 排序
  - `makeLog(songId, rangeId, ok, memo = ''): Log` — `at` 用 `localStamp()`
  - `summarizeLogs(logs, rangeId): { count, okCount, last: Log | null }`
- Produces（`undo.js`）：`createUndo(limit = 50): { push({ undo, redo }), undo(): Promise, redo(): Promise, canUndo(): boolean, canRedo(): boolean }`

- [ ] **Step 1: 寫失敗的測試**
  - `cycleHand` 三次後 map 無該 t
  - 譜面第 0 小節只有 t=0 的音符；hands map `{0:'L',12:'R'}` → `pruneHands` 回傳 map `{0:'L'}`；`m: 5` 的文件在 3 小節譜面中變成 `{}`
  - 把格子從 4 改成 8 但 t=0、24 的音符位置不變時，`pruneHands` 回傳空陣列（手順保留）
  - `clampRanges([{m0:1,m1:9}], 5)[0].outOfRange === true`
  - `makeRange(s, 7, 3, …)` 得到 `m0 3, m1 7`
  - `filterPractice` 依狀態篩選並排序
  - `summarizeLogs` 計數正確、`last` 為 `at` 最大者
  - `createUndo`：push 兩筆，`undo()` 兩次依反序呼叫，`canUndo()` 變 false，`redo()` 可重做；超過 limit 丟棄最舊
- [ ] **Step 2: 執行確認失敗**
- [ ] **Step 3: 實作兩個檔案**
- [ ] **Step 4: 執行確認通過**
- [ ] **Step 5: Commit** — `feat: 筆記與練習邏輯、復原堆疊`

---

### Task 5: 儲存庫與匯出入

**Files:**
- Create: `src/store/repo.js`、`src/store/transfer.js`
- Test: `tests/repo.test.js`、`tests/transfer.test.js`

**Interfaces:**
- Produces（`repo.js`）：
  - 後端介面 `Backend`：`get(coll, id)`、`put(coll, id, obj)`、`del(coll, id)`、`where(coll, field, value)`、`all(coll)`，全部回傳 Promise；`watch(coll, field, value, cb): () => void` 為選用
  - `memoryBackend(seed = {}): Backend`
  - `claudeBackend(db, uid): Backend` — 集合路徑 `data/users/${uid}/lists/${coll}`；`get` 用 `snap.exists` 與 `snap.data()`（複製後回傳）；`watch` 用 `onSnapshot`，忽略 `metadata.fromCache && 空結果` 的快照
  - `createRepo(backend)`：`listSongs()`、`getChart(id)`、`saveChart(chart)`（同時寫 `charts/<id>` 與 `songs/<id>` 的 SongMeta，更新 `updatedAt`）、`deleteSong(id)`（一併刪 marks 與 logs）、`listMarks(songId)`、`putMark(mark)`、`delMark(id)`、`listLogs(songId)`、`addLog(log)`
  - 集合名稱：`songs`、`charts`、`marks`、`logs`
- Produces（`transfer.js`）：
  - `buildExport(chart, marks, logs): { format: 'taiko-reader', version: 1, chart, marks, logs }`
  - `parseImport(text): { ok: true, data } | { ok: false, error: string }`
  - `asCopy(data): data` — 新的歌曲 id 與 mark／log id；`songId`、`rangeId`、hands 的 id 都改指新 id；標題加「（副本）」

- [ ] **Step 1: 寫失敗的測試**
  - `saveChart` 後 `listSongs()` 有一筆且 `measureCount` 正確
  - `deleteSong` 後該歌的 marks 與 logs 都消失，其他歌的不受影響
  - 後端 `all` 拋錯時 `listSongs()` 也拋錯（不得回傳 `[]`）
  - `parseImport('{')` → `ok:false`；`format` 不符 → `ok:false`；`version: 2` → `ok:false` 且錯誤訊息提到「較新版本」；`chart` 未通過 `validateChart` → `ok:false`
  - `buildExport` → `JSON.stringify` → `parseImport` 往返相等
  - `asCopy`：所有 id 都不同於原本，log 的 `rangeId` 指向新 range id，hands 的 id 為 `${新songId}-h${m}`
- [ ] **Step 2: 執行確認失敗**
- [ ] **Step 3: 實作兩個檔案**
- [ ] **Step 4: 執行確認通過**
- [ ] **Step 5: Commit** — `feat: 儲存庫與匯出入`

---

### Task 6: 辨識（一）軌道列、小節框、拍數、GOGO

**Files:**
- Create: `tests/helpers/png.js`、`src/recognize/palette.js`、`src/recognize/layout.js`
- Test: `tests/layout.test.js`

**Interfaces:**
- Produces：
  - `tests/helpers/png.js`：`decodePNG(buffer): { width, height, data: Uint8ClampedArray }` — 支援 8-bit RGBA（color type 6）與 RGB（type 2）、非交錯、五種 filter，用 `node:zlib`。範例圖是 816×2672、8-bit、color type 6。
  - `palette.js`：顏色常數與 `classify(r, g, b): 'lane'|'laneDark'|'bar'|'don'|'ka'|'roll'|'balloon'|'gogo'|'bg'|'other'`。**數值要從範例圖實際取樣後寫入**，並在檔案註解記下取樣座標。
  - `layout.js`：
    - `class RecognizeError extends Error`
    - `findRows(img): { y0, y1, laneY0, laneY1 }[]`
    - `findMeasures(img, rows): { row, x0, x1, y0, y1 }[]` — 依閱讀順序；用橫跨整條軌道的白色直線判定小節線；行尾不滿 4 小節時正確結束
    - `estimateBeats(boxes): number[]` — 以小節寬度中位數為 4 拍換算，四捨五入到 0.5，最小 1
    - `detectGogo(img, box): boolean` — 軌道上方的底色是否為 GOGO 粉紅
  - `img` 一律為 `{ width, height, data }`（瀏覽器端由 canvas `getImageData` 取得）

- [ ] **Step 1: 取樣顏色** — 寫一次性腳本讀範例圖，印出軌道、深色軌道、小節線、咚、咔、連打、氣球、GOGO 底色、背景的 RGB，寫進 `palette.js`。
- [ ] **Step 2: 寫失敗的測試**（讀 `samples/Extreme_20End_EX_2.png`）

```js
test('小節總數 158', () => { assert.equal(boxes.length, 158); });
test('第 1 行只有 2 小節，第 2 行 4 小節', () => {
  assert.equal(boxes.filter(b => b.row === 0).length, 2); assert.equal(boxes.filter(b => b.row === 1).length, 4); });
test('全部 4 拍', () => { assert.ok(estimateBeats(boxes).every(b => b === 4)); });
test('GOGO', () => { for (const n of [39, 43, 47, 51, 87, 99]) assert.equal(detectGogo(img, boxes[n-1]), true, `m${n}`);
  for (const n of [1, 3, 55, 59]) assert.equal(detectGogo(img, boxes[n-1]), false, `m${n}`); });
test('全白圖片拋 RecognizeError', () => { const w = { width: 100, height: 100, data: new Uint8ClampedArray(40000).fill(255) };
  assert.throws(() => findRows(w), RecognizeError); });
```

- [ ] **Step 3: 執行確認失敗**
- [ ] **Step 4: 實作**
- [ ] **Step 5: 執行確認通過**
- [ ] **Step 6: Commit** — `feat: 辨識軌道與小節`

---

### Task 7: 辨識（二）音符、長條、對齊、可疑判定

**Files:**
- Create: `src/recognize/notes.js`、`src/recognize/quantize.js`、`src/recognize/index.js`、`tests/fixtures/dev-seed.json`
- Test: `tests/recognize.test.js`

**Interfaces:**
- Consumes: Task 6 全部、`TPB`、`GRIDS`
- Produces：
  - `findNotes(img, box): { x, type, r, overlap }[]` — `x` 為小節內 0–1 的相對位置；大音符依半徑判斷（大於小音符中位半徑 1.3 倍）；音符相連成一團時依白色外框弧線拆開，拆不開就標 `overlap: true`
  - `findSpans(img, boxes): { type, b0, x0, b1, x1 }[]` — 連打（黃）、大連打（較高的黃條）、氣球（橘）；可跨小節與跨行
  - `quantizeMeasure(xs: number[], beats): { grid, ticks: number[], maxErr }` — 依序嘗試 `GRIDS`，選第一個誤差 ≤ 0.25 格者；都不符則取誤差最小者，`maxErr` 單位為格
  - `recognize(img, onProgress?): Promise<{ measures, spans, flags, boxes }>` — 每處理一行就 `await` 一次讓出主執行緒並回報進度（0–1）；`maxErr > 0.25` 加 `offgrid` 旗標，有 `overlap` 加 `overlap` 旗標；`spans` 換成 Chart 格式（`m0,t0,m1,t1`），氣球 `count: null`
- 開發種子：用 `recognize()` 跑範例圖，補上事件 `[{m:0,t:0,bpm:300,hs:0.75}]` 與標題「Extreme End(裏譜面)」、`course:'おに'`、`level:10`，存成 `tests/fixtures/dev-seed.json`（Chart 格式，`source: null`）

- [ ] **Step 1: 寫失敗的測試**（範例圖）
  - 第 1 小節只有 1 個音符，類型 `'D'`，`t === 0`
  - 第 2 小節 3 個 `d` 與 3 個 `k`
  - 第 3 小節 7 個 `d`、0 個 `k`
  - 第 4 小節沒有音符
  - 第 18 小節恰有 1 個 `'K'`
  - 至少一個連打的 `m0` 為第 28 小節（索引 27）；一個氣球的 `m0` 為第 55 小節（索引 54），`count === null`
  - 第 87 或第 99 小節至少一個有 `overlap` 旗標，**或**其音符數與相鄰小節一致（防止重疊時靜默少算：斷言第 99 小節音符數 ≥ 16）
  - `quantizeMeasure([0, 0.25, 0.5, 0.75], 4)` → `grid 4`、`ticks [0,48,96,144]`、`maxErr 0`
  - `quantizeMeasure([0, 1/12, 2/12], 4)` → `grid 6`
- [ ] **Step 2: 執行確認失敗**
- [ ] **Step 3: 實作**
- [ ] **Step 4: 執行確認通過**；另外印出每小節的音符字串，人工對照原圖抽查第 23–30、87–94 小節，把明顯的系統性錯誤修掉
- [ ] **Step 5: 產生 `tests/fixtures/dev-seed.json`**
- [ ] **Step 6: Commit** — `feat: 辨識音符與長條`

---

### Task 8: 請 Claude 讀文字（OCR）

**Files:**
- Create: `src/recognize/ocr.js`
- Test: `tests/ocr.test.js`

**Interfaces:**
- Consumes: Chart、`boxes`
- Produces：
  - `chunkRows(boxes, maxRows = 8): { y0, y1, mFirst, mLast }[]` — 第一段的 `y0` 為 0（包含歌名區），`mFirst/mLast` 為 1 起算
  - `buildOcrPrompt(chunk, isFirst): string` — 要求只回 JSON：`{ title, course, level, labels: [{ measure, hs, bpm }], balloons: [{ measure, count }] }`；說明紅字是 HS、藍字是 BPM、橘色長條左端數字是氣球打數、本段小節號碼範圍；只有 `isFirst` 時要求歌名、難度、星數
  - `parseOcr(value, mFirst, mLast): { title?, course?, level?, labels, balloons }` — 接受 `".5"`、`"0.75"`、數字；去掉超出範圍或非數字的項目
  - `mergeOcr(draft, results): Chart` — 產生 `events`（m = measure − 1，t = 0；同一小節的 hs、bpm 合併；不同段落對同一小節給不同值時加 `label` 旗標）；把氣球 `count` 填到 `m0` 相符的氣球；第一小節沒有 BPM 時加 `nobpm` 旗標並放 `{m:0,t:0,hs:1}`
  - `readText(sample, canvas, boxes): Promise<results | null>` — 執行期黏合：每段裁切成 PNG Blob，呼叫 `sample.json(prompt, { images: [blob], modelTier: 'default' })`；`sample` 為 `null` 或任何拒絕（`not_granted`、`rate_limited` 等）都回傳 `null`，不重試迴圈

- [ ] **Step 1: 寫失敗的測試**
  - `chunkRows` 對 40 行輸入切成 5 段，段與段的小節號碼連續
  - `parseOcr({labels:[{measure:31,hs:'.5'},{measure:999,hs:1},{measure:32,hs:'abc'}]}, 31, 40).labels` → `[{measure:31,hs:0.5}]`
  - `mergeOcr` 範例：labels `{1:{hs:0.75,bpm:300}}`、`{7:{hs:1}}` → events `[{m:0,t:0,hs:0.75,bpm:300},{m:6,t:0,hs:1}]`
  - 兩段對第 31 小節給 `0.5` 與 `0.8` → `flags[30]` 含 `'label'`
  - 沒有任何 BPM → `flags[0]` 含 `'nobpm'`，且 `validateChart` 回報錯誤
  - 氣球 `{measure:55,count:30}` 填到 `m0 === 54` 的氣球
- [ ] **Step 2: 執行確認失敗**
- [ ] **Step 3: 實作**
- [ ] **Step 4: 執行確認通過**
- [ ] **Step 5: Commit** — `feat: Claude 讀取 HS／BPM 文字`

---

### Task 9: 長帶幾何與 Canvas 繪製

**Files:**
- Create: `src/ui/geometry.js`、`src/ui/strip.js`
- Test: `tests/geometry.test.js`

**Interfaces:**
- Consumes: `buildTimeline`、`xAt`、`tickAtX`、`absTick`、`measureAtTick`、`TPB`
- Produces（`geometry.js`）：
  - `STRIP = { height: 116, numberRow: [0, 24], lane: [28, 76], handRow: [80, 96], noteR: 9, bigR: 13, pad: 16 }`（縮放只影響橫向）
  - `visibleMeasures(tl, scrollX, width, mode, ppb): { m0, m1 }`
  - `hitTest(chart, tl, x, y, mode, ppb): { kind: 'note', m, t } | { kind: 'number', m } | { kind: 'lane', m, t } | null` — `x` 已含捲動位移；音符命中半徑取 `max(r, 22)`（觸控 44px）；`lane` 的 t 依該小節 grid 對齊
- Produces（`strip.js`）：`createStrip(container, { getChart, getTimeline, getMarks, getView }) → { render(), scrollToMeasure(m, align = 0.25), centerTick(): number, setScrollX(x), getScrollX(), on(event, cb) }`。
  - 結構：外層 `overflow-x:auto` 的捲動容器＋總寬的 spacer＋`position:sticky; left:0` 的 Canvas（寬度等於可視寬度、依 `devicePixelRatio`）。只畫可見小節。
  - 繪製內容依 spec 5.4：GOGO 底色、軌道、小節線、拍線、小節號碼、HS/BPM 標籤（變速事件處）、連打／大連打／氣球（含打數）、音符（大音符先畫在下）、手順 L/R、範圍標記色塊與說明、練習段外框與狀態標籤、「註」記號、可選的判定線。
  - 事件：`tap`（附 `hitTest` 結果）、`longpress`（500ms）、`dragnumbers`（在小節號碼列拖曳，回傳 `m0,m1`）、`scroll`。
  - `getView()` 回傳 `{ mode, ppb, handMode, judge: boolean }`。

- [ ] **Step 1: 寫失敗的測試**（`geometry.js`）
  - 2 小節、ppb 20、even：`visibleMeasures(tl, 0, 100, 'even', 20)` → `{m0:0,m1:1}`；`scrollX 90` → `{m0:1,m1:1}`（幾何函式的 x 為時間軸座標，不含 `STRIP.pad`）
  - 第 0 小節 t=48 有音符，`hitTest` 在其中心右方 15px 仍命中 `{kind:'note',m:0,t:48}`
  - y 在 `numberRow` → `{kind:'number', m}`
  - y 在軌道、沒有音符 → `{kind:'lane'}` 且 t 對齊格子
- [ ] **Step 2: 執行確認失敗**
- [ ] **Step 3: 實作 `geometry.js`**
- [ ] **Step 4: 執行確認通過**
- [ ] **Step 5: 實作 `strip.js`**；在 `src/main.js` 的開發模式（`window.claude` 不存在時）載入 `tests/fixtures/dev-seed.json` 並顯示長帶
- [ ] **Step 6: 瀏覽器驗證** — 在專案根目錄執行 `python -m http.server 8000`，開 `http://localhost:8000`：長帶顯示 158 小節，左右捲動順暢（快速甩動不留白）、GOGO 與連打位置和原圖一致、寬 700px 與 844×390（橫放手機）都不出現頁面橫向捲軸
- [ ] **Step 7: Commit** — `feat: 長帶繪製`

---

### Task 10: 閱讀器畫面（工具列、模式、縮放、可收合面板、統計）

**Files:**
- Create: `src/ui/reader.js`、`src/ui/panels.js`、`src/ui/dialog.js`
- Modify: `src/main.js`、`css/app.css`

**Interfaces:**
- Consumes: `createStrip`、`computeStats`、`buildTimeline`
- Produces：
  - `dialog.js`：`openDialog({ title, body: Node, actions: [{ label, value, primary? }] }): Promise<value | null>` — Esc／點背景回傳 `null`，焦點鎖在對話框內
  - `mountReader(root, { repo, songId, caps }): { destroy() }` — `caps` 為 `{ db, assets, sample, downloads, uid }`（可能為 null）
  - `panels.js`：`renderPanel(el, tab: 'practice'|'notes'|'stats', ctx)`；本任務先完成 `stats`
- 版面依草圖 A：工具列（返回、歌名、時間比例／等寬、▶、手順、匯出、編輯譜面）→ 長帶 → 面板（分頁：練習段／筆記／統計；收合時只剩分頁列）。收合狀態與上次分頁存在 `localStorage`（try/catch）。

- [ ] **Step 1: 實作 `dialog.js`、`reader.js`、統計分頁**
  - 切換模式後 `scrollToMeasure(切換前判定線所在小節)`
  - 縮放：工具列 ＋／－、Ctrl＋滾輪、雙指捏合；`ppb` 範圍 12–120，預設 40；縮放時保持判定線所在 tick 不動
  - 鍵盤 ← → 一次跳一小節
- [ ] **Step 2: 瀏覽器驗證**（開發種子）：模式切換後停在同一小節；縮放後位置不跳；面板收合後長帶下方沒有空洞；統計顯示總音符、咚／咔、最長連段（含小節）、BPM 範圍、演奏時間（分:秒）
- [ ] **Step 3: Commit** — `feat: 閱讀器畫面`

---

### Task 11: 自動捲動播放

**Files:**
- Create: `src/ui/playback.js`
- Modify: `src/ui/reader.js`
- Test: `tests/playback.test.js`

**Interfaces:**
- Consumes: `timeAt`、`tickAtTime`、`xAt`
- Produces：`createPlayback({ getTimeline, onTick, now = () => performance.now(), raf = requestAnimationFrame }) → { play(fromTick), pause(), isPlaying(), step() }` — `step()` 依經過時間算出 tick 並呼叫 `onTick(tick)`；到結尾自動停止

- [ ] **Step 1: 寫失敗的測試** — 假時鐘：BPM 120，從 tick 0 播放，時鐘前進 1000ms 後 `step()` → `onTick(96)`；前進到超過結尾 → `isPlaying() === false` 且最後一次 `onTick(totalTicks)`；`pause()` 後 `step()` 不再呼叫 `onTick`
- [ ] **Step 2: 執行確認失敗**
- [ ] **Step 3: 實作並接上閱讀器** — 播放時 `scrollX = xAt(tick) − 0.25 × 可視寬度`、顯示判定線；▶ 從目前判定線位置開始，若剛點過小節號碼則從該小節開始；使用者拖曳／滑動長帶時自動暫停；沒有任何聲音
- [ ] **Step 4: 執行確認通過**；瀏覽器驗證第 55–59 小節（HS 0.9→0.75）捲動速度隨 HS 變慢，等寬模式下速度只隨 BPM 變化
- [ ] **Step 5: Commit** — `feat: 自動捲動播放`

---

### Task 12: 三種筆記的操作介面與筆記分頁

**Files:**
- Create: `src/ui/annotate.js`
- Modify: `src/ui/reader.js`、`src/ui/panels.js`

**Interfaces:**
- Consumes: Task 4 全部、`repo.putMark/delMark/listMarks`、`openDialog`、strip 事件
- Produces：`createAnnotator({ repo, songId, strip, undo, onChange }) → { handleTap(hit), handleLongPress(hit), handleDragNumbers(m0, m1), editRange(id) }`

- [ ] **Step 1: 實作**
  - **小節筆記**：點小節號碼 → 對話框（多行文字；刪除按鈕）；有筆記的小節顯示「註」
  - **範圍標記**：電腦在號碼列拖曳；手機長按起始小節（顯示「請點結束小節」提示）後點結束小節 → 對話框：5 色、說明、「設為練習段」勾選
  - **手順**：手順模式開啟時點音符 → `cycleHand` → `putMark`；平常模式點音符不動作
  - 每個操作推入 `undo`（新增↔刪除、修改↔舊值）；工具列復原按鈕＋Ctrl＋Z／Ctrl＋Shift＋Z
  - **筆記分頁**：列出小節筆記與範圍標記（依小節排序），點擊 `scrollToMeasure`；`outOfRange` 的項目顯示「超出譜面」並可刪除
  - 寫入一律單一項目文件；有 `watch` 時訂閱 marks 一次，更新只修補變動項目
- [ ] **Step 2: 瀏覽器驗證**：三種筆記新增、修改、刪除、復原都正常；縮放與模式切換後位置不跑；同一頁面開兩個分頁（開發模式下為同一記憶體後端，故改以 Task 17 實機驗證同步）
- [ ] **Step 3: Commit** — `feat: 筆記操作`

---

### Task 13: 練習段分頁

**Files:**
- Modify: `src/ui/panels.js`、`src/ui/reader.js`

**Interfaces:**
- Consumes: `filterPractice`、`STATUSES`、`makeLog`、`summarizeLogs`、`repo.addLog/listLogs/putMark`

- [ ] **Step 1: 實作**
  - 篩選列：全部／待練／練習中／已熟練
  - 每段一列：小節範圍、說明、狀態切換、「可」「不可」兩個一鍵按鈕（記錄後短暫顯示「已記錄」）、次數與上次結果
  - 展開顯示歷史（新到舊）與選填備註欄（備註附在最新一筆）
  - 點列 → 長帶捲到該段
- [ ] **Step 2: 瀏覽器驗證**：記錄、篩選、狀態切換、跳轉正常；長帶上的練習段標籤即時反映狀態
- [ ] **Step 3: Commit** — `feat: 練習段`

---

### Task 14: 匯入流程（上傳、辨識、OCR、總覽檢查）

**Files:**
- Create: `src/ui/importer.js`
- Modify: `src/main.js`

**Interfaces:**
- Consumes: `recognize`、`RecognizeError`、`readText`、`mergeOcr`、`validateChart`、`createChart`、`repo.saveChart`、`caps.assets`、`caps.sample`
- Produces：`mountImporter(root, { repo, caps, editSongId? }): { destroy() }` — 有 `editSongId` 時跳過上傳，直接以既有譜面進入總覽檢查

- [ ] **Step 1: 實作**
  - 選檔／拖入單張圖片 → 畫到離屏 canvas → `recognize()`（進度條）→ `readText()`（顯示「請 Claude 讀取 HS／BPM…」，第一次會出現同意詢問；回傳 `null` 時顯示「無法自動讀取，請手動填寫 BPM／HS」）→ `mergeOcr()`
  - `RecognizeError` → 顯示「這張圖片看起來不是 wiki 譜面圖」，不存任何東西
  - 原圖用 `caps.assets.upload(file)`，存 `source.assetId`；`assets` 為 `null` 時照樣可用，只是之後無法對照原圖
  - **總覽檢查**：每行並排「原圖裁切」與「辨識結果」（重用 strip 的繪製，等寬模式、每行 4 小節）；有旗標的小節底色標黃；頂部顯示「可疑小節：N 個」與「下一個可疑」；歌名、難度、星數可編輯
  - 「完成」在 `validateChart` 有錯時停用並列出原因；完成後 `saveChart` 並導向閱讀器
- [ ] **Step 2: 瀏覽器驗證**（開發模式，`sample` 不存在）：上傳範例圖 → 進度條 → 提示手動填 BPM → 總覽可疑小節導覽正常 → 填入 BPM 後才能完成；上傳一張隨便的照片 → 錯誤訊息
- [ ] **Step 3: Commit** — `feat: 匯入與總覽檢查`

---

### Task 15: 單一小節修正

**Files:**
- Create: `src/ui/measureEditor.js`
- Modify: `src/ui/importer.js`

**Interfaces:**
- Consumes: `cycleNote`、`setNote`、`snapTick`、`GRIDS`、`TPB`、`pruneHands`、`repo`
- Produces：`openMeasureEditor(host, { chart, m, imageCanvas, onChange, onNavigate(m) })`

- [ ] **Step 1: 實作**
  - 上：放大的原圖裁切（`source.boxes[m]`）；下：同寬格子，依 `beats × grid` 畫格
  - 點格子 `cycleNote`；格子密度選單（16／24／32／48 分）；拍數欄位（0.5 為單位）
  - 連打／氣球：拖曳起訖點（可延伸到相鄰小節），氣球打數欄位，新增／刪除長條
  - HS、BPM 事件：新增、修改、刪除，可選擇在小節內哪一格；GOGO 開關
  - ← → 切換小節；修改後清除該小節旗標
  - 儲存時呼叫 `pruneHands` 並寫回變動的 hands 文件
- [ ] **Step 2: 瀏覽器驗證**：修正第 99 小節的重疊音符、移動第 55 小節氣球終點、在小節中間加一個 HS 事件後閱讀器間距正確
- [ ] **Step 3: Commit** — `feat: 單一小節修正`

---

### Task 16: 歌曲清單、路由、匯出入介面、能力降級

**Files:**
- Create: `src/ui/songList.js`
- Modify: `src/main.js`、`src/ui/reader.js`

**Interfaces:**
- Consumes: `createRepo`、`claudeBackend`、`memoryBackend`、`buildExport`、`parseImport`、`asCopy`
- 路由（只用簡單 hash）：`#`／空＝清單、`#import`＝匯入、`#song-<id>`＝閱讀器、`#edit-<id>`＝重新校正

- [ ] **Step 1: 實作**
  - `main.js`：先畫清單框架；背景取得 `db`、`user`（`uid = await user.id()`）、`assets`、`sample`、`downloads`；`db` 或 `user` 為 `null` 時顯示「請登入 claude.ai 才能存檔」並停用匯入與編輯；`window.claude` 不存在時用 `memoryBackend` 與開發種子
  - 讀取設 10 秒逾時，逾時顯示「讀取逾時，請重新整理」，不寫入任何東西
  - 清單：歌名、難度、星數、更新時間；空狀態顯示「還沒有譜面，按『匯入新譜面』開始」；刪除歌曲用自製對話框確認
  - 匯出：`downloads.save({ filename: '<歌名>.taiko.json', data })`；`downloads` 為 `null` 時隱藏按鈕
  - 匯入備份：檔案選擇器 → `parseImport` → 失敗顯示原因；歌曲 id 已存在 → 對話框「覆蓋／另存一份（`asCopy`）／取消」
- [ ] **Step 2: 瀏覽器驗證**：所有路由可前進後退；匯出檔再匯入可選另存一份；損壞檔顯示錯誤
- [ ] **Step 3: Commit** — `feat: 歌曲清單與匯出入`

---

### Task 17: 發布 artifact 與實機驗證

**Files:**
- 無新增（發布現有檔案）

- [ ] **Step 1: 執行全部測試** — `npm test`，預期全部 PASS
- [ ] **Step 2: 發布** — 用 `publish_files` 建立新 artifact，`as` 路徑與專案相對路徑相同：`index.html`、`css/app.css`、`src/**.js`（不含 `tests/`），標題「太鼓譜面閱讀器」，icon `music`。之後 `declare_capabilities` 宣告 `{db:{}, user:{}, assets:{}, sample:{images:true}, downloads:true}`
- [ ] **Step 3: 實機驗證**（在 claude.ai 上）
  - 匯入範例圖：Claude 讀出 BPM 300、第 1 小節 HS 0.75、第 7 小節 HS 1、第 31 小節 HS 0.5、第 56–59 小節 HS 0.9／0.85／0.8／0.75，第 55 小節氣球 30
  - 新增三種筆記與練習紀錄 → 用 `db_list` 確認資料只在 `data/users/<uid>/lists/*`
  - 請使用者在手機（橫放）打開同一個連結，確認資料同步、捲動與縮放順手、面板可收合
- [ ] **Step 4: Commit** — `chore: 發布設定`
