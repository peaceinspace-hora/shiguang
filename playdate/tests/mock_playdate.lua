-- 最小的 playdate API 替身：讓核心邏輯可以在一般 Lua 5.4 上跑測試。
-- 繪圖與音效一律變成無作用的 stub；輸入由測試直接設定。

local function stub()
    local s = {}
    return setmetatable(s, {
        __index = function() return function() return stub() end end,
        __call = function() return stub() end,
    })
end

Mock = {
    crank_queue = {},
    docked = false,
    pressed = {},
    just_pressed = {},
    now_ms = 0,
    offset = { 0, 0 },
}

local gfx = setmetatable({
    image = {
        kDitherTypeBayer8x8 = 1,
        new = function(a)
            if type(a) == "string" then return nil end  -- 沒有任何 PNG → 走佔位圖
            return stub()
        end,
    },
    getTextSize = function(text) return #text * 8, 14 end,
}, { __index = function() return function() end end })

playdate = {
    graphics = gfx,
    sound = setmetatable({ synth = { new = function() return stub() end } },
        { __index = function() return 0 end }),
    display = {
        setRefreshRate = function() end,
        setOffset = function(x, y) Mock.offset = { x, y } end,
    },
    kButtonUp = "up", kButtonDown = "down", kButtonLeft = "left",
    kButtonRight = "right", kButtonA = "a", kButtonB = "b",
    isCrankDocked = function() return Mock.docked end,
    getCrankChange = function()
        local v = table.remove(Mock.crank_queue, 1) or 0
        return v, v
    end,
    getCrankPosition = function() return 0 end,
    buttonIsPressed = function(b) return Mock.pressed[b] == true end,
    buttonJustPressed = function(b) return Mock.just_pressed[b] == true end,
    getCurrentTimeMilliseconds = function() return Mock.now_ms end,
    getSecondsSinceEpoch = function() return 0 end,
    getSystemMenu = function() return stub() end,
}

function import(path)
    if path:find("^CoreLibs/") then return end
    dofile(SOURCE_DIR .. "/" .. path .. ".lua")
end
