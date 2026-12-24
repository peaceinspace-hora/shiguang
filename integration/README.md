# 經典金繪 001–366 美術整合

分支 `art-v30` 收錄製作版 v32 的完整成品，基準為 `claude/amazing-thompson-1f8la4` 的 `ad5b8cb744207d2b692b5b2c262625a2369f1884`。根目錄 `art/manifest.json` 僅引用 `art/classic/` 內的檔案，包含 366 張底圖、366 張縮圖、430 張浮層、41 張特效圖和 1 張共用卡背。文字沿用 `content/cards-v23.json`，未變更卡文或既有程式碼。

## 接入步驟

在基準相同的測試分支準備好這批檔案及專案相依套件，先核對校驗碼及差異檔，再依序執行以下命令。校驗清單涵蓋本批交付內容及原有的 v23 卡文，不含校驗表本身。

```sh
sha256sum -c --quiet SHA256SUMS
git apply --check integration/renderer.patch
git apply integration/renderer.patch
npm run check:art -- art --strict --cards content/cards-v23.json
npm run sync:art -- art --strict --cards content/cards-v23.json
npm run typecheck
npm test
```

`sync:art` 在本機產生網站使用的副本。Git 追蹤的交付來源保持在根目錄 `art/`。若已自行整合過顯示程式，先檢查差異，避免重複套用。

## 顯示程式

- `card.css` 和 `renderCard.ts` 調整浮層、反光、卡框安全範圍及光效深度，保留基準分支的斷行方式。
- `motion/layers.ts` 與 `motion/custom/storm288.ts` 對應傳說卡圖層和動畫。差異檔也移除 `art-overrides.json` 內 288 的舊設定，避免同步時整段取代新版 motion。同步後 288 應保留 crown、spray、stars、water 四個特效。
- 合併時請沿用 v23 文字。索引內 10 個舊標題快照已與 v23 對齊，均在 changes.csv 標出。

## 畫面異動

[逐卡清單](../changes.csv) 以各類素材的 SHA-256 判斷圖片檔是否改變。相對接手版 v17，001–363、365–366 的底圖、縮圖及浮層有更新，364 與共用卡背沿用。調整範圍包括遮罩、物件連動、背景補繪、邊緣及再編碼。366 張的場景描述均維持原文。雜湊差異包含重新編碼，無法單獨據此推斷構圖重畫。

傳說卡 016、020、027、028、029、030、031、032、211、212、213、288 另有特效圖與動畫設定異動。相對製作版 v30 有 167 張的圖片檔變更，相對 v31 有 53 張。末輪欄位只描述從 v31 到本版的處理。

## 複驗及發佈狀態

在獨立測試目錄以指定基準套用差異。同步後索引與本批一致，1,204 份 WebP 通過嚴格檢查，35 項容量提醒，無錯誤。TypeScript 檢查和 119 項測試通過。Chromium 搭配 v23 卡文檢查 366 張的解碼、層數、文字區及七角度指標事件，另測 12 張傳說卡共 75 軌的循環、暫停、恢復、翻背和減少動態。自動化測試未涵蓋實體手機逐幀檢視。建議實機留意 204 莖葉、230 細繩與 259 燭光。

保留 358 張 ready 和 8 張 draft。001、002、003、004、023、042、117、288 仍為 draft，請在發佈前確認狀態。此分支未執行部署。
