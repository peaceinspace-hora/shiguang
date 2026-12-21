-- AssetContract：程式 ↔ 美術（Codex）的介面契約（規格書第 7 節）
-- 這個檔案是座標與檔名的唯一依據。美術出圖時請照這裡的尺寸與區域，
-- 放進 source/images/<name>.png 後就會自動取代佔位圖，不必改程式。
--
-- 所有圖：1-bit 黑白 PNG，透明處用 alpha。未特別註明者皆為 400x240、繪製於 (0, 0)。
--
-- 圖層（由底至頂）：
--   1 bg_<act>_<view>          遠景，不透明
--   2 char_<visitor>_<state>   窗外角色，透明底（目前只在 WINDOW 視角繪製）
--   3 fx_rain_frame_<1..3>     雨滴動畫，透明底，每 RAIN_FRAME_TICKS 幀換一張
--     fx_fog_overlay           霧氣網點層，透明底；程式依 fog_level 做 dither 淡入
--   4 glass_window_mask        車窗玻璃，透明底；只在 WINDOW 視角繪製，
--                              裁切在 WINDOW_RECT 內，並依 window_open 往下位移
--                              y = GLASS_TRAVEL * window_open / 100
--                              玻璃上緣請畫在 y = WINDOW_RECT.y（降下時會看到上緣跟著移動）
--   5 fg_car_interior_<view>   車內前景，WINDOW_RECT / MIRROR_RECT 等區域必須透明
--   6 ui_crank_icon            32x32，程式會依搖把角度旋轉
--
-- <act>：act1 act2 act3 act4（隱藏關卡另定）
-- <view>：front window mirror（小寫）

AssetContract = {
    SCREEN_W = 400,
    SCREEN_H = 240,

    -- WINDOW 視角：左側車窗的可視（挖空）區域
    WINDOW_RECT = { x = 60, y = 24, w = 300, h = 136 },
    -- 玻璃在 window_open = 100 時往下位移的像素（= 完全收進車門）
    GLASS_TRAVEL = 136,

    -- MIRROR 視角：後照鏡鏡面區域（fg_car_interior_mirror 在此必須透明）
    MIRROR_RECT = { x = 60, y = 40, w = 280, h = 120 },

    -- FRONT 視角：前擋風玻璃區域（fg_car_interior_front 在此必須透明）
    WINDSHIELD_RECT = { x = 0, y = 16, w = 400, h = 150 },

    RAIN_FRAMES = 3,
    RAIN_FRAME_TICKS = 3,

    SIZES = {
        ui_crank_icon = { 32, 32 },
    },
}

function AssetContract.sizeOf(name)
    local size = AssetContract.SIZES[name]
    if size then return size[1], size[2] end
    return AssetContract.SCREEN_W, AssetContract.SCREEN_H
end

function AssetContract.bg(act, view) return "bg_" .. act .. "_" .. string.lower(view) end
function AssetContract.char(visitor, state) return "char_" .. visitor .. "_" .. state end
function AssetContract.rain(frame) return "fx_rain_frame_" .. frame end
AssetContract.FOG = "fx_fog_overlay"
AssetContract.GLASS = "glass_window_mask"
function AssetContract.fg(view) return "fg_car_interior_" .. string.lower(view) end
AssetContract.CRANK_ICON = "ui_crank_icon"
