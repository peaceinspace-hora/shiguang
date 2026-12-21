-- 執行：lua5.4 tests/test_core.lua（在 playdate/ 目錄下）
SOURCE_DIR = "source"
dofile("tests/mock_playdate.lua")
import "core/game_state"
import "core/asset_contract"
import "core/asset_loader"
import "core/crank_controller"
import "core/view_controller"
import "core/audio_manager"
import "core/renderer"
import "core/scene_manager"
import "scenes/sandbox"

local passed, failed = 0, 0
local function test(name, fn)
    GameState.reset()
    CrankController.reset()
    CrankController.onTick, CrankController.onJam, CrankController.onUnjam, CrankController.onBlocked = nil, nil, nil, nil
    ViewController.onChange = nil
    Mock.pressed, Mock.just_pressed, Mock.crank_queue = {}, {}, {}
    local ok, err = pcall(fn)
    if ok then passed = passed + 1; print("ok   " .. name)
    else failed = failed + 1; print("FAIL " .. name .. "\n     " .. tostring(err)) end
end
local function near(a, b, msg) assert(math.abs(a - b) < 1e-6, (msg or "") .. " expected " .. b .. ", got " .. a) end
local real_random = math.random
local function forceJam(yes) math.random = function(...) if select("#", ...) == 0 then return yes and 0 or 0.99 end return real_random(...) end end

test("720 degrees clockwise opens the window fully", function()
    CrankController.applyDegrees(360); near(GameState.window_open, 50)
    CrankController.applyDegrees(360); near(GameState.window_open, 100)
end)

test("window_open is clamped to 0..100", function()
    CrankController.applyDegrees(2000); near(GameState.window_open, 100)
    CrankController.applyDegrees(-5000); near(GameState.window_open, 0)
end)

test("counter-clockwise closes the window", function()
    GameState.window_open = 60
    CrankController.applyDegrees(-72); near(GameState.window_open, 50)
end)

test("blind crank works in every view and reads the crank only via update()", function()
    for _, view in ipairs({ "FRONT", "MIRROR", "WINDOW" }) do
        GameState.current_view = view
        GameState.window_open = 0
        Mock.crank_queue = { 72 }
        CrankController.update()
        near(GameState.window_open, 10, view)
    end
end)

test("docked crank does not move the window", function()
    Mock.docked = true
    Mock.crank_queue = { 360 }
    CrankController.update()
    Mock.docked = false
    near(GameState.window_open, 0)
end)

test("no jamming when crank_stiff is false", function()
    forceJam(true)
    CrankController.applyDegrees(720)
    math.random = real_random
    near(GameState.window_open, 100)
    assert(not CrankController.isJammed())
end)

test("stiff crank jams at 40, blocks forward, frees after 30 degrees back", function()
    GameState.crank_stiff = true
    local jams, unjams = 0, 0
    CrankController.onJam = function(p) jams = jams + 1; assert(p == 40) end
    CrankController.onUnjam = function() unjams = unjams + 1 end
    forceJam(true)
    CrankController.applyDegrees(360)          -- 0 -> 50 would pass 40
    near(GameState.window_open, 40, "stops at the jam point")
    assert(CrankController.isJammed())
    CrankController.applyDegrees(200)          -- forward ignored
    near(GameState.window_open, 40, "forward blocked")
    CrankController.applyDegrees(-20)
    assert(CrankController.isJammed(), "20 degrees back is not enough")
    near(GameState.window_open, 40, "reverse while jammed does not move glass")
    CrankController.applyDegrees(-10)
    assert(not CrankController.isJammed(), "30 degrees back frees it")
    CrankController.applyDegrees(72)           -- 40 -> 50, must not re-roll at 40
    near(GameState.window_open, 50)
    math.random = real_random
    assert(jams == 1 and unjams == 1, "jams=" .. jams .. " unjams=" .. unjams)
end)

test("a point re-arms only after moving away by REARM_DISTANCE", function()
    GameState.crank_stiff = true
    forceJam(false)
    CrankController.applyDegrees(7.2 * 41)     -- cross 40 without jamming -> 41
    forceJam(true)
    CrankController.applyDegrees(-7.2 * 2)     -- 41 -> 39, still within 5: no roll
    assert(not CrankController.isJammed(), "should not jam inside re-arm distance")
    CrankController.applyDegrees(-7.2 * 5)     -- 39 -> 34 (more than 5 away: re-armed)
    CrankController.applyDegrees(7.2 * 10)     -- 34 -> 44 crosses 40 again
    math.random = real_random
    assert(CrankController.isJammed(), "should jam after re-arming")
    near(GameState.window_open, 40)
end)

test("closing through 70 then 40 checks 70 first", function()
    GameState.crank_stiff = true
    GameState.window_open = 100
    local hit
    CrankController.onJam = function(p) hit = p end
    forceJam(true)
    CrankController.applyDegrees(-720)
    math.random = real_random
    assert(hit == 70, "expected jam at 70, got " .. tostring(hit))
end)

test("gear ticks fire while the glass moves", function()
    local ticks = 0
    CrankController.onTick = function() ticks = ticks + 1 end
    for _ = 1, 30 do CrankController.applyDegrees(4) end   -- 120 degrees
    assert(ticks == 5, "expected 5 ticks, got " .. ticks)
end)

test("views: Left -> WINDOW, Right -> FRONT, hold Up -> MIRROR, release -> FRONT", function()
    Mock.just_pressed = { left = true }; ViewController.update(1 / 30)
    assert(GameState.current_view == "WINDOW")
    Mock.just_pressed = { right = true }; ViewController.update(1 / 30)
    assert(GameState.current_view == "FRONT")
    Mock.just_pressed = {}
    Mock.pressed = { up = true }
    ViewController.update(0.1)
    assert(GameState.current_view == "FRONT", "short press does not switch")
    ViewController.update(0.1)
    assert(GameState.current_view == "MIRROR")
    Mock.pressed = {}
    ViewController.update(1 / 30)
    assert(GameState.current_view == "FRONT")
end)

test("views: Right in FRONT and Left in WINDOW do nothing", function()
    Mock.just_pressed = { right = true }; ViewController.update(1 / 30)
    assert(GameState.current_view == "FRONT")
    GameState.current_view = "WINDOW"
    Mock.just_pressed = { left = true }; ViewController.update(1 / 30)
    assert(GameState.current_view == "WINDOW")
end)

test("views are frozen while a dialogue menu is open", function()
    GameState.menu_open = true
    Mock.just_pressed = { left = true }; ViewController.update(1 / 30)
    Mock.pressed = { up = true }; ViewController.update(1)
    assert(GameState.current_view == "FRONT")
end)

test("asset names follow the contract", function()
    assert(AssetContract.bg("act3", "WINDOW") == "bg_act3_window")
    assert(AssetContract.char("visitor_robber", "idle") == "char_visitor_robber_idle")
    assert(AssetContract.rain(2) == "fx_rain_frame_2")
    assert(AssetContract.fg("MIRROR") == "fg_car_interior_mirror")
    local w, h = AssetContract.sizeOf("ui_crank_icon"); assert(w == 32 and h == 32)
end)

test("missing PNGs fall back to placeholders", function()
    AssetLoader.clear()
    assert(AssetLoader.get("bg_act3_front") ~= nil)
    assert(AssetLoader.isPlaceholder("bg_act3_front"))
end)

test("sandbox scene runs 300 frames in every view with a rusty crank", function()
    SceneManager.switch(SandboxScene)
    GameState.crank_stiff = true
    for i = 1, 300 do
        Mock.now_ms = i * 33
        Mock.just_pressed = (i == 100) and { left = true } or {}
        Mock.pressed = (i > 200 and i < 250) and { up = true } or {}
        Mock.crank_queue = { (i % 120 < 60) and 9 or -9 }
        SceneManager.update()
    end
    assert(GameState.window_open >= 0 and GameState.window_open <= 100)
end)

print(string.format("\n%d passed, %d failed", passed, failed))
os.exit(failed == 0 and 0 or 1)
