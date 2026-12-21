# Playdate 遊戲「Crank Window」（暫定名）

這個資料夾是獨立的 Playdate Lua 專案，和上層的拾光聖典網站無關，兩邊不要互相引用。

* 完整規格：`HANDOFF_CLAUDE_CODE.md`（劇情、狀態變數、里程碑）
* 美術座標與檔名：`source/core/asset_contract.lua` 是唯一依據
* 進度：Milestone 1 完成（核心原型，`scenes/sandbox.lua`）；下一步是 Milestone 2（Act 3 核心循環）

## 慣例
* 每個模組定義一個同名全域表（`CrankController`、`Renderer`…），由 `main.lua` 用 `import` 載入。
* 只有 `CrankController.update()` 可以呼叫 `playdate.getCrankChange()`；其他地方讀 `CrankController.lastDegrees()`。
* 不使用 Playdate 專屬的 `+=` 語法，讓檔案能被一般 `luac5.4` 檢查與測試。
* 佔位圖不可使用 `math.random`（會干擾遊戲亂數），用 `asset_loader.lua` 內的 `lcg`。
* 系統字型沒有中文；中文字型在 Milestone 5 才加入，在那之前 UI 文字用英文。

## 指令
```bash
./tests/run.sh   # 語法檢查＋核心邏輯測試（只需要 lua5.4，不需要 SDK）
./build.sh       # 需要 Playdate SDK，輸出 build/CrankWindow.pdx
```
