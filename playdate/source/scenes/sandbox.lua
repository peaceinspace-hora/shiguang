-- SandboxScene：Milestone 1 測試場
-- 用來調手感：三視角、盲轉、生鏽卡頓、分層佔位圖。之後的正式幕次會沿用同一套模組。
--
-- 系統選單（Menu 鍵）：
--   rusty crank  開關生鏽卡頓（crank_stiff）
--   rain         開關雨滴層
--   reset        重置場景
-- 臨時規則（只為了測霧氣圖層）：全關窗時霧氣慢慢上升、開窗 15% 以上消散；
--   WINDOW 視角按 A 擦霧。

SandboxScene = {
    act = "act3",
    visitor = "visitor_robber",
    FOG_RISE_PER_SEC = 4,
    FOG_CLEAR_PER_SEC = 12,
    WIPE_AMOUNT = 25,
}

local function setupMenu(scene)
    local menu = playdate.getSystemMenu()
    menu:removeAllMenuItems()
    menu:addCheckmarkMenuItem("rusty crank", GameState.crank_stiff, function(on)
        GameState.crank_stiff = on
        CrankController.reset()
    end)
    menu:addCheckmarkMenuItem("rain", scene.rain, function(on)
        scene.rain = on
    end)
    menu:addMenuItem("reset", function()
        SceneManager.switch(SandboxScene)
    end)
end

function SandboxScene:enter()
    GameState.reset()
    CrankController.reset()
    ViewController.reset()
    self.frame = 0
    self.rain = true

    CrankController.onTick = AudioManager.gearTick
    CrankController.onJam = function()
        AudioManager.jamClunk()
        Renderer.shake(CrankController.SHAKE_FRAMES)
    end
    CrankController.onUnjam = AudioManager.unjamClick
    CrankController.onBlocked = function()
        AudioManager.blockedRattle()
        Renderer.shake(2)
    end
    ViewController.onChange = AudioManager.viewSwitch

    setupMenu(self)
end

function SandboxScene:leave()
    playdate.getSystemMenu():removeAllMenuItems()
end

function SandboxScene:update(dt)
    ViewController.update(dt)
    CrankController.update()

    if GameState.window_open <= 0 then
        GameState.fog_level = GameState.clamp(GameState.fog_level + self.FOG_RISE_PER_SEC * dt, 0, 100)
    elseif GameState.window_open >= 15 then
        GameState.fog_level = GameState.clamp(GameState.fog_level - self.FOG_CLEAR_PER_SEC * dt, 0, 100)
    end
    if GameState.current_view == "WINDOW" and playdate.buttonJustPressed(playdate.kButtonA) then
        GameState.fog_level = GameState.clamp(GameState.fog_level - self.WIPE_AMOUNT, 0, 100)
    end

    self.frame = self.frame + 1

    local hud
    if playdate.isCrankDocked() then
        hud = "Undock the crank"
    else
        hud = string.format("%s  win %d%%  fog %d  %s",
            GameState.current_view,
            math.floor(GameState.window_open + 0.5),
            math.floor(GameState.fog_level),
            GameState.crank_stiff and "RUSTY" or "")
    end

    Renderer.draw({
        act = self.act,
        visitor = self.visitor,
        visitor_state = "idle",
        rain = self.rain,
        frame = self.frame,
        hud = hud,
    })
end
