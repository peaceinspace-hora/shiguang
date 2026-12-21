# Playdate 專案開發交接規格書（Claude Code 專用）

## 1. 專案總覽與協作分工
* **專案類型**：Playdate 1-bit 黑白像素互動敘事／心理博弈遊戲（手搖車窗核心機制）
* **目標平台**：Playdate（解析度 `400x240`、1-bit 純黑白、支援實體手搖把 Crank）
* **開發環境**：Playdate Lua SDK（`pdc` 編譯，Playdate Simulator 測試）
* **協作分工邊界**：
  * **Claude Code（本交接對象）**：負責全部 Lua 程式碼、狀態機、搖把物理手感、音效濾波、對話系統、隱藏關卡玩法、繁體中文字型子集化腳本，以及開發初期的**程式化佔位圖（Placeholder）**。
  * **Codex（美術協作）**：負責產出 `source/images/` 下的所有 1-bit 黑白 PNG 素材。程式端必須嚴格遵守「第 7 節：美術資源契約」，確保未來圖檔放入後可無縫替換。

---

## 2. 建議專案目錄結構
```text
project_root/
├── source/
│   ├── main.lua                 # 遊戲入口、主迴圈 (playdate.update)
│   ├── pdxinfo                  # Playdate 專案設定檔
│   ├── core/
│   │   ├── game_state.lua       # 全域變數與因果 Flags 管理
│   │   ├── scene_manager.lua    # 場景切換與狀態機
│   │   ├── crank_controller.lua # 手搖把物理、盲操作、生鏽卡頓邏輯
│   │   ├── audio_manager.lua    # 音效播放與 Low-pass 濾波器連動
│   │   └── ui_dialogue.lua      # 字幕清晰度渲染與盤問選單
│   ├── scenes/
│   │   ├── act1_day.lua         # 第一幕：白天出遊（6 個事件）
│   │   ├── act2_dusk.lua        # 第二幕：黃昏上山與拋錨（2 個事件）
│   │   ├── act3_night.lua       # 第三幕：深夜等待救援（核心博弈）
│   │   ├── act4_ending.lua      # 第四幕：普通結局與結算
│   │   ├── hidden_bike.lua      # 隱藏結局 1：腳踏車下山
│   │   ├── hidden_flashlight.lua# 隱藏結局 2：手搖手電筒夜行
│   │   └── hidden_radio_cable.lua # 隱藏結局 3：階段A無線電潛行 -> 階段B農用流籠
│   ├── data/
│   │   ├── visitors.lua         # 第三幕 5 組訪客資料庫與對話腳本
│   │   └── events_text.lua      # 全劇本繁體中文台詞（供字型子集化腳本讀取）
│   ├── images/                  # Codex 產出之 1-bit PNG 素材（初期由程式繪製 Placeholder）
│   ├── sounds/                  # .wav / .pda 音效與語音檔
│   └── fonts/                   # 子集化後的繁體中文 .fnt 點陣字型
└── tools/
    └── subset_font.py           # 掃描 source/data/*.lua 產出中文字型子集之工具
```

## 3. 核心操作與系統規格

### 3.1 三視角系統（`current_view`）
僅在「非對話選單狀態」下生效：
* `FRONT`（預設）：面向前擋風玻璃、儀表板、收音機。
* `WINDOW`：按 `Left` 切換至左側車窗；按 `Right` 返回 `FRONT`。
* `MIRROR`：長按 `Up` 切換至車內後照鏡特寫；放開 `Up` 自動返回 `FRONT`。

### 3.2 手搖把物理（`crank_controller.lua`）
* `window_open`：數值 `0.0`（全關）至 `100.0`（全開）。
* 轉動靈敏度：預設轉滿 `720°`（2 圈）完成 `0 -> 100`。順時針搖下（數值增加）、逆時針搖上（數值減少）。
* 盲操作（Blind Crank）：在 `FRONT` 或 `MIRROR` 視角下仍允許轉動手搖把，同步更新 `window_open` 並播放機械齒輪音效。
* 生鏽卡頓機制（`crank_stiff == true`）：
  * 當車窗轉動經過特定區間（如 `40%` 或 `70%`）時有機率觸發卡住（`is_jammed = true`）。
  * 觸發時播放卡榫聲＋畫面微震動（Screen Shake），正向轉動無效；玩家必須反向轉動累積滿 `30°` 才能解除卡頓。

### 3.3 按鍵配置（A / B 鍵）
* **A 鍵**：萬用情境互動（依當前場景與視角判定：揮手、感應卡片、搭話、深夜擦拭側窗霧氣、開小縫時開啟盤問選單、遞鑰匙／接物資）。
* **B 鍵**：
  * 第三幕深夜：點按一次＝刷一次前後雨刷（消耗固定電量，例如 `battery -= 8`，短暫清除前後擋風玻璃雨幕）。
  * 對話選單開啟時：關閉選單。
* **對話選單控制與緊急逃生優先權**：
  * 選單開啟時：`Up / Down` 移動游標、`A` 確認提問、`B` 收起選單。
  * **強制中斷規則**：無論對話或選單是否開啟，只要玩家將手搖把關至 `window_open <= 2`，系統必須立刻強制關閉選單並中斷對話，隔絕窗外。

### 3.4 聲音與字幕連動
* **音訊濾波**：將外部環境音與語音通道掛載 `playdate.sound.twopolefilter`（Low-pass），Cutoff 頻率隨 `window_open`（`0 ~ 100`）線性插值，實現「關窗悶音 ↔ 開窗清晰」。
* **字幕清晰度**：
  * `window_open < 15`：字串隨機替換部分字元為 `…` 或雜訊符號（例：`「……編號……7…2……」`）。
  * `window_open >= 15`：顯示完整清晰台詞。

## 4. 全域狀態與因果變數（`GameState`）
```lua
GameState = {
    -- 即時數值
    window_open = 0,         -- 0 ~ 100
    car_temp = 24,           -- 白天限定：20 ~ 45
    battery = 100,           -- 深夜限定：0 ~ 100（雨刷消耗）
    fog_level = 0,           -- 深夜限定：0 ~ 100（全關窗時緩慢上升）

    -- 日夜因果 Flags
    guard_friendly = false,     -- Act1 #1：有跟社區警衛揮手（真救援多一句安心暗號）
    delay_traffic = false,      -- Act1 #2：未及時關窗被攔車 -> 觸發塞車吸廢氣、深夜雨勢加重
    overheated = false,         -- Act1 #3：降溫失敗 -> 深夜起霧速度加快
    crank_stiff = false,        -- Act1 #4：感應卡片超時撿卡撞門 -> 深夜觸發手搖把生鏽卡頓
    knows_robber_tell = false,  -- Act1 #5：加油站搭話 -> 得知強盜假裝落單登山客之破綻
    knows_rain_warning = false, -- Act1 #6：聽完廣播 -> 獲得大雨與雨刷提示
    left_mirror_clean = false,  -- Act2 #1：擦拭左後照鏡 -> false 時深夜左後照鏡全程模糊
    call_fog_penalty = 0,       -- Act2 #2：舉手機淋雨進水量 -> 轉為 Act3 初始 fog_level
    rules_heard_count = 0       -- Act2 #2：通話中斷前聽到的救援辨識條件數（0 ~ 3）
}
```

## 5. 四幕劇流程與事件邏輯

### 第一幕：白天・公路出遊（`act1_day.lua`）
1. **社區停車場出口**：開窗（`> 50%`）按 A 鍵跟警衛揮手 → `guard_friendly = true`。
2. **行車突發與攔車爭論**：限時關窗失敗 → 觸發後車攔車爭論，設定 `delay_traffic = true`，並接著觸發「塞車陣急關窗防廢氣（無法散熱）」事件。
3. **開窗降溫**：`car_temp` 上升需開窗降溫，並閃避路邊突發狀況；失敗則 `overheated = true`。
4. **停車場／收費站感應卡片**：限時內將 `window_open` 停在 `40% ~ 60%` 按 A 鍵感應；超時觸發掉卡開門撿拾事件 → `crank_stiff = true`。
5. **加油站員工搭話**：開窗聽完對話 → `knows_robber_tell = true`（得知山區強盜會假裝落單登山客、實為兩人組且藏工具）。
6. **山路廣播**：收聽晚間豪大雨預告 → `knows_rain_warning = true`。

### 第二幕：黃昏・上山與拋錨（`act2_dusk.lua`）
1. **山路大雨擦鏡**：切換至 `WINDOW` 視角，搖下車窗按 A 鍵擦拭左後照鏡 → `left_mirror_clean = true`。
2. **引擎熄火求救**：引擎故障無法發動（電瓶有殘餘電力）。需搖下車窗舉高手機搜尋訊號撥打道路救援；通話期間雨水持續噴入累積 `call_fog_penalty`。玩家若為防進水提早關窗將導致斷訊（減少 `rules_heard_count`）。通話結束後進入深夜。

### 第三幕：深夜・等待救援（`act3_night.lua`）
* **開窗安全區間**：
  * `0%`：安全，但隔音悶、字幕殘缺，且 `fog_level` 緩慢上升。
  * `15% ~ 35%`：安全警戒區，字幕清晰，可按 A 鍵開啟盤問選單（2～3 個問題）。
  * `> 50%`：危險區，敵意訪客直接發動襲擊（觸發對應隱藏結局）。
  * `100%`：僅限「真道路救援」按 A 鍵遞出車鑰匙通關。
* **出場順序演算法（半隨機）**：
  * 第 1 位固定：`visitor_robber`（迷路登山客／強盜偽裝）。
  * 第 2～5 位洗牌：`visitor_fake_tow`、`visitor_anomaly`、`visitor_trucker`、`visitor_real_tow`。
  * **保底約束**：確保 `visitor_real_tow` 的索引位置必在 `3 ~ 5` 之間。
* **5 組訪客規格（`visitors.lua`）**：
  1. **`visitor_robber`（假登山客強盜）**：開小縫可見袖口金屬反光（`knows_robber_tell`）；若 `left_mirror_clean == true`，左後照鏡可見車尾蹲著第二人。失敗（`> 50%`）→ `hidden_bike.lua`。
  2. **`visitor_fake_tow`（冒牌救援）**：看 `MIRROR`＋刷後雨刷無拖吊車閃燈；盤問時工單編號報錯；戳破後暴躁猛拍玻璃。失敗（`> 50%`）→ `hidden_radio_cable.lua`。
  3. **`visitor_anomaly`（靈異異常）**：收音機雜訊；刷前雨刷見前擋人影、再刷消失，隨後側窗刮玻璃＋扭曲白天音效。需維持 `window_open == 0` 且不刷雨刷撐過 10 秒。失敗（`> 0%` 過久或 `> 50%`）→ `hidden_flashlight.lua`。
  4. **`visitor_trucker`（熱心貨車司機）**：雙黃燈正常、無埋伏。開至 `30%` 按 A 鍵領取抹布＋應急電源（`fog_level = 0`, `battery += 30`）；不理會則安全離開。
  5. **`visitor_real_tow`（真道路救援）**：後照鏡有閃燈拖吊車、左鏡無埋伏、編號與車牌全對；若 `guard_friendly == true` 會報出警衛朋友暗號。搖至 `100%` 按 A 鍵遞鑰匙 → `act4_ending.lua`。

## 6. 第四幕與三大隱藏逃生關卡
* **普通結局（`act4_ending.lua`）**：黎明雨停、老車在拖吊車上，最後一次搖下車窗吹風，顯示 Credits。
* **隱藏結局 1（`hidden_bike.lua` — 單車下山）**：
  * 搖把＝腳踏車踏板（轉速＝車速）。
  * 遇急彎提示需減速（過快摔車重試）；遇野獸追逐需加速拉開距離；抵達山下通關。
* **隱藏結局 2（`hidden_flashlight.lua` — 手搖手電筒夜行）**：
  * 搖把＝手電筒發電（持續轉動維持可視半徑，不轉則視野縮黑）。
  * 配合 D-Pad（左／右）閃避路面坑洞，撐到抵達下一戶人家通關。
* **隱藏結局 3（`hidden_radio_cable.lua` — 兩段式逃生）**：
  * **階段 A（潛行發報）**：搖把＝無線電發電（充能至 `100%` 獲救）。轉動會產生噪音條；冒牌司機手電筒光束掃描時必須完全停手，否則被發現 → 無縫轉入階段 B。
  * **階段 B（農用流籠拉鋸）**：搖把＝鋼索絞盤。對方會施加反向拉力，畫面顯示「張力條」——轉太慢會被拉回起點、轉太猛張力爆表斷裂；維持在安全張力區間拉至終點即逃脫。

## 7. 美術資源契約（與 Codex 協作介面）
所有圖檔統一為 **1-bit 黑白 PNG（含透明通道）**，基準解析度 `400x240`。程式端請實作 `AssetLoader`，若 `source/images/<name>.png` 不存在，自動繪製標有檔名的線框 Placeholder 供測試。

**畫面圖層繪製順序（由底至頂，Z-Index）**：
1. `bg_<act>_<view>.png`（遠景：公路、山路、車尾夜色）
2. `char_<visitor_id>_<state>.png`（窗外角色、車輛閃燈、異常人影）
3. `fx_rain_frame_<1-3>.png` / `fx_fog_overlay.png`（雨滴動畫、霧氣網點層）
4. `glass_window_mask.png`（隨 `window_open` 垂直位移 `y` 的車窗玻璃反光與水滴層）
5. `fg_car_interior_<view>.png`（車門內裝、方向盤、後照鏡外框遮罩）
6. `ui_crank_icon.png` / 系統繪製之字幕框與數值條

> 實作補充：精確的座標、尺寸與檔名規則以 `source/core/asset_contract.lua` 為準（車窗挖空區 `WINDOW_RECT`、玻璃位移量 `GLASS_TRAVEL` 等），交給 Codex 時請附上該檔。

## 8. 建議開發里程碑（給 Claude Code 的執行順序）
1. **Milestone 1（核心原型）**：建立 `GameState`、三視角切換（`FRONT/WINDOW/MIRROR`）、`crank_controller`（含盲轉與生鏽卡頓）、Placeholder 分層渲染。
2. **Milestone 2（Act 3 核心循環）**：實作雨刷電量、起霧、字幕雜訊連動、盤問選單＋關窗強制中斷，以及 5 組訪客半隨機邏輯。
3. **Milestone 3（Act 1 & Act 2）**：實作白天 6 事件與黃昏 2 事件，串接所有 `GameState` Flags 至 Act 3。
4. **Milestone 4（三大隱藏關卡 & 結局）**：實作腳踏車、手搖手電筒、無線電潛行→農用流籠兩段式逃生與普通結局。
5. **Milestone 5（中文字型與音效管線）**：撰寫 `tools/subset_font.py` 產出繁體中文點陣字型，並串接 `fileplayer` 串流音檔與 Low-pass 濾波器。
