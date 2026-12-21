-- SceneManager：最小場景狀態機
-- 場景是一個 table，可實作 enter(params)、leave()、update(dt)。
-- update 由場景自行負責繪圖（通常呼叫 Renderer.draw）。

SceneManager = { current = nil }

local last_ms = nil

function SceneManager.switch(scene, params)
    if SceneManager.current and SceneManager.current.leave then
        SceneManager.current:leave()
    end
    SceneManager.current = scene
    if scene.enter then scene:enter(params) end
end

function SceneManager.update()
    local now = playdate.getCurrentTimeMilliseconds()
    local dt = last_ms and (now - last_ms) / 1000 or 0
    last_ms = now
    if dt > 0.1 then dt = 0.1 end  -- 暫停選單回來時避免一次跳太多
    if SceneManager.current and SceneManager.current.update then
        SceneManager.current:update(dt)
    end
end
