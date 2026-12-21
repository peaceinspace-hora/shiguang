#!/usr/bin/env bash
# 語法檢查所有 Lua 檔，再跑核心邏輯測試。需要 lua5.4 / luac5.4。
set -euo pipefail
cd "$(dirname "$0")/.."
for f in $(find source tests -name '*.lua'); do luac5.4 -p "$f"; done
echo "syntax ok"
lua5.4 tests/test_core.lua
