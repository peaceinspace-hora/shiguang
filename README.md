# 拾光聖典｜每日恩典卡（第一期）

第一期範圍：**經典金繪 classic · 366 張 · 繁體中文和合本 CUV**。每天讀完 10 章，從 21 張卡背中選一張，揭曉今日的恩典卡。

> 狀態（2026-12-15 晚）：**第一批 8 張（001–004、023、042、117、288）已接入並上線（產生 dist/，尚未部署）**，進度 8 / 366；`npm run release:status` 可隨時查看。以下是更早的說明：
>
> 卡牌串接規格、驗證器、渲染引擎、每日抽卡邏輯、網站外殼、**上線閘門與一鍵上線**已完成並通過測試。**流程 v02：不再等教會核定——內容通過驗證且美術 `ready` 的卡就上線**（見 `docs/process-v02.md`）。目前內容只有 4 張樣卡、美術是暫代圖，所以正式版顯示「尚無可抽的卡片」，這是設計行為，不是故障。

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
| `npm run release -- <02_ART 路徑>` | **一鍵上線**：檢查美術 → 接入 → 正式版資料 → 建置 → 進度（只產生 `dist/`，不部署）|
| `npm run release -- <02_ART> --ready-only` | 同上，但只放行 Codex 標 `ready` 的美術（**預設 `ready` 與 `draft` 都放行**，`placeholder` 不放行）|
| `npm run deploy:pages` | 把 `dist/` 發佈到 GitHub Pages（`gh-pages` 分支）；需先設定 git remote `origin`；`-- --dry` 只組內容不推送 |
| `npm run release:status` | 上線進度 N/366、還差哪些、在等誰（`-- --complete`：366 全上線才成功）|
| `npm run build` | 正式版建置：只輸出**通過上線閘門**的卡與其美術 → `dist/` |
| `npm run build:preview` | 預覽版建置（內部測試用，勿公開）|

## 資料流

```
Gemini 內容 → content/cards-vNN.json（依卡號順序陸續交）──────────────┐
Codex 美術 → 02_ART/（manifest-vNN.json，定稿標 status: ready）→ check:art → sync:art ─┤
                                                                                      ▼
                          npm run release（上線閘門：內容無 error ＋ 美術 ready）→ dist/（靜態網站）
```

- `scripts/build-data.ts` ＋ `scripts/lib/release.ts`：正式版取 `content/` 內版本號最大的內容檔，**只輸出通過上線閘門的卡**（內容無 error、美術 `ready`、檔案存在、Legendary 有動畫）；預覽版輸出全部。單張卡不合格只擋那一張。**程式從不修改內容的 status**。
- `scripts/prune-dist.ts`：正式版打包後，把未上線卡的美術從 `dist/art` 移除（草稿／暫代圖不外流）。
- 內容檔驗證：卡號 001–366 唯一、稀有度/狀態、CUV 欄位、經文出處可解析（66 卷章數）、簡體字偵測、核定時出處網址必填、Legendary 必須有動畫說明。

## 目錄

```
content/            內容檔（cards-vNN.json，Gemini 交付；原稿勿手改，新內容另存新版號）
art-placeholder/    開發用暫代圖與 manifest（取自舊 Demo，非正式美術）
docs/               規格：render-contract-v01.2.md（美術串接）、process-v02.md（簡化流程）、server-design-v01.md（正式版後端設計）、交接文件
schemas/            manifest JSON Schema 與範例
src/core/           驗證、卡庫、每日抽卡、時間、儲存、舊 Demo 遷移（純邏輯，有測試）
src/render/         renderCard() 卡面渲染、動畫（layers/video/custom）、資產載入
src/app/            網站外殼（卡背轉盤、抽卡流程、收藏、預覽）
scripts/            建置與檢查工具
tests/  e2e/        單元測試與瀏覽器測試
```

## 本專案對 Codex manifest 的覆寫

`art-overrides.json`：`sync:art` 接入網站時，對個別卡淺層覆寫 manifest 欄位並印出（Codex 的檔案不動）。目前只有 288：改用 `storm-288` 動畫模組（Codex 暫用的 `flow` 分層在 clip 圖層上會出現接縫）。

## 抽卡機制：每日一抽（預設）／不限次數

- **預設＝每日一抽**：選一張卡背，按「開始禱告」領受今天的卡。**每天只能抽一張**（台北午夜換日，重整、連點、跨分頁都不會多領），不再要求確認讀完 10 章。抽過的卡存進「**我的收藏**」（只存卡號；換裝置不同步）。畫面不顯示卡背張數；卡背可無限滑動，抽到哪張與停在哪張卡背無關。
- **不限次數版（禱告．拾光 letter 模式）**仍保留：建置時設 `VITE_DRAW_MODE=letter`（e2e：`E2E_DRAW=letter`）。該模式不限次數、不存紀錄，首頁按鈕改為「卡牌總覽」。

## 卡牌總覽頁

`gallery.html`（線上：https://peaceinspace-hora.github.io/shiguang/gallery.html ）：列出**全部已上線**的卡，可依稀有度篩選、搜尋卡名／經文／出處／卡號，點開看完整卡面與動畫。首頁沒有連結（`noindex`），但**知道網址的人都看得到**；不限次數版的首頁按鈕會連到這裡。

## 內容覆寫

`content-overrides.json`：專案負責人對個別卡文字的決定，建置時套用（不改 Gemini 的檔）。2026-12-15 決定「經文字形以傳統和合本為準」，目前只有 288（「大大的平靜了」）。

## 部署（GitHub Pages）

倉庫：https://github.com/peaceinspace-hora/shiguang（公開）。`gh-pages` 分支已於 2026-12-15 推送 8 張卡；網站網址：https://peaceinspace-hora.github.io/shiguang/ （需在 Settings → Pages 把來源選為 `gh-pages` 分支 / root 後生效）。

通用步驟：

1. 建立**公開**的 GitHub 倉庫（免費方案的 Pages 需公開倉庫；網站內容本來就會公開）。
2. `git remote add origin <倉庫網址>`，`git push -u origin main`。
3. `npm run release -- <02_ART 路徑>` → `npm run deploy:pages`。
4. 倉庫 Settings → Pages → Source 選 `gh-pages` 分支 / root。網址：`https://<帳號>.github.io/<倉庫>/`。

## 已知限制（第一版）

1. **身分是模擬的**：`userId` 是瀏覽器隨機字串，收藏存在 localStorage；換裝置／清除資料就沒了。正式版設計見 `docs/server-design-v01.md`，**尚未實作、尚未部署**。
2. 「已讀完 10 章」目前是按鈕自我確認；正式版需伺服器端確認來源（待教會決定）。
3. 內容只有 4 張樣卡；美術是暫代圖。**不再有人工審稿**：經文與出處只經自動驗證，無法確認逐字等於和合本。`storm-288` 動畫綁定暫代圖座標，正式圖到位後需重新對位。
4. 換日以瀏覽器時鐘判斷台北午夜；正式版改用伺服器時鐘。預覽版可用 `?now=2026-03-01T23:59:00%2B08:00` 或 `window.__shiguang.setNow()` 模擬時間（正式版沒有這些鉤子）。
5. 只有 classic 一種畫風；其他畫風不在第一期，介面不提供切換。
6. 沒有後端、**沒有部署**（`release` 只產生 `dist/`，部署位置待專案負責人指定）；專案目前在本機 Git（尚未推到遠端倉庫）。

## 安全與資料原則

- 不得在 Git 或交接目錄放密鑰、帳密、會友名單。
- 卡片文字一律以 `textContent` 寫入，不拼 HTML。
- 收藏只存 `cardId`（三位數字串），不存陣列位置。
