-- 遊戲入口
-- import 路徑相對於 source/；每個模組都定義一個同名全域表。

import "CoreLibs/object"
import "CoreLibs/graphics"

import "core/game_state"
import "core/asset_contract"
import "core/asset_loader"
import "core/crank_controller"
import "core/view_controller"
import "core/audio_manager"
import "core/renderer"
import "core/scene_manager"

import "scenes/sandbox"

playdate.display.setRefreshRate(30)
math.randomseed(playdate.getSecondsSinceEpoch())

SceneManager.switch(SandboxScene)

function playdate.update()
    SceneManager.update()
end
