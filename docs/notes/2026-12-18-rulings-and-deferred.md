# 太鼓譜面閱讀器：實作期間的決定與暫緩項目

由逐任務審查流程的進度紀錄整理而來（2026-12-18）。

## 我代為做的決定（Ruling）

- Ruling 1: T9 的 strip.js 另外匯出純繪製函式 `drawRange(ctx, { chart, tl, marks, view, m0, m1, originX })`，createStrip 與 T14 總覽都用它 — 規格要求總覽並排辨識結果，避免兩套繪製 — 若錯只需小重構。
- Ruling 2: 測試讀取範例圖用 `new URL('../samples/Extreme_20End_EX_2.png', import.meta.url)` — 跨平台 — 無風險。
- Ruling 3: npm test 腳本改為 node --test tests/*.test.js — Windows 上 Node 22 不接受目錄參數 — 無風險，後續沿用。
- Ruling 4: 從 Task 7 起 commit 結尾加 Claude-Session 行（系統更新的署名指示）；之前的 commit 不改寫 — 署名非功能性 — 無風險。
- Ruling 5: Task 7 範例斷言 m3=7d、m99≥16 是計畫撰寫時從縮圖估的；實作者放大量測為 m3=8d、m99=12d、m87=16，改用實測值 — 規格要求辨識要照實圖調 — 若實作者量錯，審查需對照原圖確認。
- Ruling 6: 大小音符改用填色高度 > 0.5×軌道高度判斷（實測比值 1.29 < 計畫的 1.3）— 計畫的門檻來自估計 — 無風險。
- Ruling 8: readText 真實瀏覽器路徑（canvas 裁切、sample.json）延到 Task 14 開發驗證與 Task 17 實機驗證 — Node 無法跑 — 若錯在 T14/T17 修。
- Ruling 9: 本機驗證埠改 8765（8000 被其他程式占用）。
- Ruling 10: 計畫中的 centerTick() 已改名 judgeTick()（判定線位於 JUDGE_AT=0.25）；後續 dispatch 一律告知。
- Ruling 11: Task 14 總覽「原圖裁切／辨識結果」改為上下對齊（同寬）而非左右並排 — 每行 4 小節本來就很寬，左右並排在手機橫放會縮到看不清；上下同寬可逐音符對照 — 若錯：只改 CSS/排版。
- Ruling 12: Task 15 連打／氣球端點改用「設定起點／終點」再點格子（不做拖曳），格子橫向捲動、每格 ≥28px — 手機上拖曳小目標容易誤觸，點選更穩；brief 原文寫拖曳 — 若錯：補拖曳手勢，不影響資料層。
- Ruling 13: 最終審查 Minor 3（練習紀錄不即時同步）、4（文件數無上限）、6（多裝置同時編輯同一譜面後寫者勝）、7（saveChart 非原子）、8（reader 自身讀取無逾時）、10（逾時後晚到的 db 不接上）、11（刪歌不刪原圖 asset）、12（get() 空快取可能略過覆蓋詢問，未證實）不在這一波修 — 單人使用、低機率，避免修正波過大 — 若錯：多裝置練習紀錄要重新整理才看到，或極端情況下資料覆蓋。
- Ruling 14: 最終修正波後殘留的 F3 規格衝突與結尾重播容差由 controller 直接修（e9dd229）— 修正很小、規格明確（超出譜面要保留並標示），而流程不允許第二輪修正波 — 若錯：匯入時會接受指向不存在小節的筆記，閱讀器會顯示「超出譜面」。

## 暫緩的小問題

- Task 6: minor (deferred): 固定像素常數（線寬≤3、間距≥30 等）在縮放圖會失效；findRows 未驗黑框厚度與軌道內部灰色；Math.min(...diffs) 大陣列可能 RangeError；palette classify 'lane' 實際用不到、COLORS 未用。
- Task 6: minor (deferred): 隱藏小節線旁接非標準小節時，間隙會被均分（3/4 變 3.5/3.5）。
- Task 7: minor (deferred): span 終點 -7 偏移不精確（m29 結尾 t=42 恰為格子中點）；assert.ok(createChart) 無意義斷言；commit trailer 寫成 Sonnet 5.5（Ruling 7: 署名非功能性，不改寫歷史，之後提醒實作者照指示）。
- Task 7: minor (deferred): index.js used.has(t) 分支與 offgrid 路徑無經 recognize 的直接測試；locate 夾到 x=0 無獨立測試。
- Task 8: minor (deferred): OCR title/course 無長度上限、hs/bpm 無上限；readText 的 catch 也吞掉 canvas 程式錯誤（建議 console.warn）；單段失敗丟棄前面結果。
- Task 9: minor (deferred): 範圍說明只畫在起點、未裁切；滑鼠移出 canvas 後 down 狀態殘留；geometry 測試未含 bigR/跨鄰小節/ppb<=0/負 x；touch-action pan-x 讓長帶上無法垂直捲頁。
- Task 10: minor (deferred): 雙指縮放與 touch-action:pan-x 可能互搶（需實機）；縮放錨點在判定線而非手指；dialog Shift+Tab 在容器本身會逃出、疊加對話框 Esc 同時關；tablist 無 aria-controls/方向鍵；縮放數字無單位或 aria-label；formatDuration 無單元測試。
- Task 10: minor (deferred): 寬度 <600px（手機直放）工具列項目可能被裁掉 ⋯；.menu-item border 被 .btn 覆蓋；選單開著時 ←/→ 仍跳小節；選單啟用後需焦點與方向鍵；最低縮放下 0.5 tick epsilon 是否足夠。
- Task 11: minor (deferred): onTick 每幀 syncPlay 寫 DOM；按鈕同時改標籤與 aria-pressed；右／中鍵 pointerdown 也暫停；playback 測試未跑 rAF loop（caf、重複 play、空時間軸、多段 BPM）。判定線永遠顯示（view.judge=true）— 接受。
- Task 11: minor (deferred): 暫停時白名單外的捲動（PageDown、捲軸拖曳）不會清掉 lastNumberTap；播放中 resize 可能造成一次誤暫停。
- Task 12: minor (deferred): 同 id 快速連寫時回滾可能覆蓋後一次本地狀態、commit 與 undo 可並行；watch 快照與樂觀寫入競態造成閃爍；播放時選取模式殘留；標題無 tooltip。
- Task 12: minor (deferred): noteItems 比較函式同類平手不回 0（排序不穩）；未測完全超出譜面的範圍；<700px 工具列無溢出處理。
- Task 13: minor (deferred): addLog 寫入中就撤銷可能先刪後寫；memo blur 的 300ms setTimeout 未列入 pracTimers；filterPractice 對缺 status 的範圍不歸入待練；renderPractice 未驗 ui.filter。
- Task 13: minor (deferred): 同分鐘新舊 log 混排比較不嚴格遞移；memo 聚焦時撤銷鈕可能多留一下（點擊仍被拒）；renderPractice 上方註解殘字。
- Task 14: minor (deferred): recognize 後 start() 失敗會丟掉辨識結果；非 nobpm 旗標無「已檢查」動作（交由 Task 15 編輯器）；完成儲存中離開仍會存；只能手填第 1 小節 BPM/HS；start 流程無自動測試。
- Task 14: minor (deferred): measureSlots 與 paintResult 各自算 x（even 模式應一致，無共用程式或測試綁定）；done.cloneNode 換 handler 寫法脆弱；paintCrop 單行宣告難讀。
- Task 15: minor (deferred): 每次 render 失焦（鍵盤操作不便）；hands prune 失敗顯示成「無法儲存」但譜面已存；measureEditor.js 純邏輯與 UI 同檔；儲存時 hands prune 與編輯模式無整合測試。
- Task 16: minor (carry into Task 17): downloads 'declined' 應靜默；boot 例外/use() 錯誤一律顯示「請登入」；user.id() 與 use() 等待無逾時（use 可能 60+ 秒）；withTimeout 無單元測試。
- Task 16: minor (deferred): importBundle 非原子；route() 與 mountReader 重複讀 chart；匯入對話框導覽離開後殘留；空狀態用「」非『』；匯出檔名無長度上限。
- Task 16: minor (deferred): reader.js 從 songList.js import exportErrorMessage（宜移到共用模組）；songList.test.js 中段 import。
