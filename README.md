# 拾光聖典｜每日恩典卡（第一期）

第一期範圍：**經典金繪 classic · 366 張 · 繁體中文和合本 CUV**。每天讀完 10 章，從 21 張卡背中選一張，揭曉今日的恩典卡。

> 狀態（2026-12-14）：卡牌串接規格、驗證器、渲染引擎、每日抽卡邏輯、網站外殼已完成並通過測試；**內容仍是 4 張草稿、美術是暫代圖，尚無教會核定卡片**，因此「正式版」建置目前顯示「尚無核定卡片」——這是設計行為，不是故障。

## 啟動

需要 Node.js 22+。

```bash
npm install
npm run dev          # 預覽版：含草稿與暫代圖，http://127.0.0.1:5173/
```

| 指令 | 用途 |
|---|---|
| `npm run dev` | 預覽版開發伺服器（含未核定草稿＋暫代圖，頁面有紅色預覽橫幅）|
| `npm test` | 單元測試（驗證器、抽卡邏輯、美術檢查、渲染、資料建置）|
| `npm run e2e` | 瀏覽器端到端測試（需先 `npm run dev`；需 Playwright＋Chromium）|
| `E2E_URL=http://127.0.0.1:4173/ E2E_MODE=production npm run e2e` | 對正式版建置的檢查（先 `npm run build && npx vite preview --port 4173`）|
| `npm run typecheck` | TypeScript 檢查 |
| `npm run validate:cards -- content/cards-v01.json` | 驗證內容檔（加 `--complete` 要求剛好 366 張）|
| `npm run check:art -- <02_ART 路徑> --cards <cards.json> [--strict]` | 驗證美術交付與 manifest |
| `npm run sync:art -- <02_ART 路徑>` | 檢查通過後把美術接入 `public/art`（`--placeholder` 使用內建暫代圖）|
| `npm run build` | **正式版**：只輸出 `approved` 卡片與其美術 → `dist/` |
| `npm run build:preview` | 預覽版建置（內部測試用，勿公開）|

## 資料流

```
Gemini 起草 → 教會審稿 → content/approved-vNN.json（status: approved）──┐
Codex 美術 → 02_ART/（manifest-vNN.json）→ check:art → sync:art ──────────┤
                                                                          ▼
                                   npm run build（只收 approved）→ dist/（靜態網站）
```

- `scripts/build-data.ts`：正式版只取最新 `approved-vNN.json`（沒有就取 `cards-vNN.json`），**且只輸出 `status: approved` 的卡**；預覽版輸出全部。**程式從不修改審稿狀態**。
- `scripts/prune-dist.ts`：正式版打包後，把未發布卡的美術從 `dist/art` 移除（草稿圖不外流）。
- 內容檔驗證：卡號 001–366 唯一、稀有度/狀態、CUV 欄位、經文出處可解析（66 卷章數）、簡體字偵測、核定時出處網址必填、Legendary 必須有動畫說明。

## 目錄

```
content/            內容檔（cards-v01.json 為原稿，勿手改；approved-v01.json 由審稿結果產生）
art-placeholder/    開發用暫代圖與 manifest（取自舊 Demo，非正式美術）
docs/               規格：render-contract-v01.1.md（美術串接）、server-design-v01.md（正式版後端設計）、交接文件
schemas/            manifest JSON Schema 與範例
src/core/           驗證、卡庫、每日抽卡、時間、儲存、舊 Demo 遷移（純邏輯，有測試）
src/render/         renderCard() 卡面渲染、動畫（layers/video/custom）、資產載入
src/app/            網站外殼（卡背轉盤、抽卡流程、收藏、預覽）
scripts/            建置與檢查工具
tests/  e2e/        單元測試與瀏覽器測試
```

## 已知限制（第一版）

1. **身分是模擬的**：`userId` 是瀏覽器隨機字串，收藏存在 localStorage；換裝置／清除資料就沒了。正式版設計見 `docs/server-design-v01.md`，**尚未實作、尚未部署**。
2. 「已讀完 10 章」目前是按鈕自我確認；正式版需伺服器端確認來源（待教會決定）。
3. 內容只有 4 張**草稿**樣卡（未核定、不得公開）；美術是暫代圖。`storm-288` 動畫綁定暫代圖座標，正式圖到位後需重新對位。
4. 換日以瀏覽器時鐘判斷台北午夜；正式版改用伺服器時鐘。預覽版可用 `?now=2026-03-01T23:59:00%2B08:00` 或 `window.__shiguang.setNow()` 模擬時間（正式版沒有這些鉤子）。
5. 只有 classic 一種畫風；其他畫風不在第一期，介面不提供切換。
6. 沒有後端、沒有部署；專案目前在本機 Git（尚未推到遠端倉庫）。

## 安全與資料原則

- 不得在 Git 或交接目錄放密鑰、帳密、會友名單。
- 卡片文字一律以 `textContent` 寫入，不拼 HTML。
- 收藏只存 `cardId`（三位數字串），不存陣列位置。
