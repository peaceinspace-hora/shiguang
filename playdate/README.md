# Crank Window（Playdate 原型）

1-bit 手搖車窗心理驚悚遊戲。規格見 `HANDOFF_CLAUDE_CODE.md`。

## 執行
1. 安裝 Playdate SDK，設定 `PLAYDATE_SDK_PATH`。
2. `./build.sh`，把 `build/CrankWindow.pdx` 拖進 Playdate Simulator。

## Milestone 1 測試場操作
| 操作 | 效果 |
|---|---|
| 轉搖把 | 開關車窗（2 圈＝全開），任何視角都能轉 |
| ← | 看左側車窗（WINDOW）；→ 回到前方（FRONT） |
| 按住 ↑ | 看後照鏡（MIRROR），放開回前方 |
| A（車窗視角） | 擦霧 |
| Menu → rusty crank | 開啟生鏽卡頓：經過 40% / 70% 有一半機率卡住，反向轉 30° 解除 |
| Menu → rain / reset | 開關雨、重置 |

沒有美術時每一層都會畫出標有檔名的佔位圖；把同名 PNG 放進 `source/images/` 即自動替換。
