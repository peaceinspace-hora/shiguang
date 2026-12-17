# 拾光聖典｜API 合約 api-contract-v01

- 日期：2026-12-17　作者：Claude Code　狀態：**草案，請工程師審閱後與我確認再定版**
- 目的：定義手機網頁與工程師伺服器之間的介面，讓雙方可以**同時開發**。規則見 `draw-rules-v01.md`，卡牌內容見 `content-pack-spec-v01.md`。
- 前提：網站前端目前**尚未**改成呼叫這些介面（現在是手機自己判斷抽卡）。這份合約定案後，我才會改前端，並提供測試用的模擬伺服器與驗收測試。
- 語言無關：只定義請求與回應，不綁定伺服器語言或資料庫。

## 1. 共通約定

- 基底路徑：`/api/v1`。網站與 API 同網域（避免 CORS）。回應一律 `application/json; charset=utf-8`。
- **日期與時間只由伺服器決定。** 客戶端不傳日期、不傳卡號給抽卡介面。
- 台北日格式 `YYYY-MM-DD`；時間點用 ISO 8601 含時區，例如 `2027-02-06T10:00:00+08:00`。
- 所有會改資料的 `POST` 都是**冪等**：重送回傳第一次的結果。
- 登入後使用 HttpOnly、Secure、SameSite=Lax 的 session cookie。會改資料的請求需帶 `X-Requested-With: shiguang`（簡單的 CSRF 防護）。
- 錯誤格式：

```json
{ "error": { "code": "not-pastor-day", "message": "今天不是牧師日" } }
```

| HTTP | 用於 |
|---|---|
| 200 | 成功（含 `already`）|
| 400 | 請求格式不對 |
| 401 | 未登入 |
| 403 | 已登入但無權限（例如要求未擁有的私有卡）|
| 404 | 不存在 |
| 409 | 規則上現在不能做（例如非牧師日抽牧師卡）|
| 429 | 太頻繁 |

## 2. 登入

### `POST /auth/line`
請求（客戶端用 LINE LIFF 取得 ID token）：
```json
{ "idToken": "<LINE ID token>" }
```
伺服器動作：向 LINE 的驗證端點驗證 ID token（`client_id` 為 LINE Login channel ID）→ 取出 `sub` → 計算 `auth_hash = HMAC-SHA256(server_secret, sub)` → 建立或取得使用者 → 設定 session cookie。
- **只申請 `openid` 權限**，不取姓名與大頭貼。原始 `sub` 不得寫入資料庫或日誌。
- channel secret、HMAC 密鑰只放在伺服器環境變數，**不得進 Git、不得傳給我們**。

回應：`{ "loggedIn": true }`。

### `POST /auth/logout`
清除 session。

## 3. 設定與狀態

### `GET /config`（可不登入）
```json
{
  "serverTime": "2027-01-31T09:12:03+08:00",
  "today": "2027-01-31",
  "phase": "active",
  "startDay": "2027-01-01",
  "endDay": "2027-12-31",
  "isPastorDay": true,
  "unlockedAll": false,
  "packVersion": "2027.01.1",
  "categories": { "general": { "label": "經典金繪", "frame": "by-rarity" } }
}
```
- `phase`：`before`（開跑前）、`active`、`after`（2028-01-01 起）。
- `unlockedAll`：`phase == after` 時為 `true`（預設行為，見規則 §10）。
- `categories` 來自內容包的 `categories.json`。

### `GET /me`（需登入）
```json
{
  "today": "2027-01-31",
  "general": { "status": "available" },
  "pastor":  { "status": "claimed", "cardId": "372" }
}
```
- `general.status`：`available`（今天還沒抽）、`claimed`（已抽，附 `cardId`）、`closed`（`phase != active`）。
- `pastor.status`：`not-pastor-day`、`available`、`claimed`（附 `cardId`）、`closed`。

## 4. 抽卡

### `POST /draw/general`
無請求內容。
```json
{ "status": "claimed", "day": "2027-01-31", "cardId": "046", "category": "general", "isNew": true }
```
- `status`：`claimed`（新抽）、`already`（今天已抽過，回傳同一張）。
- `category`：`general` 或 `period`（抽到期間限定卡時）。
- 錯誤：`401`；`409` `not-started` / `ended`。

### `POST /draw/pastor`
```json
{ "status": "claimed", "day": "2027-01-31", "cardId": "373", "category": "pastor", "isNew": true, "count": 1 }
```
- `count`：這位會友目前擁有這張卡的總張數（允許重複）。
- `status`：`claimed` / `already`。
- 錯誤：`409` `not-pastor-day`（非牧師日）、`not-started`、`ended`。

## 5. 集卡冊與天父的信

### `GET /collection`（需登入）
```json
{
  "cards": [
    { "cardId": "046", "count": 1, "firstDay": "2027-01-05" },
    { "cardId": "372", "count": 2, "firstDay": "2027-01-31" }
  ]
}
```
- 只回傳**已擁有**的卡號、張數、首次取得日；**不含卡牌內容**，也不洩漏未擁有的卡。
- 空格（001–374 中沒有的）由客戶端自行產生。

### `POST /letter`（需登入）
從該會友已擁有的卡「按種類均勻隨機」抽一張，**不寫任何紀錄**：
```json
{ "cardId": "046" }
```
- 沒有任何擁有的卡：`409` `empty-collection`。
- `phase == after` 且 `unlockedAll`：牌庫為 374 張，加上登入者自己的限定卡；未登入的訪客也可呼叫（回 374 張的牌庫）。【2028 年行為待確認】

## 6. 卡牌內容與圖

### `GET /cards/{cardId}`
```json
{
  "cardId": "046", "title": "…", "category": "general", "rarity": "Rare",
  "reference": "詩篇 23:1", "version": "CUV", "verse": "…", "line": "…",
  "art": { "base": "/art/classic/046/v3/base.webp", "thumb": "…", "relief": [ … ], "motion": { … } }
}
```
- 一般卡：不需登入。
- 私有卡（牧師卡、限定卡）：需登入，且該會友**已擁有**，否則 `403`，回應**不得含卡名**。
- `unlockedAll` 後，牧師卡內容對所有人開放；限定卡仍僅持有者可取。【待確認】
- 回應不含 `scene`、`motion` 說明文字、`sourceUrl`、`reviewNotes` 等內部欄位。

### 圖片
- 一般卡圖：`/art/…` 靜態讀取，可快取（路徑含 `vN`，不會原地覆蓋）。
- 私有卡圖：經 `/api/v1/assets/{cardId}/{檔名}` 取得，伺服器檢查擁有權後才送出；或由伺服器發**短效簽名網址**。**不得放在公開目錄。**

## 7. 一日限定卡

### `GET /events/{token}`（可不登入）
讓領取頁判斷要顯示什麼，**不洩漏卡的內容**：
```json
{ "state": "open", "endsAt": "2027-02-06T13:00:00+08:00" }
```
- `state`：`open`、`not-started`、`expired`、`invalid`。

### `POST /events/{token}/claim`（需登入）
```json
{ "status": "claimed", "cardId": "375", "category": "oneday", "isNew": true }
```
- `status`：`claimed`、`already`（回傳同一張）；`expired`、`not-started`、`invalid` 以 `409`／`404` 回傳。
- 時段由伺服器時間判斷。不補發，也沒有手動補發的介面。

## 8. 管理員介面（只有管理員帳號）

管理員以「LINE 代號雜湊的白名單」識別（由工程師設定）。專案負責人必須在白名單內。

| 介面 | 用途 |
|---|---|
| `GET /admin/cards` | 列出內容包內**全部**卡（含私有卡與內容），用於檢視、確認與印製 |
| `POST /admin/events` | 建立一日限定活動：`{ "cardId": "375", "startAt": "…", "endAt": "…" }` → 回傳 `{ "eventId", "url" }`，`url` 就是 QR code 的內容 |
| `GET /admin/events` | 列出活動、狀態與領取人數 |
| `POST /admin/events/{id}/end` | 提前結束活動 |
| `POST /admin/reload` | 重新載入 `current` 指向的內容包 |

- 管理員操作要寫入稽核紀錄。
- 不提供「替會友補發」或「替會友抽卡」的介面（規則 §15）。

## 9. 速率與安全

- 抽卡介面每位會友每分鐘最多 10 次；`/auth/line` 每個 IP 每分鐘最多 20 次。
- 日誌不得記錄 ID token、cookie、原始 LINE `sub`。
- 全站 HTTPS。
- 抽卡結果必須先持久化再回傳。

## 10. 客戶端行為（給工程師了解）

- 網站啟動：`GET /config` → 若未登入且需要登入，導向 LINE 登入 → `GET /me` → 顯示介面。
- 介面：今日抽卡、集卡冊加天父的信；牧師日多一個「月底牧師卡」入口（`isPastorDay` 為 `true` 時顯示）。
- 手機端不保存抽卡結果當作真相；顯示以伺服器回應為準。
- 沒有網路時，已快取的卡面可瀏覽，但**不能抽卡**。

## 11. 模擬伺服器與驗收

- 我會提供一個**只用於測試**的簡易模擬伺服器（記憶體資料、不部署），讓前端在沒有工程師伺服器時也能完整測試。
- 規則文件第 13 節的 E1–E16 是驗收清單；我會整理成可對任何實作執行的自動化測試。【尚未開始】

## 12. 待確認

| # | 項目 |
|---|---|
| A1 | 工程師的伺服器語言、資料庫、是否已有管理員權限機制 |
| A2 | LIFF 在電腦、iPhone 主畫面、一般瀏覽器的登入實測結果（工程師）|
| A3 | `/letter` 由伺服器抽，還是由客戶端從 `/collection` 自行抽（規則上沒差別）|
| A4 | 2028 年之後的行為（規則 §10）|
| A5 | 私有圖用「伺服器轉送」還是「短效簽名網址」|
