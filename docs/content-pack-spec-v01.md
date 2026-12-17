# 拾光聖典｜內容包規格 content-pack-spec-v01

- 日期：2026-12-17　作者：Claude Code　狀態：**草稿，待專案負責人核對**
- 目的：讓工程師可以**先實作系統**，卡牌文字與美術之後以「內容包」多次交付、輕鬆置換，**不需要改程式**。
- 配套：`draw-rules-v01.md`（規則）、`api-contract-v01.md`（介面）。

## 1. 基本原則

1. **內容與程式分開。** 系統只讀內容包；卡牌文字、圖、動畫的任何修改都只換內容包。
2. **卡號永遠不變。** 卡號不可更動、不可重用於另一張卡、不可刪除（不用的卡標 `retired: true`，檔案保留）。資料庫只存卡號，所以只要卡號不變，內容怎麼換都不影響已抽到的紀錄。
3. **一次交付一個完整資料夾，不覆蓋舊版。** 版本號遞增，隨時可退回。
4. **圖不會原地被覆蓋。** 美術每次修改就放進新的 `vN` 資料夾（現行慣例已是如此），所以瀏覽器與 CDN 的快取不會顯示舊圖。
5. **私有卡與公開卡分開存放。** 牧師卡、一日限定卡、期間限定卡放在 `private/`，**不得放在公開網站目錄**。

## 2. 資料夾結構

```
content-packs/
  2027.01.1/                    一個版本 = 一個資料夾
    pack.json                   版本資訊與卡數統計
    SHA256SUMS                  所有檔案的校驗碼（sha256sum 格式）
    categories.json             各分類的顯示名稱與卡框代碼
    public/
      cards.json                一般卡 001–366 的文字與屬性
      art/                      一般卡的美術（含 manifest.json）
        manifest.json
        classic/001/v4/base.webp …
    private/
      cards.json                牧師卡、一日限定卡、期間限定卡
      art/
        manifest.json
        classic/367/v1/base.webp …
  current  →  2027.01.1         只有這個指標（符號連結或設定檔）指向現用版本
```

- 現在線上的 366 張，其格式就是 `public/` 的樣子（`data/cards.json`＋`art/`）。**工程師可以先用 gh-pages 分支的內容當開發用範例包。**
- 只有「基本包」需要 `private/` 內含牧師卡 8 張；限定卡以後用「增量包」交付（第 7 節）。

## 3. pack.json

```json
{
  "packSchema": 1,
  "packVersion": "2027.01.1",
  "builtAt": "2026-12-20T09:00:00+08:00",
  "kind": "base",
  "counts": { "general": 366, "pastor": 8, "oneday": 0, "period": 0 },
  "contentSource": "cards-v15.json",
  "artManifest": { "public": "public/art/manifest.json", "private": "private/art/manifest.json" },
  "notes": ""
}
```

- `packVersion` 格式 `YYYY.MM.N`（當月第 N 次交付）。內容或美術只要有改就遞增。
- `kind`：`base`（完整基本包：一般卡 366＋牧師卡 8）或 `addon`（增量包，只含新增的限定卡）。

## 4. cards.json 欄位

沿用現有欄位，新增 `category`、`variantOf`、`schedule`：

| 欄位 | 說明 | 必填 |
|---|---|---|
| `cardId` | 三位數字 | ✔ |
| `title` | 卡名 | ✔ |
| `category` | `general` / `pastor` / `oneday` / `period`，沒寫視為 `general` | 新增 |
| `rarity` | 一般卡：`Common` `Rare` `Epic` `Legendary`；其他分類見第 4.1 | ✔ |
| `reference` | 經文出處，例如 `創世記 1:3` | 一般卡必填 |
| `version` | 譯本，固定 `CUV`（繁體和合本）| 一般卡必填 |
| `verse` | 經文（以傳統和合本字形為準）| 一般卡必填 |
| `line` | 卡面短句 | ✔ |
| `scene`、`motion`、`sourceUrl`、`reviewNotes` | 內部製作用，**伺服器對外回應時可省略** | 否 |
| `variantOf` | 異色版指向原卡，例如 374 → `"373"` | 異色版 |
| `schedule` | 期間限定卡專用：`{ "start": "2027-03-01", "end": "2027-03-14" }`（台北日，含頭尾）| `period` 必填 |
| `retired` | `true` 表示不再使用，檔案保留 | 否 |

### 4.1 非一般卡的 rarity／卡框
牧師卡與限定卡的卡框由專案負責人與美術設計中。目前 `rarity` 先填與 `category` 相同的代碼（`pastor`、`oneday`、`period`），異色版為 `pastor`。【待美術設計確認】

### 4.2 內容覆寫
目前專案有 `content-overrides.json`（例如 288 經文以傳統和合本字形為準）。**交付內容包時，覆寫已經套用進 `cards.json`**，工程師不需要處理覆寫檔。

## 5. 美術與 manifest

- 沿用現有格式：`art/manifest.json` ＋ `art/classic/<卡號>/v<N>/…`（`base.webp`、`thumb.webp`、`relief-*.webp`、動畫素材）。欄位定義見 `schemas/art-manifest.schema-v01.json` 與 `docs/render-contract-v01.3.md`。
- 每張卡的 `status` 必須是 `ready` 或 `draft`；`placeholder` 不得進入內容包。
- Legendary 卡必須有動畫設定。
- `private/art/` 的 manifest 只列私有卡；`public/art/` 的 manifest 只列一般卡。兩邊都共用 `classic/_shared/` 的卡背。

## 6. categories.json

```json
{
  "general": { "label": "經典金繪", "frame": "by-rarity" },
  "pastor":  { "label": "（待定）", "frame": "pastor" },
  "oneday":  { "label": "（待定）", "frame": "oneday" },
  "period":  { "label": "（待定）", "frame": "period" }
}
```

- `label` 是顯示名稱，**之後由專案負責人填寫，換這個檔就好，程式不用改**。
- `frame` 是卡框代碼，對應美術交付的卡框樣式。

## 7. 增量包（限定卡）

- 一日限定卡與期間限定卡以 `kind: "addon"` 交付，只含新增的卡與美術，卡號從 375 起接續。
- 增量包放進 `content-packs/<版本>/` 後，**與當時的基本包合併讀取**（系統讀 `current` 指向的版本與其所有增量）。實作方式由工程師決定：最簡單的做法是每次交付都是「基本包＋到目前為止所有限定卡」的完整包，版本號遞增。【建議：完整包，簡單，不易出錯】
- 期間限定卡的起訖日寫在 `schedule`；一日限定卡的時間由後台設定（聚會結束時間不固定），不寫在包內。
- **卡的內容在開始日前不得由任何介面取得**（規則 §5、§6、§9）。所以限定卡建議**至少提前 7 天**交付，讓工程師有時間置換與測試。

## 8. 檢查規則（交付前必過）

| # | 檢查 | 失敗時 |
|---|---|---|
| C1 | 基本包：一般卡剛好 001–366、牧師卡剛好 367–374，無缺漏、無重複 | 擋下 |
| C2 | 限定卡編號 ≥ 375，且不與既有卡號重複 | 擋下 |
| C3 | `cardId` 沒有被改成另一張不同的卡（與上一版比對：標題、出處明顯不同要警告）| 警告 |
| C4 | 每張卡都有美術，`status` 為 `ready` 或 `draft`，檔案存在、尺寸與大小在上限內 | 擋下 |
| C5 | Legendary 卡有動畫設定 | 擋下 |
| C6 | `period` 卡有合法的 `schedule` | 擋下 |
| C7 | `variantOf` 指向存在的卡 | 擋下 |
| C8 | 一般卡的文字沒有簡體字；出處可解析 | 擋下 |
| C9 | `SHA256SUMS` 與實際檔案相符 | 擋下 |
| C10 | `private/` 的卡**不得出現在** `public/` | 擋下 |

- 現有可用的檢查指令：`npm run validate:cards -- <cards.json>`、`npm run check:art -- <美術資料夾> --strict`（目前仍要求一般卡剛好 366 張，不認得牧師卡與限定卡）。
- **整合成一個 `check:pack` 指令、並認得 367–374 與 375 起，是我的下一項工作，尚未完成。** 完成前，內容包可由我手動檢查後再交付。

## 9. 置換流程（給工程師）

1. 收到新的內容包（例如 `2027.01.2`），解壓成**新資料夾**，不覆蓋舊的。
2. 在資料夾內執行 `sha256sum -c SHA256SUMS`，確認檔案完整。
3. 執行檢查（`check:pack`，完成後提供；或先看 `pack.json` 的 `counts` 是否符合預期）。
4. 把 `current` 指向新版本，並讓伺服器重新載入內容（重啟或管理員的 reload 介面）。
5. 在管理員預覽頁抽查新卡（尤其是這次有改的）。
6. 發現問題：把 `current` 指回舊版本即可，舊資料夾保留不刪。

## 10. 交付流程（誰做什麼）

| 步驟 | 負責 |
|---|---|
| 卡牌內容與經文 | Gemini → 內容檔 |
| 美術 | Codex → 分包 zip 與 manifest（現行 Drive 流程）|
| 驗證、整合、套用覆寫、產生內容包 | Claude Code |
| 放上伺服器、置換、驗收 | 工程師 |
| 確認與拍板 | 專案負責人 |

- 約 200 MB 的美術**不經過公開的 GitHub**（牧師卡與限定卡不能公開）。建議由 Drive 直接交給工程師；我提供 `cards.json`、manifest、校驗碼與檢查結果。傳輸方式由專案負責人與工程師決定。【待確認】

## 11. 與目前網站的差異

- 目前網站把 `data/cards.json` 與 `art/` 直接放在公開目錄，由手機自己判斷抽卡。
- 新架構下，一般卡仍可公開讀取；私有卡改由伺服器依擁有權回傳。網站前端需要改版為呼叫伺服器（見 `api-contract-v01.md`），**這項改版尚未開始**。
