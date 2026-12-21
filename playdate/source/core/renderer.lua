-- Renderer：依規格書第 7 節的圖層順序繪製一幀
--   ctx = {
--     act = "act3",              -- 決定 bg_<act>_<view>
--     visitor = "visitor_robber", visitor_state = "idle",  -- 可為 nil
--     rain = true, frame = <整數>,
--     hud = "debug 文字",          -- 可為 nil
--   }

local gfx <const> = playdate.graphics

Renderer = {}

local shake_frames = 0
local shaking = false

function Renderer.shake(frames)
    if frames > shake_frames then shake_frames = frames end
end

local function applyShake()
    if shake_frames > 0 then
        shake_frames = shake_frames - 1
        playdate.display.setOffset(math.random(-3, 3), math.random(-2, 2))
        shaking = true
    elseif shaking then
        playdate.display.setOffset(0, 0)
        shaking = false
    end
end

local function drawCrankUI()
    local A = AssetContract
    local x, top, height = 378, 44, 150

    -- 搖把圖示：跟著實體搖把角度轉
    local icon = AssetLoader.get(A.CRANK_ICON)
    icon:drawRotated(x + 8, 22, playdate.getCrankPosition())

    -- 開度條：填滿高度＝ window_open
    gfx.setColor(gfx.kColorWhite)
    gfx.fillRect(x, top, 16, height)
    gfx.setColor(gfx.kColorBlack)
    gfx.drawRect(x, top, 16, height)
    local filled = math.floor(height * GameState.window_open / 100 + 0.5)
    gfx.fillRect(x + 3, top + 3, 10, math.max(0, filled - 6))

    if CrankController.isJammed() then
        local text = "JAM"
        gfx.setColor(gfx.kColorBlack)
        gfx.fillRect(x - 14, top + height + 6, 44, 30)
        gfx.setImageDrawMode(gfx.kDrawModeFillWhite)
        gfx.drawText(text, x - 8, top + height + 8)
        gfx.setImageDrawMode(gfx.kDrawModeCopy)
        gfx.setColor(gfx.kColorWhite)
        gfx.fillRect(x - 10, top + height + 28, math.floor(36 * CrankController.unjamProgress()), 4)
    end
end

local function drawHud(text)
    if not text then return end
    local w, h = gfx.getTextSize(text)
    gfx.setColor(gfx.kColorWhite)
    gfx.fillRect(0, 240 - h - 4, w + 8, h + 4)
    gfx.setColor(gfx.kColorBlack)
    gfx.drawText(text, 4, 240 - h - 2)
end

function Renderer.draw(ctx)
    local A = AssetContract
    local view = GameState.current_view

    applyShake()
    gfx.clear(gfx.kColorWhite)

    -- 1 遠景
    AssetLoader.get(A.bg(ctx.act, view)):draw(0, 0)

    -- 2 窗外角色
    if ctx.visitor and view == "WINDOW" then
        AssetLoader.get(A.char(ctx.visitor, ctx.visitor_state or "idle")):draw(0, 0)
    end

    -- 3 雨與霧
    if ctx.rain then
        local frame = (ctx.frame // A.RAIN_FRAME_TICKS) % A.RAIN_FRAMES + 1
        AssetLoader.get(A.rain(frame)):draw(0, 0)
    end
    if GameState.fog_level > 0 then
        local alpha = GameState.clamp(GameState.fog_level / 100, 0, 1)
        AssetLoader.get(A.FOG):drawFaded(0, 0, alpha, gfx.image.kDitherTypeBayer8x8)
    end

    -- 4 車窗玻璃（只在側窗視角）
    if view == "WINDOW" then
        local r = A.WINDOW_RECT
        local offset = math.floor(A.GLASS_TRAVEL * GameState.window_open / 100 + 0.5)
        gfx.setClipRect(r.x, r.y, r.w, r.h)
        AssetLoader.get(A.GLASS):draw(0, offset)
        gfx.clearClipRect()
    end

    -- 5 車內前景
    AssetLoader.get(A.fg(view)):draw(0, 0)

    -- 6 UI
    drawCrankUI()
    drawHud(ctx.hud)
end
