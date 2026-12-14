# 拾光聖典｜正式版伺服器端設計 server-design-v01

- 版本：v01（2026-12-14）　作者：Claude Code　狀態：**設計文件，尚未實作、尚未部署**
- 目的：把目前「模擬身分＋瀏覽器本機儲存」的第一版，升級為可正式上線的架構。**本文件不含任何部署動作**；開通主機、資料庫、登入服務、匯入會友資料都需要使用者（教會管理者）事先同意，見第 9 節。

## 1. 要保證的不變條件（與第一版相同，正式版改由伺服器保證）

| # | 條件 | 第一版（本機）怎麼做 | 正式版怎麼做 |
|---|---|---|---|
| I1 | 每人每個台北日**最多領一張** | `claims[day]` 只寫一次；Web Locks＋同一時間只跑一個領取 | DB 主鍵 `(user_id, day)`＋交易 |
| I2 | 連點、重整、跨分頁、跨裝置重試**不多領** | 種子亂數＋冪等 | 同上，`INSERT … ON CONFLICT DO NOTHING` 之後回傳既有那一筆 |
| I3 | 未集滿前**不重複** | 從「未擁有」的卡裡抽 | 同一週期（cycle）內 `(user_id, cycle, card_id)` 唯一 |
| I4 | **只發布 approved** | build 時過濾 | 伺服器的卡庫只載入 approved 版本；API 不回傳草稿 |
| I5 | 稀有度只是卡面屬性，**不影響機率** | 均勻抽 | 同上（不得依稀有度加權；要改須教會決議）|
| I6 | 換日以 **Asia/Taipei 午夜** | 客戶端算（可被改時鐘）| **只信伺服器時鐘**，客戶端傳來的日期一律忽略 |
| I7 | 收藏只存 **cardId** | `claims` 值是三位數字串 | 同；資料庫存 `char(3)`，CHECK `'001'..'366'` |
| I8 | 重播只顯示當天結果 | `claimedToday()` | `GET /today` 回傳當日那一筆 |

## 2. 身分（取代模擬身分）

- 目前：`userId` 是瀏覽器隨機產生的字串，只存在 localStorage，換裝置就是另一個人。
- 正式版需要**穩定的會友身分**。候選（請教會決定，不由 Claude Code 擅自選）：
  - A. 教會現有的登入／會員系統（OIDC / SAML）——最理想，不需另管密碼。
  - B. Email magic link / 一次性驗證碼——不存密碼，簡單，但要確定允許的名單或網域。
  - C. 第三方登入（Google / Apple / LINE）。
- 資料庫只存**不透明的 `user_id`**（UUID）＋登入供應商的 `subject`；**卡牌資料庫不放姓名、電話、會友編號**。若需要與會友名冊對應，另放在教會自己的系統，以單向關聯對應。
- 工作階段：HttpOnly＋Secure＋SameSite=Lax Cookie；短效 session，伺服器端可撤銷。

## 3. 「讀完 10 章」的確認來源

這是整個機制最需要教會決定的一點。選項依可信度排序：

| 方案 | 說明 | 可信度 | 備註 |
|---|---|---|---|
| **A. 站內打卡** | 網站內提供當天讀經範圍，使用者逐章勾選；伺服器記錄 `(user_id, day, chapter_ref)`，累積 10 章才解鎖抽卡 | 中（自律制，但每章有紀錄）| 最單純，不依賴外部系統 |
| **B. 讀經 App／系統串接** | 教會既有讀經 App 在使用者完成當日進度時，以簽章 webhook 通知本服務（HMAC＋時間戳＋重放防護）| 高 | 需對方提供介面；密鑰由教會保管，不進 Git |
| **C. 自我宣告** | 第一版的做法：按「我已讀完 10 章」| 低 | 僅限內測；正式版不建議 |

- 伺服器端表：`reading_checkins(user_id, day, chapter_ref, source, created_at)`（唯一 `(user_id, day, chapter_ref)`）；`reading_confirmations(user_id, day, source, confirmed_at)`（主鍵 `(user_id, day)`），累積到門檻時由伺服器寫入，**不接受客戶端直接寫確認**。
- 「10 章」是設定值（`config.daily_chapters`），不寫死在程式。

## 4. 資料表（PostgreSQL 為例；任何有交易與唯一約束的關聯式資料庫皆可）

```sql
users(user_id uuid pk, created_at timestamptz, auth_subject text unique)
cards_published(catalog_version text, card_id char(3), payload jsonb,
                primary key (catalog_version, card_id))          -- 只含 approved
reading_confirmations(user_id uuid, day date, source text, confirmed_at timestamptz,
                      primary key (user_id, day))
daily_claims(user_id uuid, day date, card_id char(3), cycle int not null,
             catalog_version text, claimed_at timestamptz default now(),
             source text default 'server',                         -- 'server' | 'local-import' | 'legacy-demo'
             primary key (user_id, day),
             unique (user_id, cycle, card_id),
             check (card_id ~ '^[0-9]{3}$' and card_id between '001' and '366'))
audit_log(id bigserial pk, user_id uuid, event text, detail jsonb, at timestamptz default now())
```

- `day` 是伺服器以 Asia/Taipei 算出的日期（`date`）。
- 收藏 = `select distinct card_id from daily_claims where user_id = $1`（再與目前已發布的卡庫取交集，與前端 `visibleOwned` 一致）。

## 5. 領取演算法（單一交易，冪等）

```
POST /api/draw/claim        （Header: Idempotency-Key 選填；Body 不帶日期、不帶卡號）
1. 認證 → user_id；day = taipeiDay(伺服器現在時間)
2. 已有 daily_claims(user_id, day)？ → 直接回傳該筆（status: "already"）
3. 沒有 reading_confirmations(user_id, day)？ → 409 needs-confirmation
4. BEGIN（隔離等級 READ COMMITTED 即可，靠唯一約束；或 SERIALIZABLE 並重試）
   a. 取使用者目前 cycle：max(cycle)，沒有則 1
   b. 候選 = 目前已發布卡庫 − 本 cycle 已擁有；若候選為空 → cycle += 1，候選 = 全部已發布卡
   c. 若全卡庫為空 → 回 empty-pool
   d. 以 seed = hash(userId | day | 本 cycle 已擁有張數) 的亂數，從「排序後」的候選中選一張
      （排序＋種子 → 同一狀態下重試必得同一張；與前端 DailyService 的邏輯一致）
   e. INSERT daily_claims … ON CONFLICT (user_id, day) DO NOTHING RETURNING *
   f. 若 e 沒有回傳（被另一個並行請求搶先）→ 讀取既有那一筆，回傳 "already"
5. COMMIT；回傳 { status, day, cardId }
```

- 並行安全靠**資料庫的主鍵 `(user_id, day)`**，不靠應用程式的鎖；多台伺服器、多裝置同時打都安全。
- 卡庫在不同日子之間可以增加（新核定的卡）：新卡自動進入候選；已擁有的不受影響。
- 稀有度**完全不參與**選卡。

## 6. API 草案

| 方法 路徑 | 用途 | 備註 |
|---|---|---|
| `GET /api/me/today` | 今日狀態：`{day, confirmed, claimedCardId?, nextResetAt}` | 前端據此決定按鈕文字 |
| `POST /api/reading/checkin` | 記錄一章（方案 A）| 限速 |
| `POST /api/draw/claim` | 領取（見第 5 節）| 冪等 |
| `GET /api/me/collection` | `{cardIds: [...], claims: {day: cardId}}` | 只回 cardId |
| `GET /api/catalog/version` | 目前已發布版本號與卡片總數 | 前端比對快取 |

卡面資料與美術仍是**靜態檔**（`data/cards.json`＋`art/…`，可放 CDN），伺服器不經手大檔案。

## 7. 跨裝置同步

- 伺服器是唯一真實來源；前端把 `GET /me/collection` 的結果快取在 localStorage 以便離線瀏覽收藏（**離線時不可領取**）。
- **第一次登入時的本機資料處理**（第一版使用者的既有收藏）：
  - 舊 Demo（`grace-demo-1`）：前端先用 `legacyIndex` 轉成 cardId，再以 `POST /api/me/import` 一次性匯入；伺服器只接受過去的日期、有效且已發布的 cardId、每人最多一次、來源標記 `legacy-demo`，並寫入 audit_log。
  - 第一版的模擬身分資料（`shiguang.v1.state`）：**預設不匯入**（模擬身分不可信）。是否要匯入內測資料，由教會決定。
- 衝突規則：同一天兩台裝置各自「本機領取」的情況在正式版不存在（領取只在伺服器）。

## 8. 防濫用與隱私

- 速率限制：`claim` 每人每分鐘 ≤ 10 次、每 IP 另設上限；`checkin` 同。
- 不信任客戶端：日期、卡號、稀有度、確認狀態一律伺服器端決定。
- 紀錄最小化：只存 `user_id`、日期、卡號；不存裝置指紋、位置。保存期限與刪除（使用者要求刪除帳號時連同 claims 一併刪除）由教會訂定。
- 密鑰（webhook HMAC、資料庫密碼、登入供應商 client secret）一律放主機的密鑰管理或環境變數，**不進 Git、不進 Google Drive 交接目錄**。
- 管理操作（撤回某張卡）：把該卡從 `cards_published` 新版本移除即可；已領取者的 `daily_claims` 保留，但 `visibleOwned` 不顯示（與前端現行行為一致），重新核定後自動恢復。

## 9. 需要使用者／教會決定的事項（未決定前，Claude Code 不會動手）

1. 登入方式（第 2 節 A/B/C）與使用者範圍（全會眾、小組、受邀者）。
2. 讀經確認來源（第 3 節 A/B/C）；若選 B，請提供對方介面文件。
3. 主機與資料庫（雲端供應商、地區、預算）。**這會開通付費服務，需明確同意。**
4. 網域與 HTTPS 憑證、誰負責維運與備份。
5. 資料保存與個資政策；是否需要隱私權說明頁。
6. 是否匯入任何既有名單——**預設不匯入**，且任何名單都不應放進 Git 或 Drive 交接目錄。
7. 上線前的審稿門檻：至少要有多少張 `approved` 才開放（建議 ≥ 30 張，避免池太小而天天重複）。

## 10. 實作順序建議（取得同意後）

1. 後端骨架＋資料庫遷移（第 4 節）＋「領取」交易的**並行測試**（50 個並行請求只得 1 筆；跨日邊界；卡庫增加；卡庫為空）。
2. 登入與 session。
3. 讀經確認（先 A 站內打卡）。
4. 前端把 `DailyService` 換成 API 版本（介面不變：`confirmReading / claimToday / claimedToday / visibleOwned`），保留本機版當作離線預覽與測試替身。
5. 匯入工具（legacy demo），以及管理後台或腳本（發布新卡庫版本）。
6. 壓力測試、備份演練、隱私檢視，再開放。

— 完
