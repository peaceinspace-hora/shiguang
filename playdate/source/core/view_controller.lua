-- ViewController：三視角切換（規格書 3.1）
--   FRONT --Left--> WINDOW --Right--> FRONT
--   長按 Up（任何視角）→ MIRROR；放開 Up → FRONT
-- 對話選單開啟時（GameState.menu_open）完全不處理，方向鍵交給選單。

ViewController = {
    MIRROR_HOLD_SECONDS = 0.15,  -- 短按 Up 不切換，避免誤觸
    onChange = nil,              -- function(newView, oldView)
}

local up_held = 0

local function setView(view)
    local old = GameState.current_view
    if old == view then return end
    GameState.current_view = view
    if ViewController.onChange then ViewController.onChange(view, old) end
end

function ViewController.reset()
    up_held = 0
    setView("FRONT")
end

function ViewController.update(dt)
    if GameState.menu_open then
        up_held = 0
        return
    end

    if playdate.buttonIsPressed(playdate.kButtonUp) then
        up_held = up_held + dt
        if up_held >= ViewController.MIRROR_HOLD_SECONDS then
            setView("MIRROR")
        end
        return
    end

    up_held = 0
    if GameState.current_view == "MIRROR" then
        setView("FRONT")
        return
    end

    if GameState.current_view == "FRONT" and playdate.buttonJustPressed(playdate.kButtonLeft) then
        setView("WINDOW")
    elseif GameState.current_view == "WINDOW" and playdate.buttonJustPressed(playdate.kButtonRight) then
        setView("FRONT")
    end
end
