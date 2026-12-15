/**
 * 上線進度：第一套 366 張現在上線幾張、還差哪些、卡在誰。
 *   npm run release:status [-- --art <美術資料夾，預設 public/art>] [--source <內容檔>] [--json] [--complete]
 *   --complete  只有 366/366 全部上線才以 0 結束，否則以 1 結束（用來判斷「第一套完成、可結束工作」）
 */
import fs from 'node:fs'
import path from 'node:path'
import { validateCardsFile } from '../src/core/validate'
import type { CardsFile } from '../src/core/types'
import { argValue, hasFlag, readJson, root } from './_shared'
import { applyContentOverrides, computeRelease, loadArtManifest, pickContentFile, type PendingReason } from './lib/release'

const sourcePath = argValue('--source') ? path.resolve(argValue('--source') as string) : pickContentFile(root)
const data = readJson(sourcePath) as CardsFile
if (Array.isArray(data.cards)) data.cards = applyContentOverrides(data.cards, root, false)
const v = validateCardsFile(data)
const artDir = path.resolve(argValue('--art') ?? path.join(root, 'public/art'))
const rel = computeRelease({ cards: data.cards ?? [], errors: v.errors.filter((e) => e.cardId), manifest: loadArtManifest(artDir), artDir, acceptDraft: !hasFlag('--ready-only') })

const owner: Record<PendingReason, string> = {
  'no-content': 'Gemini（內容）', 'content-error': 'Gemini（修正內容）', 'no-art': 'Codex（美術）',
  'art-not-ready': 'Codex（定稿）', 'art-file-missing': 'Codex（檔案）', 'legendary-motion': 'Codex／Gemini（動畫）',
}
const ranges = (ids: string[]) => {
  const n = ids.map(Number).sort((a, b) => a - b); const out: string[] = []
  for (let i = 0; i < n.length;) { let j = i; while (j + 1 < n.length && n[j + 1] === n[j]! + 1) j++; out.push(i === j ? `${String(n[i]).padStart(3, '0')}` : `${String(n[i]).padStart(3, '0')}–${String(n[j]).padStart(3, '0')}`); i = j + 1 }
  return out.join('、')
}
const groups = new Map<PendingReason, string[]>()
for (const p of rel.pending) groups.set(p.reason, [...(groups.get(p.reason) ?? []), p.cardId])
const done = rel.released.length

if (hasFlag('--json')) {
  console.log(JSON.stringify({ source: path.basename(sourcePath), online: done, total: rel.total, complete: done === rel.total, pending: rel.pending }, null, 1))
} else {
  console.log(`內容檔：${path.basename(sourcePath)}　美術：${fs.existsSync(path.join(artDir, 'manifest.json')) ? artDir : '（無 manifest）'}`)
  console.log(`已上線 ${done} / ${rel.total}　${'█'.repeat(Math.round((done / rel.total) * 30))}${'░'.repeat(30 - Math.round((done / rel.total) * 30))}`)
  if (done) console.log(`  上線：${ranges(rel.released.map((c) => c.cardId))}`)
  for (const [reason, list] of groups) console.log(`  待上線（${reason}，等 ${owner[reason]}）${list.length} 張：${ranges(list)}`)
  const detail = rel.pending.filter((p) => p.reason === 'content-error' || p.reason === 'art-file-missing' || p.reason === 'legendary-motion')
  for (const p of detail.slice(0, 20)) console.log(`    ${p.cardId}：${p.detail}`)
  if (done === rel.total) console.log('✓ 第一套 366 張已全部上線。')
}
if (hasFlag('--complete') && done !== rel.total) process.exit(1)
