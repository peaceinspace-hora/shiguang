#!/usr/bin/env bash
# 編譯成 build/CrankWindow.pdx；需要 Playdate SDK（設定 PLAYDATE_SDK_PATH 或把 pdc 放進 PATH）
set -euo pipefail
cd "$(dirname "$0")"
PDC="pdc"
if [ -n "${PLAYDATE_SDK_PATH:-}" ]; then PDC="$PLAYDATE_SDK_PATH/bin/pdc"; fi
mkdir -p build
"$PDC" source build/CrankWindow.pdx
echo "built build/CrankWindow.pdx"
