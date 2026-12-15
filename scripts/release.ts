/**
 * 一鍵上線（流程 v02）：Codex 每交一批美術，Claude Code 執行一次即可。
 *   npm run release -- <02_ART 資料夾> [--content <內容檔>]
 * 步驟：check:art（有 error 中止）→ 接入美術 → 正式版資料（上線閘門）→ 型別檢查與建置 → 修剪 dist → 印出上線進度。
 * 只把「內容通過驗證且美術 ready」的卡放進 dist/；其餘卡待上線，不影響已上線的卡。
  * --ready-only：只放行 Codex 標 ready 的美術（預設 ready 與 draft 都放行）。
 * 本腳本只產生 dist/，**不做任何部署**（部署位置需由專案負責人決定）。
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { hasFlag, argValue, root } from './_shared'
import { pickContentFile } from './lib/release'

const args = process.argv.slice(2)
const art = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--content')
if (!art) { console.error('用法：npm run release -- <02_ART 資料夾> [--content <內容檔>]'); process.exit(2) }
const content = argValue('--content')
if (content) fs.copyFileSync(path.resolve(content), path.join(root, 'content', path.basename(content)))
const run = (label: string, cmd: string, a: string[]) => { console.log(`\n▶ ${label}`); execFileSync(cmd, a, { cwd: root, stdio: 'inherit' }) }
const npx = (label: string, a: string[]) => run(label, 'npx', a)

npx('檢查並接入美術', ['tsx', 'scripts/sync-art.ts', path.resolve(art), '--cards', pickContentFile(root), ...(hasFlag('--no-strict') ? [] : ['--strict'])])
const accept = hasFlag('--ready-only') ? ['--ready-only'] : []
npx('產生正式版資料（上線閘門）', ['tsx', 'scripts/build-data.ts', '--mode', 'production', ...accept])
npx('型別檢查', ['tsc', '--noEmit'])
npx('建置', ['vite', 'build'])
npx('修剪 dist', ['tsx', 'scripts/prune-dist.ts'])
npx('上線進度', ['tsx', 'scripts/release-status.ts', ...accept])
console.log('\n✓ dist/ 已更新。尚未部署——部署需專案負責人指定位置。')
