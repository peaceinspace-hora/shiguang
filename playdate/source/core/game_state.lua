-- GameState：全域即時數值與日夜因果 Flags（規格書第 4 節）
-- 所有模組都透過這個全域表讀寫狀態；新遊戲或重來時呼叫 GameState.reset()。

GameState = {}

local DEFAULTS <const> = {
    -- 即時數值
    window_open = 0,         -- 0 ~ 100
    car_temp = 24,           -- 白天限定：20 ~ 45
    battery = 100,           -- 深夜限定：0 ~ 100（雨刷消耗）
    fog_level = 0,           -- 深夜限定：0 ~ 100（全關窗時緩慢上升）

    -- 日夜因果 Flags
    guard_friendly = false,
    delay_traffic = false,
    overheated = false,
    crank_stiff = false,
    knows_robber_tell = false,
    knows_rain_warning = false,
    left_mirror_clean = false,
    call_fog_penalty = 0,
    rules_heard_count = 0,

    -- 執行期狀態（不屬於劇情因果）
    current_view = "FRONT",  -- "FRONT" | "WINDOW" | "MIRROR"
    menu_open = false,       -- 對話／盤問選單是否開啟（開啟時停用視角切換）
}

function GameState.reset()
    for key, value in pairs(GameState) do
        if type(value) ~= "function" then
            GameState[key] = nil
        end
    end
    for key, value in pairs(DEFAULTS) do
        GameState[key] = value
    end
end

function GameState.clamp(value, low, high)
    if value < low then return low end
    if value > high then return high end
    return value
end

GameState.reset()
