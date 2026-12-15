# 拾光聖典｜卡牌串接規格 render-contract-v01.3

- 版本：**v01.3**（2026-12-15，取代 v01.2；舊檔保留不動）　作者：Claude Code　對象：Codex（美術）、Gemini（內容）
- **v01.3 相對 v01.2 的變動**：① `thumb.webp` 大小上限 60 KB → **80 KB**（Codex 首批縮圖實測約 56–61 KB）。② 上線閘門可用 `--accept-draft` 放行 Codex 標 `draft` 的美術（專案負責人要求時才用；預設仍只收 `ready`；`placeholder` 一律不放行）。③ 內容出處格式接受「上／中／下」與「（節錄）」，例如「馬可福音 4:39 下（節錄）」。④ 本專案可用 `art-overrides.json` 在接入網站時覆寫個別卡的 manifest 欄位（不改 Codex 的檔案）。
- v01.2 的流程調整：不再等教會核定，**美術 `status: "ready"` ＝ 這張卡上線**（見第 1、9、10 節與 `process-v02.md`）。
- 範圍：**第一期只做「經典金繪 classic」＋繁體中文和合本 CUV＋366 張**。其他畫風（光影油畫、繽紛公仔）不在本期，介面與資產都不載入。
- 本規格是**美術與網站之間的唯一介面**。照這份交付，網站不用改程式就能顯示；要改規格，Claude Code 另存新版（v02…），舊檔保留。

## v01 → v01.1 修正清單（Codex 請先讀這一段）

v01 發出後，Claude Code 把舊 Demo 的畫面逐項移植並量測，發現 v01 有三處與實際程式不符、一處過緊，**請以本版為準**：

| # | v01 的寫法 | 實際行為 / 修正（v01.1）|
|---|---|---|
| 1 | 「金框由 CSS 繪製、卡背邊緣 2% 不要放重要紋樣」 | **錯。** 正面的金色卡框就是 **`back.webp` 的外圈**：卡背圖鋪在整張卡底下，只有中間的內框（左右 3.6%、上下 2.4%）被畫面蓋住，露出的外圈即是金框。所以卡背圖的外圈**必須是設計好的金色邊框**（見 3.4）。|
| 2 | 「浮出層底部 6% 淡出」 | **不精確。** 畫布底部 5% 本來就在畫窗之外；浮出層從畫布高度 **89.6% 開始淡出、95% 完全消失**。因此浮出層的重要內容請放在畫布高度 **0–89%**（見 2、3.2）。上方與左右則不裁切，可浮出畫窗。|
| 3 | 檔案大小上限（base 320 KB、thumb 28 KB、relief 220 KB、back 260 KB…）| **過緊。** 以暫代圖實測：thumb 約 54 KB、卡背約 410 KB、base 約 250 KB（那還是放大的暫代圖，真圖會更大）。**新上限見 3.1**；檢查器已用新值。|
| 4 | 卡背「中性色調，程式會去飽和」| **只對背面成立。** 背面（翻面後看到的）會套 `grayscale(1) sepia(.46)`；但正面的金框是**原色**顯示。因此 `back.webp` 請交**金色／古銅色**的完成色，不要交灰階（見 3.4）。|
| 5 | 客製動畫模組 | 目前只有 `storm-288`（卡 288，平靜風浪），且**綁定暫代圖的座標**；Codex 交付 288 的正式圖層後需由 Claude Code 重新對位（見 5.4）。|

（版面幾何、API、manifest 欄位、schema 皆**未變**；v01 的 manifest 與 schema 檔案可直接沿用。）

---

## 0. 一頁摘要（給趕時間的人）

| 項目 | 規格 |
|---|---|
| 卡號 | 三位數字串 `"001"`–`"366"`，**唯一身分**；不用陣列位置 |
| 每張卡必交 | `base.webp`（主畫）＋ `thumb.webp`（縮圖）＋ 在 `manifest` 登記 |
| 浮出層 | `relief-mid.webp`（透明去背，所有卡建議都做）、`relief-near.webp`（Rare 以上） |
| Legendary | 必須有場景本身的動作（`motion`）|
| 圖片格式 | 一律 **WebP**，sRGB，8-bit，不要動畫 WebP |
| 主畫尺寸 | **1176 × 1440 px**（寬:高 = 0.8167），浮出層與主畫**逐像素對位** |
| 縮圖尺寸 | 360 × 441 px |
| 卡背＋金框 | 全套共用一張 `back.webp`，1256 × 2000 px，**金色金屬浮雕；外圈同時是正面金框**（見 3.4）|
| 畫面內不得有字 | 卡名、經文、白話句、卡號、稀有度標籤**全部由程式繪製**，圖裡不要畫（金框由 `back.webp` 外圈提供）|
| 檔案位置 | `02_ART/classic/{cardId}/v{n}/…`，清單 `02_ART/manifest-v01.json` |
| 版本 | 檔案只增不改：重畫就另存 `v2/`，舊的保留 |
| 檢查 | `npm run check:art -- <02_ART 路徑>`（見第 11 節）|

**最小可交付（先讓網站跑起來）**：只交 `base.webp` ＋ `thumb.webp` ＋ manifest 登記，`status: "draft"`。其餘圖層缺少時網站自動略過，不會壞。

---

## 1. 分工與檔案位置

| 誰 | 負責 | 位置 |
|---|---|---|
| Gemini | 角色、場景、經文、白話句草稿 | `01_CONTENT/cards-v0X.json` |
| **Codex** | 美術與動畫素材、manifest | `02_ART/…` |
| **Claude Code** | 網站、驗證器、渲染、收藏邏輯 | Git 專案 |

資料夾結構（Codex 交付）：

```
02_ART/
├─ manifest-v01.json                ← 清單（每次交付另存新版 manifest-v02.json…）
└─ classic/
   ├─ _shared/
   │   └─ v1/back.webp              ← 全套共用卡背
   └─ 023/                          ← 以 cardId 命名，三位數字
       ├─ v1/
       │   ├─ base.webp
       │   ├─ thumb.webp
       │   ├─ relief-mid.webp        （選用，見第 3 節）
       │   ├─ relief-near.webp       （選用）
       │   ├─ extra-rays.webp …      （選用，動畫用額外圖層）
       │   ├─ motion.mp4 / motion.webm（選用，影片動畫）
       │   └─ motion-poster.webp     （影片用，首格）
       └─ v2/…                       ← 重畫就新增，不覆蓋 v1
```

`manifest` 內所有 `src` 都是**相對於 `02_ART/` 的路徑**（例如 `classic/023/v1/base.webp`）。

> 母檔（PNG、psd、未壓縮）請放 `02_ART/_masters/`，網站不讀取。

---

## 2. 卡面版型（美術要知道畫面會被怎麼裁）

卡片比例 **0.628**（寬:高）。設計單位以 628 × 1000 表示：

```
┌──────────────────────────┐ 628 × 1000
│ 邊 3.6%（22.6）            │
│  ┌────────────────────┐  │
│  │  畫窗 window          │  │ ← 圖片區：582.8 × 714（內框高度的 75%）
│  │  （主畫 + 浮出層）       │  │
│  ├────────────────────┤  │
│  │  文字區 copy          │  │ ← 程式繪製：卡名、經文、出處✦卡號、白話句
│  │  （內框高度的 25%）      │  │   （圖文比 3 : 1）
│  └────────────────────┘  │
└──────────────────────────┘
   內框 inset：左右 3.6%、上下 2.4%
```

**畫布與可見範圍**

- 美術畫布（`base`、`relief-*`、`extra-*`）：**1176 × 1440 px**。
- 畫窗只顯示畫布**正中央 90%**（四邊各裁 5%，可見區約 1058 × 1296 px，座標 (59, 72)–(1117, 1368)）。
- **重要角色、臉、手、主要物件請放在中央 86% 內**（四邊各留 7% 安全邊）。
- 外圈 5% 是「出血環」：
  - `base` 在出血環的內容會被**裁掉**（只作傾斜視差時的備用邊）。
  - `relief-*`（浮出層）**不裁切**，出血環內的圖案會**浮出畫窗、蓋到金框上**——這就是「圖案浮出卡面」。可讓權杖尖、衣袍、光芒等伸出畫窗。
  - 浮出層**下方會由程式淡出**，避免蓋到文字區：從畫布高度 **89.6% 開始淡出、95% 完全消失**（畫窗下緣＝畫布 95%）。**請把浮出層的重要內容放在畫布高度 0–89%**；89.6% 以下只放可有可無的邊緣（衣襬、草、浪花）。
  - 浮出層上方與左右不裁切，最遠可到畫布邊緣，建議外圈 2% 留空。

**由程式負責、圖裡不要畫的東西**

| 項目 | 說明 |
|---|---|
| 所有文字 | 卡名、經文、出處、卡號 `023 / 366`、白話句、稀有度標籤 |
| 內框細線、陰影 | CSS（金色卡框本身來自 `back.webp` 外圈，見 3.4）|
| 稀有度材質 | 見第 7 節：Rare 彩虹膜、Epic 金銀箔、Legendary 光芒＋星塵 |
| 光澤掃過、傾斜視差、翻面 | 程式動畫 |

---

## 3. 每張卡的資產清單

### 3.1 檔案規格

| 檔名 | 必要性 | 尺寸 | 格式 | 透明 | 大小上限 | 說明 |
|---|---|---|---|---|---|---|
| `base.webp` | **必交** | 1176×1440 | WebP lossy（q 78–86）| 否 | **500 KB**（目標 300）| 完整畫面，含背景。金繪風格見 `交給Codex.md` |
| `thumb.webp` | **必交** | 360×441 | WebP lossy | 否 | **80 KB** | 收藏列表縮圖，內容＝`base` 的可見區（中央 90%）縮小 |
| `relief-mid.webp` | 建議 | 1176×1440 | WebP（lossless 或 lossy＋alpha）| **是** | **350 KB** | 主角/主體去背，浮在畫窗上方（中景）|
| `relief-near.webp` | Rare 以上建議 | 1176×1440 | 同上 | **是** | **350 KB** | 前景（更近）：手、物件、衣袍邊，視差更大 |
| `extra-{id}.webp` | 選用 | 1176×1440 | 同上 | 是 | **250 KB** | 動畫專用圖層（光芒、雲、浪、羽毛…），最多 4 張 |
| `motion.mp4` | 選用 | 1056×1296 | H.264 High，yuv420p，24 fps | 否 | **2 MB** | 影片動畫（見第 5 節）；iOS 必備 |
| `motion.webm` | 選用 | 1056×1296 | VP9 | 否 | **1.6 MB** | 較小的替代版 |
| `motion-poster.webp` | 影片時必交 | 1056×1296 | WebP | 否 | **150 KB** | 影片首格，也是減少動態時的靜態圖 |
| `_shared/back.webp` | **全套一張** | 1256×2000 | WebP lossy | 否 | **450 KB** | 卡背＋正面金框，見 3.4 |

單卡所有檔案合計上限：一般卡 **1.2 MB**、Legendary **3 MB**（檢查器超過會報錯；接近上限報警告）。366 張合計目標 ≤ 300 MB。網站**只在打開該卡時載入**該卡的圖層，收藏列表只載縮圖。

### 3.2 圖層對位規則（最重要的品質要求）

1. `relief-*` 與 `base` 必須**逐像素對位**：把浮出層疊在 base 上，視覺上要和沒有浮出層時一模一樣（只是多了立體分層）。
2. 浮出層是把 base 裡的主體「摳出來」，不是另畫一張。主體被摳走後 base 底下的背景必須**完整補畫**（否則傾斜視差時會看到破洞）。
3. 去背邊緣羽化 1–2 px，不可有白邊、黑邊、綠幕殘邊。
4. 色彩 sRGB；浮出層與 base 色調要一致。
5. 不要在圖層內放陰影，投影由程式加。
6. 浮出層重要內容放在畫布高度 0–89%（下方會淡出，見 2）。

**替代方案（沒有去背圖時）**：manifest 可用 `clip` 多邊形取代 `relief` 圖片，網站會用 `base` 本身加多邊形裁出浮出層（舊 Demo 做法）。座標為相對於畫布的 0–1 正規化 `[[x,y],…]`。見 `relief[].clip`。

### 3.3 各稀有度的完整度

| 稀有度 | base | thumb | relief-mid | relief-near | motion |
|---|---|---|---|---|---|
| Common | 必 | 必 | 建議 | — | — |
| Rare | 必 | 必 | **必** | 建議 | — |
| Epic | 必 | 必 | **必** | **必** | 選用（輕量）|
| Legendary | 必 | 必 | **必** | **必** | **必**（場景本身動作）|

- `check:art` 預設只要求最小集合（base＋thumb）；加 `--strict` 才依上表檢查 `status: "ready"` 的卡。
- Legendary 的 `motion` 文字說明以 `cards.json` 的 `motion` 欄位為準（例：海浪翻動、船身起伏、衣袍隨風飄動）。動畫要做的是**場景本身**在動，不是只有閃光。

### 3.4 卡背（同時是正面的金色卡框）

- 全套共用一張：`classic/_shared/v1/back.webp`，1256 × 2000（2 × 628×1000），**金色／古銅色金屬浮雕，請交完成色**。
- **這張圖有兩個用途：**
  1. **背面**：翻面後整張顯示；程式會對背面套 `grayscale(1) sepia(.46) brightness(1.04)`（暖灰金屬感），所以不必預先去色。首頁 21 張卡背也用這張。
  2. **正面金框**：同一張圖鋪在整張正面卡片底下，**中間的內框會蓋住它**，只露出外圈。外圈寬度：**左右各 3.6%（約 45 px）、上下各 2.4%（約 48 px）**，這一圈在正面是**原色**（不套濾鏡）。
- 因此外圈必須是**設計好的金色邊框**（斜面、倒角、四角裝飾皆可）：
  - 外圈（上述寬度）內放邊框的設計；**不要把重要的卡背主圖案（鴿子、徽記）延伸進外圈**，內側的主圖案請放在外圈以內。
  - 外圈要四邊連續、無接縫，四角在 4% 圓角裁切後仍完整。
  - 內框邊緣 1 px 金線由程式畫，不必畫進圖裡。
- 四角不用畫圓角（程式裁 4% 圓角）。
- 檢查方式：打開預覽（`npm run dev` → 「預覽四種稀有度」）看正面的金框是否完整、背面是否好看。
- （未來若要每張不同卡背，另開 v02。）

---

## 4. 圖層合成順序與深度

由下到上（程式負責，供美術了解）：

| 層 | 內容 | 深度 translateZ | 備註 |
|---|---|---|---|
| 0 | 卡底：`back.webp`（外圈即金色卡框）；載入前為 CSS 金屬漸層 | 0 | |
| 1 | `base`（被畫窗裁切）| 2 px | 亮度 ×0.91 |
| 2 | 文字區（CSS）| 2 px | |
| 3 | `relief-mid` | 18 px | 投影、不裁切（上/左/右）、畫布高度 89.6%→95% 淡出 |
| 4 | `relief-near` | 26 px | 傾斜時位移較大 |
| 5 | 稀有度光澤膜、星塵 | 32–45 px | 見第 7 節 |
| 6 | 稀有度標籤（左下）| 32 px | 文字 |
| 7 | 滑鼠/手指跟隨的高光 | 最上 | |

傾斜視差：指標移動時整張卡 rotateY ±7°、rotateX ±6°。手機以觸控拖動模擬。

---

## 5. 動畫（motion）

動畫分四種 `kind`，寫在 manifest 該卡的 `motion` 欄位。Legendary 必須選 `layers`、`video`、`custom` 之一。

### 5.1 `none`
靜態卡。Common/Rare/Epic 預設。

### 5.2 `layers`（建議的主要方式：輕量、可暫停、檔案小）

用 `relief-*`、`base` 和 `extra-*` 圖層加上預設動作：

```json
"motion": {
  "kind": "layers",
  "extras": [
    {"id": "rays", "src": "classic/288/v1/extra-rays.webp", "blend": "screen", "depth": "mid"}
  ],
  "layers": [
    {"target": "relief:near", "preset": "sway",  "amplitude": 0.6, "periodSec": 5.5, "pivot": [0.5, 1.0]},
    {"target": "extra:rays",  "preset": "rotate", "periodSec": 40,  "pivot": [0.5, 0.25]},
    {"target": "relief:mid",  "preset": "bob",    "amplitude": 0.5, "periodSec": 4.2}
  ]
}
```

| `preset` | 效果 | `amplitude`（0–1，預設 0.5）|
|---|---|---|
| `sway` | 繞 `pivot` 左右擺動（衣袍、旗、草）| 最大 ±6° × amplitude |
| `bob` | 上下起伏（船、漂浮）| ±2.5% 畫布高 × amplitude |
| `drift` | 左右漂移（雲、霧）| ±3% 畫布寬 × amplitude |
| `pulse` | 縮放＋透明度呼吸（光暈）| 縮放 ±4% × amplitude |
| `rotate` | 連續旋轉一圈（光芒）| 不使用 |
| `flow` | 水平無縫捲動（海浪、水面）。該圖層必須是**左右可無縫接合**的圖 | 不使用 |
| `twinkle` | 透明度閃爍（星）| 0.2–1 |

- `target`：`base`、`relief:mid`、`relief:near`、`extra:{id}`。
- `periodSec`：1–60 秒，一個循環；`phase`：0–1 起始相位（選填）；`pivot`：樞紐，圖層內 0–1 座標，預設 `[0.5, 0.5]`。
- 動畫在循環點必須首尾相接（網站用 CSS/WAAPI 無限循環，不做倒帶）。
- 同一張卡最多 6 個 `layers` 項目、4 張 `extra`。

### 5.3 `video`（需要真正逐格動畫時）

```json
"motion": {
  "kind": "video",
  "mp4": "classic/288/v1/motion.mp4",
  "webm": "classic/288/v1/motion.webm",
  "poster": "classic/288/v1/motion-poster.webp",
  "durationSec": 4,
  "keepRelief": false
}
```

- 影片**取代 `base`**，尺寸 1056 × 1296（＝畫窗可見區），無聲、可無縫循環、24 fps、3–6 秒。
- `poster` 首格必須與 `base` 的可見區一致，使用者減少動態或影片載入失敗時顯示。
- `keepRelief`（預設 false）：false 時浮出層隱藏，影片自己包含整個畫面；true 時浮出層仍疊在影片上方（此時影片中請**不要包含**被摳出來的主體）。
- 提供 `mp4` 為必要（iOS Safari），`webm` 選用。

### 5.4 `custom`（個別 Legendary 的客製動畫）

```json
"motion": {"kind": "custom", "module": "storm-288", "brief": "海浪翻動、船身起伏、衣袍隨風飄動"}
```

由 Claude Code 以程式（canvas / WebGL）實作，模組放在 `src/render/motion/custom/`，登錄在 `custom/index.ts`（目前只有 `storm-288`）。Codex 只需交付分好的圖層（`relief-*`、`extra-*`），並在 `brief` 寫明各層該怎麼動。自訂模組一律實作 `pause / resume / destroy`。

- **現況限制**：`storm-288` 是照舊 Demo 的 288「平靜風浪」程式（天空、船、三層海浪都用 canvas 畫），座標寫死在**暫代圖**上。Codex 交付 288 的正式圖後，Claude Code 需要重新對位這個模組；請在交付時於 `brief` 寫明各層位置與動作，並在 `00_STATUS/Codex.md` 通知。
- 若 manifest 指定的 `module` 名稱不在登錄表內，網站退為靜態（不會壞），`check:art` 會報錯提醒。
- 其他 Legendary 若要客製動畫，請先在 manifest 填 `custom` ＋ `brief`，Claude Code 會新增模組；優先考慮能否用 `layers` 預設動作完成。

### 5.5 動畫生命週期（網站保證，美術不用處理）

- 動畫只在「單張卡展示視窗」開啟時運行，同一時間最多一個場景。
- 視窗關閉、換卡、頁籤隱藏、使用者按「暫停動畫」時 → `pause`；關閉視窗/換卡 → `destroy`：停止動畫、取消圖片請求、清空 `<img>`/`<video>`/canvas，**釋放記憶體**。
- 系統設定「減少動態」或程式傳入 `reducedMotion: true` → 不播放任何 `motion`，影片顯示 `poster`，光澤與視差關閉。

---

## 6. 渲染 API（Claude Code 提供；Codex 預覽用）

```ts
import { renderCard } from './render/renderCard'

const handle = renderCard(container, card, {
  style: 'classic',            // 第一期只有 classic；其他值會被拒絕並回退 classic
  reducedMotion: false,        // 預設讀系統 prefers-reduced-motion
  manifest,                    // 已載入的 manifest-v01.json（選填，預設由 assetBase 載入）
  assetBase: '/art/',          // 資產根路徑（對應 02_ART/）
  face: 'front',               // 'front' | 'back'
  onAssetError: (info) => {},  // 單一檔案載入失敗時回報，不會丟例外
})

handle.ready      // Promise<void>：圖層載入完成（失敗也會 resolve，改走缺圖替代）
handle.state      // 'loading' | 'ready' | 'fallback'
handle.flip()     // 手動翻面（正面⇄背面）
handle.pause()    // 暫停所有動畫與影片（保留畫面）
handle.resume()   // 從暫停處繼續（reducedMotion 時無效）
handle.destroy()  // 停止、取消請求、移除 DOM、釋放圖像與 canvas；之後呼叫 pause/resume 是安全的空操作
```

`card` 必須是通過驗證的卡資料（見 `cards-v01.json` 欄位）。渲染只使用 `cardId`、`title`、`rarity`、`reference`、`verse`、`line`、`motion` 與 `status`。

---

## 7. 稀有度材質（程式繪製；美術設計時請預留）

| 稀有度 | 材質與特效（classic）| 對美術的提醒 |
|---|---|---|
| Common | 無特效，僅有掃光 | 色彩完整、不必刻意預留 |
| Rare | 彩虹膜（紫青綠黃粉）沿浮出層邊緣與卡框流動、星塵 11 顆 | 浮出層邊緣要乾淨 |
| Epic | 金銀箔顆粒光澤，高光沿主體移動、星塵 11 顆 | 主體有金屬/布料細節可吃到光 |
| Legendary | 暗金膜、放射光芒（錐形光束）、上升星塵 19 顆＋場景動畫 | 天空/背景上方留光源位置 |

---

## 8. 缺圖替代（網站保證不壞）

| 缺什麼 | 網站行為 |
|---|---|
| manifest 找不到該卡 | 顯示程式產生的「金邊暗藍」佔位畫面＋卡名，標示「圖片準備中」|
| `base` 載入失敗 | 同上；`onAssetError` 回報 |
| `thumb` 缺 | 收藏列表改用 `base` 縮小（較慢），再缺則佔位 |
| `relief-*` 缺 | 略過該層，只顯示 `base`（平面，不浮出）|
| `extra-*` 缺 | 略過該圖層動畫 |
| `video` 失敗 | 退為 `poster`，再退為 `base` |
| `motion.kind = custom` 但模組不存在 | 退為靜態 |
| `back.webp` 缺 | 改用 CSS 金屬漸層卡背 |
| `status: "placeholder"` | 顯示圖片，但畫面角落標示「暫代圖」（僅預覽版）|

任何缺失都**不會中斷**抽卡、收藏或其他卡片的顯示。

---

## 9. manifest-v01.json

完整 JSON Schema 見 `art-manifest.schema-v01.json`；範例見 `manifest-example-v01.json`（四張樣卡）。

```jsonc
{
  "manifestVersion": 1,
  "style": "classic",
  "generatedAt": "2026-12-14T20:00:00+08:00",
  "contentSource": "approved-v01.json",         // 本批美術對應的內容檔
  "canvas": { "base": [1176, 1440], "thumb": [360, 441], "back": [1256, 2000], "video": [1056, 1296] },
  "shared": { "back": { "src": "classic/_shared/v1/back.webp" } },
  "cards": {
    "023": {
      "assetVersion": 1,
      "status": "draft",                        // placeholder | draft | ready
      "base":  { "src": "classic/023/v1/base.webp" },
      "thumb": { "src": "classic/023/v1/thumb.webp" },
      "relief": [
        { "id": "mid",  "depth": "mid",  "src": "classic/023/v1/relief-mid.webp" },
        { "id": "near", "depth": "near", "src": "classic/023/v1/relief-near.webp" }
      ],
      "motion": { "kind": "none" },
      "sceneSnapshot": { "title": "大衛的琴聲", "scene": "大衛在羊群旁彈琴", "motion": "" },
      "production": { "attempts": 3, "notes": "第一版手指比例重畫" }
    }
  }
}
```

規則：

- `cards` 以 **cardId 字串**為鍵（`"023"`，不是數字、不是索引）。
- `status`：`placeholder`＝暫代圖，`draft`＝美術草稿，`ready`＝美術定稿（此時 `--strict` 會檢查完整度）。**自 v01.2 起，`ready` 就是上線開關**：這張卡的內容（Gemini 的 `cards-vNN.json`）通過驗證、且美術為 `ready`、`base`/`thumb` 檔案存在，網站就會在下次上線時放進卡池（Legendary 另需有 motion）。因此**只有真的定稿才標 `ready`**；還在改的請維持 `draft`。不再需要教會核定，內容檔的 `status` 欄位不影響上線。
- `assetVersion` 與路徑 `v{n}` 必須一致；網站以 `?v={assetVersion}` 破壞快取。
- `sceneSnapshot`：產圖當下的卡名、場景、動作文字。內容檔之後若改了 `scene`/`motion`，檢查器會警告「圖可能過期」。
- `production.attempts`／`notes`：生成次數、重畫備註（選填；彙總統計請另記在 `00_STATUS/Codex.md`）。
- 同一份 manifest 一次只增不減；要撤回某卡就把 `status` 改回 `placeholder` 並說明，不要刪條目。

---

## 10. 交付與串接流程（流程 v02）

1. **Gemini** 依卡號順序把 366 張內容陸續交進 `01_CONTENT/cards-vNN.json`（版本號遞增，檔案只增不改）；每次交付 Codex 就能照新內容作畫。
2. **Codex** 對照最新內容檔，逐張（或分批）完成美術，放入 `02_ART/classic/{cardId}/v1/`，另存新版 `manifest-vNN.json`，定稿的卡標 `status: "ready"`；更新 `00_STATUS/Codex.md`。**不必等全部完成，每完成一批就通知 Claude Code。**
3. **Claude Code** 收到一批後執行 `npm run release -- <02_ART 路徑>`：檢查美術 → 接入 → 產生正式版資料（上線閘門）→ 建置 → 回報「已上線 N / 366」。已 `ready` 的卡立即進入卡池。
4. 重複 2–3，直到 **366 / 366 全部上線**（`npm run release:status -- --complete` 回傳成功），第一套即完成，三方工作結束。
5. 美術在內容之前就做的卡（內容檔還沒有該卡）不會上線；內容有錯誤（例如混入簡體字、出處無法解析）的卡也不會上線，檢查器會指出原因，其他卡不受影響。

資料夾約定：不要把會友名單、帳密、金鑰放進任何交接目錄。

---

## 11. 交付前自我檢查（Codex 的驗收清單）

可執行 `npm run check:art -- <02_ART 路徑> [--cards <cards.json>] [--strict]`，會檢查：

- [ ] manifest 符合 Schema，`cards` 的鍵是三位數字、`001`–`366`
- [ ] 每個 `src` 檔案存在、副檔名與格式正確（WebP、無動畫）
- [ ] `base`/`relief`/`extra` 為 1176×1440；`thumb` 為 360×441；`back` 為 1256×2000
- [ ] `relief`/`extra` 含 alpha 通道；`base`/`thumb` 無 alpha
- [ ] 單檔大小在上限內
- [ ] 路徑中的 `v{n}` 與 `assetVersion` 一致；舊版本資料夾仍保留
- [ ] 若有對應內容檔：卡號存在、`rarity` 完整度（`--strict`）、`sceneSnapshot` 與內容一致、Legendary 有 `motion`
- [ ] `motion.layers` 的 `target` 都指得到實際圖層；`preset` 與數值在範圍內

人工檢查（無法自動）：對位、補底、去背邊緣、安全邊、色調一致、畫面無文字。

---

## 12. 待確認事項（Codex 回覆後可能發 v02）

1. 去背浮出層能否穩定產出？若不行，先用 `clip` 多邊形方案（暫代圖即是這樣做的；`clip` 最多 64 點，建議 ≤ 60）。
2. 影片動畫與 `layers` 預設動作，Legendary 想採哪一種？（建議以 `layers` 為主，個別英雄卡才用 `video`/`custom`）
3. 圖層 1176×1440 的生成成本是否可接受？若需調整尺寸，請於 manifest `canvas` 欄位說明，並通知 Claude Code（比例 0.8167 不變即可）。
4. 是否需要每張不同的卡背？（本期預設共用一張；注意卡背外圈同時是正面金框，若每張不同，金框也會不同。）
5. **卡背＋金框**是全套最先要定案的一張美術（所有卡都會用），請 Codex 優先交 `back.webp` 的第一版，Claude Code 會立即用預覽確認金框效果。

— 完
