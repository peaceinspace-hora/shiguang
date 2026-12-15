/**
 * 把 dist/ 發佈到 GitHub Pages（gh-pages 分支）。
 *   npm run deploy:pages            # 需先 npm run release，且已設定 git remote「origin」
 *   npm run deploy:pages -- --dry   # 只組好內容、不推送
 * 做法：在暫存資料夾 clone 出 gh-pages 分支（沒有就建立孤兒分支），換成 dist/ 的內容，加上 .nojekyll，提交並推送。
 * 只動 gh-pages 分支；main 不受影響。網站會在 https://<帳號>.github.io/<倉庫>/ 。
 * 注意：免費方案的 GitHub Pages 需要公開倉庫——網站內容（卡片文字與美術）本來就會公開。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { hasFlag, root } from './_shared'

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim()
const dist = path.join(root, 'dist')
if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('找不到 dist/index.html，請先 npm run release'); process.exit(1) }
const data = JSON.parse(fs.readFileSync(path.join(dist, 'data/cards.json'), 'utf8')) as { mode: string; cards: unknown[] }
if (data.mode !== 'production') { console.error('dist 不是正式版建置（mode≠production），拒絕發佈'); process.exit(1) }
if (data.cards.length === 0) { console.error('dist 內沒有任何已上線的卡，拒絕發佈'); process.exit(1) }

let remote = ''
try { remote = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { /* none */ }
if (!remote && !hasFlag('--dry')) { console.error('尚未設定 git remote「origin」。請先建立 GitHub 倉庫並設定。'); process.exit(1) }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-'))
try {
  if (remote) {
    try { git(tmp, 'clone', '--quiet', '--branch', 'gh-pages', '--single-branch', remote, '.') }
    catch { git(tmp, 'init', '--quiet'); git(tmp, 'checkout', '--quiet', '--orphan', 'gh-pages'); git(tmp, 'remote', 'add', 'origin', remote) }
  } else { git(tmp, 'init', '--quiet'); git(tmp, 'checkout', '--quiet', '--orphan', 'gh-pages') }
  for (const f of fs.readdirSync(tmp)) if (f !== '.git') fs.rmSync(path.join(tmp, f), { recursive: true, force: true })
  fs.cpSync(dist, tmp, { recursive: true })
  fs.writeFileSync(path.join(tmp, '.nojekyll'), '')
  git(tmp, 'add', '-A')
  const changed = git(tmp, 'status', '--porcelain')
  if (!changed) { console.log('✓ 沒有變更，不需發佈'); process.exit(0) }
  const msg = `deploy: ${data.cards.length} 張卡上線 (${new Date().toISOString()})`
  git(tmp, '-c', 'user.name=shiguang-deploy', '-c', 'user.email=deploy@users.noreply.github.com', 'commit', '--quiet', '-m', msg)
  if (hasFlag('--dry')) { console.log(`（dry）已組好 ${data.cards.length} 張卡的內容於 ${tmp}，未推送`); process.exit(0) }
  git(tmp, 'push', '--quiet', 'origin', 'gh-pages')
  console.log(`✓ 已推送 gh-pages（${data.cards.length} 張卡）。首次請到倉庫 Settings → Pages，Source 選 gh-pages 分支 / root。`)
} finally { if (!hasFlag('--dry')) fs.rmSync(tmp, { recursive: true, force: true }) }
