# 整首歌總覽列 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在閱讀頁工具列與主長條之間加一條顯示整首歌的總覽列，點／拖即可快速移動主長條。

**Architecture:** 新模組 `src/ui/overview.js`，內含可單元測試的純函式（座標換算、紅框限制、靜態層繪製）與 DOM 外殼 `createOverview`。主長條 `strip.js` 開放 `getWindow()`／`setWindowLeft()` 並在每次 paint 後發出 `paint` 事件，總覽據此重畫紅框。

**Tech Stack:** 原生 ES modules、Canvas 2D、`node --test`。

**Spec:** `docs/superpowers/specs/2026-12-20-song-overview-design.md`

## Global Constraints

- 位置：工具列與主長條之間，滿版寬，高 46px（邏輯 px）。
- 號碼：總覽寬 > 600px 每 10 小節一個，否則每 20；最後一小節也標。
- 橫軸只涵蓋譜面本身（時間軸 0 … `xAt(tl, tl.totalTicks, mode, ppb)`），前後不留白；左右各 8px 內距。
- 紅框寬度固定＝主長條可視寬換算到總覽；左緣限制在 `[0, ow − boxW]`，到底就停。
- 按在框內抓著拖；按在框外框中心跳到指標再拖。滑鼠與觸控都可用（pointer events，`touch-action: none`）。
- 間距照 `view.mode`、`view.ppb`（已含該曲 HS）與主長條一致；主長條縮放只影響可視寬。
- 總覽不做編輯操作；不畫分隔線、手順、HS/BPM 標籤。
- 使用者規則：改完先不 commit，等使用者要求（各 Task 不含 commit 步驟）。

## Review Focus

- 譜面比畫面還短（boxW ≥ ow）：紅框＝整條、拖曳不動、不出現 NaN。→ Task 1 測試 `短譜面紅框佔滿且不能拖`。
- 空譜面（無小節或 `tl.segs` 為空）：總覽只畫底色、不丟例外。→ Task 1 測試 `空譜面不丟例外`。
- 主長條捲到判定線留白區（左緣時間 px < 0 或右側超過結尾）：紅框貼邊不變小。→ Task 1 測試 `紅框位置夾在兩端`。
- 縮放 50% 時可視寬變大：紅框跟著變寬、仍對得上主長條。→ Task 2 測試 `getWindow 的 width 除以縮放`（以 view.scale 計）。
- 播放中按總覽：停止播放後再移動（與按主長條一致）。→ Task 3 瀏覽器驗證步驟。

---

### Task 1: 總覽純函式（座標、紅框、靜態層繪製）

**Files:**
- Create: `src/ui/overview.js`
- Test: `tests/overview.test.js`

**Interfaces:**
- Produces:
  - `export const OVERVIEW_H = 46`、`export const OV_PAD = 8`
  - `overviewGeom({ W, total, viewW }) → { ow, boxW, toX(timePx) → 總覽 px, boxLeft(winLeft) → 紅框左緣（相對內距，已夾住）, winLeftAt(boxLeft) → 時間軸 px（輸入先夾住） }`；`total ≤ 0` 時 `boxW = ow`、`winLeftAt` 回傳 0。
  - `drawOverviewBase(ctx, { chart, tl, marks, view, W, colors })`：畫底色、GOGO（y 11–39）、軌道（y 17–33）、連打／氣球色條、音符點（小 1.7、大 2.6，中線 y 25）、範圍細條（y 39–43，`k.color`）、號碼（y 7）與每個標號處的白細線。
  - `drawOverviewBox(ctx, { geom, winLeft, colors })`：半透明 `acc` 填色＋2px `acc` 外框，y 11、高 28。

- [ ] **Step 1: 寫失敗的測試** `tests/overview.test.js`（沿用 `tests/strip.test.js` 的 `fakeCtx` 寫法與 `dev-seed.json`）
  - `座標換算`：`overviewGeom({ W: 1016, total: 10000, viewW: 1000 })` → `ow === 1000`、`toX(0) === 8`、`toX(10000) === 1008`、`boxW === 100`。
  - `紅框位置夾在兩端`：同上 geom，`boxLeft(-500) === 0`、`boxLeft(20000) === 900`、`boxLeft(5000) === 500`。
  - `winLeftAt 反推並夾住`：`winLeftAt(500) === 5000`、`winLeftAt(-10) === 0`、`winLeftAt(2000) === 9000`。
  - `短譜面紅框佔滿且不能拖`：`overviewGeom({ W: 416, total: 300, viewW: 1000 })` → `boxW === 400`、`boxLeft(123) === 0`、`winLeftAt(50) === 0`。
  - `空譜面不丟例外`：`drawOverviewBase(fakeCtx(), { chart: { measures: [] }, tl: buildTimeline({ measures: [] }), marks: [], view: { mode: 'game', ppb: 90 }, W: 400, colors })` 不丟例外。
  - `號碼間隔`：用 seed 畫，W 1100 → `ctx.texts` 含 `'1'`、`'11'`（若 seed 小節數夠）且最後一小節號碼；W 390 → 不含 `'11'`。
  - `GOGO 與音符會畫`：seed 畫完 `ctx.calls` 含 `'arc'` 與 `'fillRect'`。
- [ ] **Step 2: 執行確認失敗** — `node --test tests/overview.test.js`，預期 FAIL（模組不存在）。
- [ ] **Step 3: 實作** `src/ui/overview.js` 上述匯出。顏色來源沿用 `readColors`（從 `strip.js` 匯入），繪製時把時間軸 px 由 `xAt(tl, absTick, view.mode, view.ppb)` 算出再經 `toX`。
- [ ] **Step 4: 執行確認通過** — `node --test tests/overview.test.js` 全 PASS；`npm test` 全 PASS。

### Task 2: 主長條開放可視範圍 API 與 paint 事件

**Files:**
- Modify: `src/ui/strip.js`（`paint()` 結尾、`api` 物件）
- Test: `tests/strip.test.js`（若 `createStrip` 無法在 node 測，改為瀏覽器驗證，見 Task 3）

**Interfaces:**
- Produces（`createStrip` 回傳的 api 上）：
  - `getWindow() → { left, width, total }`：`left = sl() − lead()`（畫面左緣的時間軸 px）、`width = viewW()`、`total = xAt(tl, tl.totalTicks, mode, ppb)`；無 tl 時 `{ left: 0, width: viewW(), total: 0 }`。
  - `setWindowLeft(px)`：`api.setScrollX((px + lead()) * zoom())`。
  - 每次 `paint()` 結束 `emit('paint')`（含 chart 為空而提前 return 的情況）。
- [ ] **Step 1: 實作** 以上三項；提前 return 的路徑改成先畫完再在函式尾端統一 emit。
- [ ] **Step 2: 驗證** `npm test` 全 PASS（既有行為不變）。

### Task 3: createOverview 外殼並接進閱讀頁

**Files:**
- Modify: `src/ui/overview.js`（新增 `createOverview`）
- Modify: `src/ui/reader.js:124-138`（建立 `overviewHost`，`wrap.append(bar, overviewHost, stripHost, …)`）、`reader.js:364-392`（strip 建好後建立 overview；`destroy` 一併銷毀）
- Modify: `css/app.css`（`.overview-host { flex: none; }`、`.overview-canvas { display:block; width:100%; touch-action:none; cursor:pointer; }`）

**Interfaces:**
- Consumes: Task 1 全部、Task 2 的 `getWindow`／`setWindowLeft`／`on('paint')`。
- Produces: `createOverview(host, { strip, getChart, getTimeline, getMarks, getView, onPress }) → { destroy() }`
  - 寬度取 `host.clientWidth`；DPR 縮放 canvas。
  - 靜態層快取到離屏 canvas，鍵為 `chart`、`tl`、`marks` 物件身分＋`view.mode`、`view.ppb`、W、DPR；任一改變才重畫。
  - `strip.on('paint')` → 貼靜態層＋畫紅框（requestAnimationFrame 合併）。
  - pointerdown：呼叫 `onPress()`；計算 grab（框內＝指標−框左緣，框外＝boxW/2）；`setPointerCapture`；pointermove 期間 `strip.setWindowLeft(geom.winLeftAt(x − OV_PAD − grab))`。
  - `aria-label="整首總覽，點一下或拖曳移動譜面"`。
- [ ] **Step 1: 實作** `createOverview` 與 reader／CSS 修改；`onPress` 傳 reader 的 `stopPlay`。
- [ ] **Step 2: 瀏覽器驗證**（`python -m http.server 8765`，Playwright 開 `index.html?dev`）：
  - 開一首歌，總覽可見且高 46px，畫有音符點。
  - 在總覽 45% 處點一下 → `strip.getScrollX()` 改變，判讀頁小節號碼跳到相應位置（截圖）。
  - 按住紅框拖過右端 → 紅框貼右端、寬度不變（截圖）；主長條右緣為譜面結尾。
  - 縮放到 50% → 紅框變寬。
  - 播放中按總覽 → 播放停止。
  - 視窗 390px 寬（手機）→ 號碼每 20 小節。
- [ ] **Step 3: 驗證** `npm test` 全 PASS；更新 Claude artifact（`src/ui/overview.js`、`src/ui/strip.js`、`src/ui/reader.js`、`css/app.css`）。
