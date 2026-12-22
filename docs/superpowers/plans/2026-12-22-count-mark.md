# 標記數字 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在閱讀器長條的 L/R 列下方畫「括號＋數字」，標出一段密集音符共幾顆，數字由使用者填。

**Architecture:** 新增標記種類 `count`，位置格式與範圍標記相同（m0/t0/m1/t1），沿用 `rangeSpan`／`rangeFromTicks`／`rangeLabel`。長條在手順列下方多一列畫括號；新的「數字」工具沿用練習段的拖曳流程，放開後開對話框輸入數字。

**Tech Stack:** 原生 ES modules、Canvas 2D、`node --test`。

**Spec:** `docs/superpowers/specs/2026-12-22-count-mark-design.md`

## Global Constraints
- 介面文字一律繁體中文；工具按鈕文字「數字」。
- 只有這首歌有 `count` 標記時長條才加高；數字列高 `COUNT_ROW = 16`，位於手順列（`STRIP.handRow = [96, 112]`）正下方。
- 括號：黑色 1.5px 細線，兩端往上翹 5px；數字為黑底白字圓角徽章，畫在括號中間。
- 數字必須是 1–999 的整數；對話框預設帶入 span 內（含兩端）的音符數。
- 每次新增／修改／刪除＝一筆復原紀錄（走 annotate.js 既有的 `commit`）。
- 依使用者偏好：各 task 完成後**不要 commit**，等使用者要求。

## Review Focus
- 播放中拖曳或點括號：不應建立／修改任何東西（與其他工具一致）。→ Task 4 在 reader 事件裡檢查 `playback.isPlaying()`。
- 同時有範圍標記與數字標記：範圍說明文字（畫在 `height - 12`）不能蓋到括號。→ Task 2 的 `stripHeight` 測試。
- 數字標記超出譜面（小節被刪掉）：不畫、不當掉。→ Task 3 測試「m0 超出小節數時不畫」。
- 從備份檔匯入含 `count` 的資料：要能匯入，不合法的 n 要擋掉。→ Task 1 transfer 測試。
- 手機觸控在數字工具下拖曳：不能變成捲動長條。→ Task 4 的 CSS `touch-action: none`。

---

### Task 1: 資料模型與備份匯入

**Files:**
- Modify: `src/model/annotations.js`（在分隔線那段之後）
- Modify: `src/store/transfer.js:6`（KINDS）與 `markProblem`
- Test: `tests/annotations.test.js`、`tests/transfer.test.js`

**Interfaces:**
- Produces:
  - `makeCount(songId, { m0, t0, m1, t1 }, n) → { id, songId, kind: 'count', m0, t0, m1, t1, n, updatedAt }`
  - `countNotesIn(chart, tl, span) → number`：`span = { s, e }`（絕對 tick，即 `rangeSpan` 的回傳），計算 `s <= tick <= e` 的音符數（含兩端）。
  - `COUNT_MAX = 999`

- [ ] **Step 1: 寫失敗測試**（`tests/annotations.test.js`）
  - `makeCount 帶入位置與數字`：`makeCount('s1', {m0:1,t0:24,m1:1,t1:72}, 7)` → `kind === 'count'`、`n === 7`、`m0/t0/m1/t1` 原樣、有 `id` 與 `updatedAt`。
  - `countNotesIn 含兩端`：用 `tests/fixtures/dev-seed.json`，取某小節第一顆與最後一顆音符的絕對 tick 當 s／e，結果等於該小節音符數；把 e 減 1 則少一顆。

- [ ] **Step 2: 執行確認失敗**：`node --test tests/annotations.test.js` → FAIL（makeCount 未定義）

- [ ] **Step 3: 在 `src/model/annotations.js` 實作 `makeCount`、`countNotesIn`、`COUNT_MAX`**；音符絕對 tick ＝ `tl.measureTick0[m] + note.t`。

- [ ] **Step 4: 寫 transfer 失敗測試**（`tests/transfer.test.js`，照 `tryDiv` 的寫法寫 `tryCount`）
  - `{m0:0,t0:0,m1:0,t1:48,n:7}` → ok
  - `n: 0`、`n: 1.5`、`n: 1000`、缺 n → 不 ok
  - `m0 > m1` → 不 ok

- [ ] **Step 5: 在 `transfer.js` 的 KINDS 加 `'count'`，`markProblem` 加一支**：位置規則照範圍（t0/t1 必填）；`n` 必須是 1–`COUNT_MAX` 的整數；錯誤訊息「備份檔的數字標記不正確」。

- [ ] **Step 6: 執行** `npm test` → 全部 PASS

---

### Task 2: 長條高度

**Files:**
- Modify: `src/ui/geometry.js:4-12`
- Test: `tests/geometry.test.js:39-46`

**Interfaces:**
- Produces: `STRIP.countRow = [112, 128]`、`COUNT_ROW = 16`、`stripHeight(showHands, hasRanges, hasCounts = false)`

- [ ] **Step 1: 寫失敗測試**（原有 4 個斷言不變，補上）：
  - `stripHeight(true, false, true) === STRIP.height + COUNT_ROW`
  - `stripHeight(true, true, true) === STRIP.height + COUNT_ROW + RANGE_ROW`
  - `stripHeight(false, true, true) === STRIP.height + COUNT_ROW + RANGE_ROW`
  - 範圍說明不蓋括號：`stripHeight(true, true, true) - 12 - 8 >= STRIP.countRow[1]`

- [ ] **Step 2: 執行確認失敗**：`node --test tests/geometry.test.js`

- [ ] **Step 3: 實作**：有任一列＝`STRIP.height`，否則 `STRIP_COMPACT`；`hasCounts` 時加 `COUNT_ROW`；`hasRanges && (showHands || hasCounts)` 時加 `RANGE_ROW`。

- [ ] **Step 4: 執行** `npm test` → PASS

---

### Task 3: 長條繪製與點擊判定

**Files:**
- Modify: `src/ui/strip.js`（`drawRange` 手順之後畫括號；`curHeight` 傳 hasCounts；`createStrip` 的指標事件）
- Test: `tests/strip.test.js`

**Interfaces:**
- Consumes: Task 1 的 `count` 標記格式、Task 2 的 `STRIP.countRow`、`stripHeight` 第三參數
- Produces:
  - 純函式 `countAt(tl, marks, view, originX, px, py) → mark | null`（export）：`py` 在 `STRIP.countRow` 內，且 `px` 在括號 `[xs - 8, xe + 8]` 內的 count 標記；多個時取中心最近的。
  - strip 事件：`dragcount`（資料同 `dragpractice`：`{m0,t0,m1,t1}`）、`counttap`（資料：`{ id }`）、`countcancel`（pointercancel 時）。

- [ ] **Step 1: 寫失敗測試**（沿用檔內的 `fakeCtx`／`run`）
  - `畫出數字徽章`：marks 放一個 m0=0 的 count（n: 7）→ `ctx.texts` 含 `'7'`。
  - `超出譜面不畫`：m0 = 小節數 + 5 → 不含 `'7'`、不丟錯。
  - `countAt`：括號中點、countRow 中線 → 回傳該標記；y 在 lane 中間 → null；x 在括號外 20px → null。

- [ ] **Step 2: 執行確認失敗**：`node --test tests/strip.test.js`

- [ ] **Step 3: 在 `drawRange` 畫括號＋徽章**（手順之後），y 取 `STRIP.countRow` 中線；徽章寬＝文字寬 + 10、高 16、圓角 8。

- [ ] **Step 4: 實作 `countAt`，並接上 `createStrip` 指標事件**
  - `curHeight()` 第三參數＝marks 中有 `kind === 'count'`。
  - `tool() === 'count'` 時，pointerdown：`countAt` 有命中 → `down.countHit = id`；否則 `down.drag = tickAtPx(px); down.count = true`（滑鼠與觸控都可以）。
  - pointermove：`down.count` 時發 `dragcount`。
  - pointerup：`countHit` 且沒移動 → 發 `counttap`；`down.count` 沒移動 → 不發任何事件。
  - pointercancel：`down.count` → 發 `countcancel`。

- [ ] **Step 5: 執行** `npm test` → PASS

---

### Task 4: 對話框、工具按鈕與事件接線

**Files:**
- Modify: `src/ui/annotate.js`、`src/ui/reader.js:76-83, 318-330, 390-400`、`css/app.css:31-32`

**Interfaces:**
- Consumes: Task 1 的 `makeCount`、`countNotesIn`、`COUNT_MAX`；Task 3 的 `dragcount`／`counttap`／`countcancel`
- Produces: annotator 的 `handleDragCount(range)`、`editCount(id)`、`cancelCountDrag()`

- [ ] **Step 1: 在 annotate.js 加 `countDialog(existing, init)`**
  - 內容：`spanNudger`（原樣沿用）＋數字輸入（`type="number"`、`inputmode="numeric"`、`min=1`、`max=999`、`aria-label="音符數"`）。
  - 新增時預設 `countNotesIn(getChart(), tl, rangeSpan(tl, span))`；若為 0 則留空。
  - 按鈕：取消／（既有時）刪除／儲存。標題「新增數字標記」／「編輯數字標記」。
  - `openDialog` 沒有儲存前驗證：按儲存後若數字不合法（非 1–999 整數），不寫入，並用 `showText('請輸入 1–999 的整數')` 提示。
  - 開啟期間用 `preview(span)` 顯示範圍，關閉後清掉（照 `editRangeDialog`）。
- [ ] **Step 2: `handleDragCount`** 照 `handleDragPractice`：呼叫 `handleDragNumbers` 後設 `dragRange.count = true`；`onDragUp` 依 `count` 改開 `countDialog`。`editCount(id)` 找到 count 標記後開對話框。
- [ ] **Step 3: reader.js**：新增 `bCount = button('數字', '', { disabled: '', 'aria-pressed': 'false', title: '在軌道上拖過一段音符，標記共幾顆；點括號可修改' })`，排在 `bPrac` 後面；加入 `setTool` 的清單與 `tool-count` class；啟用時機與 `bPrac` 相同；接上 `dragcount`／`counttap`／`countcancel`，播放中忽略（照 `dragpractice`）。
- [ ] **Step 4: CSS**：`.strip-host.tool-count .strip-canvas { cursor: crosshair; touch-action: none; }`
- [ ] **Step 5: 執行** `npm test` → PASS
- [ ] **Step 6: 瀏覽器手動驗證**（`http://localhost:8080/?dev`）
  - 切到「數字」→ 拖過一段 → 對話框預設帶入音符數 → 儲存 → L/R 下方出現括號與數字，長條變高。
  - 點括號 → 改數字 → 儲存；再點 → 刪除 → 長條恢復原高度。
  - 復原／重做各按一次，畫面正確。
  - 同時有練習段時，範圍說明文字不蓋到括號。
