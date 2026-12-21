-- CrankController：手搖把 → 車窗開度（規格書 3.2）
--   * 720° 轉滿 0 → 100；順時針（getCrankChange 正值）搖下＝數值增加。
--   * 盲操作：不論目前視角，轉動都會更新 window_open。
--   * 生鏽卡頓：crank_stiff 時，經過 JAM_POINTS 有機率卡住；
--     卡住時同方向轉動無效，必須反向累積 UNJAM_DEGREES 才解除。
--
-- 只有本模組可以呼叫 playdate.getCrankChange()（它回傳「距上次呼叫的變化量」，
-- 呼叫兩次會吃掉輸入）。其他系統若要讀轉動量，請用 CrankController.lastDegrees()。

CrankController = {
    DEGREES_FOR_FULL = 720,
    JAM_POINTS = { 40, 70 },
    JAM_CHANCE = 0.5,       -- 每次「經過」卡點時擲一次
    UNJAM_DEGREES = 30,
    REARM_DISTANCE = 5,     -- 離開卡點超過這個開度，該卡點才會再次參與擲骰
    TICK_DEGREES = 24,      -- 每轉這麼多度觸發一次齒輪音效
    SHAKE_FRAMES = 8,

    -- 事件回呼（可為 nil）：由場景或 AudioManager 掛上
    onTick = nil,           -- function(direction)
    onJam = nil,            -- function(point)
    onUnjam = nil,          -- function(point)
    onBlocked = nil,        -- function()  卡住時仍往前轉
}

local state = {}

function CrankController.reset()
    state.is_jammed = false
    state.jam_dir = 0
    state.jam_point = nil
    state.unjam_progress = 0
    state.disarmed = {}
    state.tick_accum = 0
    state.blocked_accum = 0
    state.last_degrees = 0
end

local function emit(callback, ...)
    if callback then callback(...) end
end

local function crosses(from, to, point)
    if to > from then return from < point and to >= point end
    if to < from then return from > point and to <= point end
    return false
end

function CrankController.isJammed()
    return state.is_jammed
end

-- 解除卡頓的進度 0 ~ 1（UI 用）
function CrankController.unjamProgress()
    if not state.is_jammed then return 0 end
    return math.min(1, state.unjam_progress / CrankController.UNJAM_DEGREES)
end

function CrankController.lastDegrees()
    return state.last_degrees
end

-- 每幀呼叫一次
function CrankController.update()
    local degrees = 0
    if not playdate.isCrankDocked() then
        degrees = playdate.getCrankChange()
    end
    CrankController.applyDegrees(degrees)
end

-- 拆出來方便測試，也讓過場動畫可以「代替玩家轉」
function CrankController.applyDegrees(degrees)
    state.last_degrees = degrees
    if degrees == 0 then return end
    local direction = degrees > 0 and 1 or -1
    local C = CrankController

    if state.is_jammed then
        if direction == state.jam_dir then
            state.blocked_accum = state.blocked_accum + math.abs(degrees)
            if state.blocked_accum >= C.TICK_DEGREES then
                state.blocked_accum = 0
                emit(C.onBlocked)
            end
            return
        end
        state.unjam_progress = state.unjam_progress + math.abs(degrees)
        if state.unjam_progress >= C.UNJAM_DEGREES then
            local point = state.jam_point
            state.is_jammed = false
            state.jam_dir = 0
            state.jam_point = nil
            state.unjam_progress = 0
            state.disarmed[point] = true
            emit(C.onUnjam, point)
        end
        return
    end

    local previous = GameState.window_open
    local target = GameState.clamp(previous + degrees * 100 / C.DEGREES_FOR_FULL, 0, 100)

    if GameState.crank_stiff then
        local points = C.JAM_POINTS
        local first, last, step = 1, #points, 1
        if direction < 0 then first, last, step = #points, 1, -1 end
        for i = first, last, step do
            local point = points[i]
            if not state.disarmed[point] and crosses(previous, target, point) then
                state.disarmed[point] = true
                if math.random() < C.JAM_CHANCE then
                    target = point
                    state.is_jammed = true
                    state.jam_dir = direction
                    state.jam_point = point
                    state.unjam_progress = 0
                    state.blocked_accum = 0
                    break
                end
            end
        end
    end

    for _, point in ipairs(C.JAM_POINTS) do
        if state.disarmed[point] and math.abs(target - point) > C.REARM_DISTANCE then
            state.disarmed[point] = nil
        end
    end

    if target ~= previous then
        GameState.window_open = target
        state.tick_accum = state.tick_accum + math.abs(degrees)
        if state.tick_accum >= C.TICK_DEGREES then
            state.tick_accum = state.tick_accum % C.TICK_DEGREES
            emit(C.onTick, direction)
        end
    end

    if state.is_jammed then
        emit(C.onJam, state.jam_point)
    end
end

CrankController.reset()
