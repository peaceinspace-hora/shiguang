/**
 * 由內容檔產生網站實際讀取的 public/data/cards.json。
 *   npm run data -- --mode production   只輸出「通過上線閘門」的卡：內容無 error ＋ 美術 status 為 ready（流程 v02，不需教會核定）
 *   npm run data -- --mode preview      全部輸出（含草稿、暫代圖），供本機預覽；畫面會標示未上線
 *   --source <file>                      預設取 content/ 下版本號最大的 cards-vNN.json / approved-vNN.json
 *   --art <dir>                          美術資料夾（內含 manifest.json），預設 public/art；只有 production 會用
 *   --ready-only                         只收美術 status 為 ready（預設 ready 與 draft 都放行；placeholder 一律不放行）
 *   --out <file>                         輸出檔，預設 public/data/cards.json
 * 檔案層級的錯誤（格式、schemaVersion）會中止；單張卡的內容錯誤只讓「那一張」待上線，其他卡不受影響。
 * 本腳本不修改來源檔，也不改內容的 status。
 */
import fs from 'node:fs'
import path from 'node:path'
import { formatIssue, validateCardsFile } from '../src/core/validate'
import type { Card, CardsFile, PublishedCards } from '../src/core/types'
import { argValue, hasFlag, readJson, root } from './_shared'
import { applyContentOverrides, computeRelease, loadArtManifest, pickContentFile } from './lib/release'

const mode = (argValue('--mode') ?? 'preview') as 'production' | 'preview'
if (mode !== 'production' && mode !== 'preview') throw new Error('--mode 只能是 production 或 preview')

const source = argValue('--source') ? path.resolve(argValue('--source') as string) : pickContentFile(root)
const data = readJson(source) as CardsFile
if (Array.isArray(data.cards)) data.cards = applyContentOverrides(data.cards, root)
const res = validateCardsFile(data)
res.warnings.forEach((w) => console.log(formatIssue(w)))
const fileErrors = res.errors.filter((e) => !e.cardId)
const cardErrors = res.errors.filter((e) => e.cardId)
if (fileErrors.length) {
  fileErrors.forEach((e) => console.error(formatIssue(e)))
  console.error(`✗ ${path.basename(source)} 檔案層級驗證失敗，未產生資料`)
  process.exit(1)
}
cardErrors.forEach((e) => console.error(formatIssue(e)))

const legacyMap: Record<string, string> = {}
for (const c of data.cards) if (typeof c.legacyIndex === 'number') legacyMap[String(c.legacyIndex)] = c.cardId
let cards: Card[]
if (mode === 'preview') {
  cards = [...data.cards].sort((a, b) => a.cardId.localeCompare(b.cardId))
} else {
  const artDir = path.resolve(argValue('--art') ?? path.join(root, 'public/art'))
  const rel = computeRelease({ cards: data.cards, errors: cardErrors, manifest: loadArtManifest(artDir), artDir, acceptDraft: !hasFlag('--ready-only') })
  cards = rel.released
  const bad = rel.pending.filter((p) => p.reason === 'content-error' || p.reason === 'art-file-missing' || p.reason === 'legendary-motion')
  for (const p of bad) console.error(`✗ ${p.cardId} 未上線（${p.reason}）：${p.detail}`)
}

const out: PublishedCards = {
  schemaVersion: 1, mode, ...(mode === 'production' ? { gate: 'art-ready' as const } : {}), builtAt: new Date().toISOString(), source: path.basename(source), cards, legacyMap,
}
const dest = argValue('--out') ? path.resolve(argValue('--out') as string) : path.join(root, 'public/data/cards.json')
fs.mkdirSync(path.dirname(dest), { recursive: true })
fs.writeFileSync(dest, JSON.stringify(out, null, 1) + '\n')
console.log(`✓ ${mode}：${cards.length}/${data.cards.length} 張 ← ${path.basename(source)} → ${path.relative(root, dest)}`)
if (mode === 'production' && cards.length === 0) console.log('  （注意：目前沒有任何卡通過上線閘門，正式版將顯示「尚無可抽的卡片」）')
