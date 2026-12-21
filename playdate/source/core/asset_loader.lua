-- AssetLoader：讀 source/images/<name>.png；找不到就畫一張標有檔名的佔位圖。
-- 佔位圖的形狀刻意貼近 AssetContract 的區域，讓還沒有美術時也能測手感。

local gfx <const> = playdate.graphics

AssetLoader = {
    SHOW_LABELS = true,
}

local cache = {}
local placeholders = {}

-- 1-bit 圖樣：pattern（1＝白）＋ 可選 alpha mask（1＝不透明）
local PATTERN_GRAY <const> = { 0xAA, 0x55, 0xAA, 0x55, 0xAA, 0x55, 0xAA, 0x55 }
local PATTERN_DARK <const> = { 0x88, 0x00, 0x22, 0x00, 0x88, 0x00, 0x22, 0x00 }
local DOTS_SPARSE <const> = {
    0x7F, 0xFF, 0xF7, 0xFF, 0x7F, 0xFF, 0xF7, 0xFF,
    0x80, 0x00, 0x08, 0x00, 0x80, 0x00, 0x08, 0x00,
}
local DOTS_DENSE <const> = {
    0x77, 0xDD, 0x77, 0xDD, 0x77, 0xDD, 0x77, 0xDD,
    0x88, 0x22, 0x88, 0x22, 0x88, 0x22, 0x88, 0x22,
}

-- 不碰 math.random，以免影響遊戲邏輯的亂數序列
local function lcg(seed)
    local s = seed
    return function(n)
        s = (s * 1103515245 + 12345) % 2147483648
        return s % n
    end
end

local function label(text, x, y)
    if not AssetLoader.SHOW_LABELS then return end
    local escaped = text:gsub("_", "__"):gsub("%*", "**")
    local w, h = gfx.getTextSize(escaped)
    gfx.setColor(gfx.kColorWhite)
    gfx.fillRect(x - 2, y - 1, w + 4, h + 2)
    gfx.setColor(gfx.kColorBlack)
    gfx.drawRect(x - 2, y - 1, w + 4, h + 2)
    gfx.drawText(escaped, x, y)
end

local function labelRow(row)
    local r = AssetContract.WINDOW_RECT
    return r.x + 4, r.y + 4 + row * 16
end

local function punch(rect)
    gfx.setColor(gfx.kColorClear)
    gfx.fillRect(rect.x, rect.y, rect.w, rect.h)
end

local painters = {}

painters.bg = function(name, w, h)
    gfx.setColor(gfx.kColorWhite)
    gfx.fillRect(0, 0, w, h)
    gfx.setPattern(DOTS_SPARSE)
    gfx.fillRect(0, 0, w, h)
    gfx.setColor(gfx.kColorBlack)
    gfx.setLineWidth(2)
    gfx.drawLine(0, 120, w, 120)                -- 地平線
    gfx.drawLine(w / 2 - 20, 120, 40, h)       -- 路面透視線
    gfx.drawLine(w / 2 + 20, 120, w - 40, h)
    gfx.setLineWidth(1)
    label(name, labelRow(0))
end

painters.char = function(name, w, h)
    local r = AssetContract.WINDOW_RECT
    local cx = r.x + r.w * 0.65
    gfx.setColor(gfx.kColorWhite)
    gfx.fillCircleAtPoint(cx, r.y + 46, 18)
    gfx.fillRect(cx - 28, r.y + 66, 56, r.h)
    gfx.setColor(gfx.kColorBlack)
    gfx.setLineWidth(2)
    gfx.drawCircleAtPoint(cx, r.y + 46, 18)
    gfx.drawRect(cx - 28, r.y + 66, 56, r.h)
    gfx.setLineWidth(1)
    label(name, labelRow(1))
end

painters.rain = function(name, w, h)
    local frame = tonumber(name:match("(%d+)$")) or 1
    local rand = lcg(frame * 7919)
    gfx.setColor(gfx.kColorBlack)
    for _ = 1, 90 do
        local x, y = rand(w), rand(h)
        gfx.drawLine(x, y, x - 2, y + 6)
    end
    label(name, labelRow(2))
end

painters.fog = function(name, w, h)
    gfx.setPattern(DOTS_DENSE)
    gfx.fillRect(0, 0, w, h)
    local x, y = labelRow(2)
    label(name, x + 150, y)
end

painters.glass = function(name, w, h)
    local r = AssetContract.WINDOW_RECT
    gfx.setPattern(DOTS_SPARSE)
    gfx.fillRect(r.x, r.y, r.w, r.h)
    gfx.setColor(gfx.kColorBlack)
    gfx.setLineWidth(3)
    gfx.drawLine(r.x, r.y, r.x + r.w, r.y)    -- 玻璃上緣
    gfx.setLineWidth(2)
    gfx.drawLine(r.x + 40, r.y + r.h, r.x + 120, r.y + 8)   -- 反光
    gfx.drawLine(r.x + 64, r.y + r.h, r.x + 144, r.y + 8)
    gfx.setLineWidth(1)
    label(name, labelRow(3))
end

painters.fg_window = function(name, w, h)
    local r = AssetContract.WINDOW_RECT
    gfx.setPattern(PATTERN_GRAY)
    gfx.fillRect(0, 0, w, h)
    punch(r)
    gfx.setColor(gfx.kColorBlack)
    gfx.setLineWidth(6)
    gfx.drawRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6)
    gfx.setLineWidth(1)
    gfx.setColor(gfx.kColorWhite)
    gfx.fillRoundRect(r.x + 20, r.y + r.h + 22, 90, 26, 6)  -- 車門把手
    gfx.setColor(gfx.kColorBlack)
    gfx.drawRoundRect(r.x + 20, r.y + r.h + 22, 90, 26, 6)
    label(name, 6, h - 20)
end

painters.fg_front = function(name, w, h)
    local r = AssetContract.WINDSHIELD_RECT
    gfx.setPattern(PATTERN_DARK)
    gfx.fillRect(0, 0, w, h)
    punch(r)
    gfx.setColor(gfx.kColorBlack)
    gfx.fillPolygon(0, r.y, 40, r.y, 0, r.y + r.h)             -- 左 A 柱
    gfx.fillPolygon(w, r.y, w - 40, r.y, w, r.y + r.h)         -- 右 A 柱
    gfx.setLineWidth(8)
    gfx.drawCircleAtPoint(170, h + 40, 110)                    -- 方向盤
    gfx.setLineWidth(1)
    gfx.setColor(gfx.kColorWhite)
    gfx.fillRect(290, 180, 70, 30)
    gfx.setColor(gfx.kColorBlack)
    gfx.drawRect(290, 180, 70, 30)
    gfx.drawText("RADIO", 302, 188)
    label(name, 6, h - 20)
end

painters.fg_mirror = function(name, w, h)
    local r = AssetContract.MIRROR_RECT
    gfx.setPattern(PATTERN_DARK)
    gfx.fillRect(0, 0, w, h)
    gfx.setColor(gfx.kColorClear)
    gfx.fillRoundRect(r.x, r.y, r.w, r.h, 14)
    gfx.setColor(gfx.kColorBlack)
    gfx.setLineWidth(5)
    gfx.drawRoundRect(r.x, r.y, r.w, r.h, 14)
    gfx.setLineWidth(1)
    label(name, 6, h - 20)
end

painters.crank = function(name, w, h)
    local c = w / 2
    gfx.setColor(gfx.kColorWhite)
    gfx.fillCircleAtPoint(c, c, c - 1)
    gfx.setColor(gfx.kColorBlack)
    gfx.setLineWidth(2)
    gfx.drawCircleAtPoint(c, c, c - 2)
    gfx.drawLine(c, c, c, 4)
    gfx.setLineWidth(1)
    gfx.fillCircleAtPoint(c, 6, 4)
end

painters.unknown = function(name, w, h)
    gfx.setColor(gfx.kColorBlack)
    gfx.drawRect(0, 0, w, h)
    gfx.drawLine(0, 0, w, h)
    gfx.drawLine(w, 0, 0, h)
    label(name, 6, 6)
end

local function painterFor(name)
    if name:find("^bg_") then return painters.bg end
    if name:find("^char_") then return painters.char end
    if name:find("^fx_rain_frame_") then return painters.rain end
    if name == AssetContract.FOG then return painters.fog end
    if name == AssetContract.GLASS then return painters.glass end
    if name == "fg_car_interior_window" then return painters.fg_window end
    if name == "fg_car_interior_front" then return painters.fg_front end
    if name == "fg_car_interior_mirror" then return painters.fg_mirror end
    if name == AssetContract.CRANK_ICON then return painters.crank end
    return painters.unknown
end

local function makePlaceholder(name)
    local w, h = AssetContract.sizeOf(name)
    local image = gfx.image.new(w, h, gfx.kColorClear)
    gfx.pushContext(image)
    painterFor(name)(name, w, h)
    gfx.popContext()
    return image
end

function AssetLoader.get(name)
    local image = cache[name]
    if image then return image end
    image = gfx.image.new("images/" .. name)
    if image == nil then
        image = makePlaceholder(name)
        placeholders[name] = true
        print("[AssetLoader] placeholder: " .. name)
    end
    cache[name] = image
    return image
end

function AssetLoader.isPlaceholder(name)
    return placeholders[name] == true
end

-- 換圖後（例如模擬器熱重載）清掉快取
function AssetLoader.clear()
    cache = {}
    placeholders = {}
end
