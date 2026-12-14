/**
 * 由內容檔產生網站實際讀取的 public/data/cards.json。
 *   npm run data -- --mode production   只輸出 approved（正式公開資料只能來自 approved）
 *   npm run data -- --mode preview      草稿與審稿中也輸出，供本機預覽（畫面會標示未核定）
 *   --source <file>                      預設取 content/ 下版本號最大的 approved-vNN.json，其次 cards-vNN.json
 * 內容檔驗證有 error 時中止；本腳本不修改來源檔、不改審稿狀態。
 */
import fs from 'node:fs'
import path from 'node:path'
import { formatIssue, validateCardsFile } from '../src/core/validate'
import type { Card, CardsFile, PublishedCards } from '../src/core/types'
import { argValue, readJson, root } from './_shared'

const mode = (argValue('--mode') ?? 'preview') as 'production' | 'preview'
if (mode !== 'production' && mode !== 'preview') throw new Error('--mode 只能是 production 或 preview')

function pickSource(): string {
  const dir = path.join(root, 'content')
  const files = fs.readdirSync(dir)
  const latest = (re: RegExp) => files.filter((f) => re.test(f)).sort((a, b) => Number(/(\d+)/.exec(b)?.[1]) - Number(/(\d+)/.exec(a)?.[1]))[0]
  const f = latest(/^approved-v\d+\.json$/) ?? latest(/^cards-v\d+\.json$/)
  if (!f) throw new Error('content/ 內找不到 approved-vNN.json 或 cards-vNN.json')
  return path.join(dir, f)
}

const source = argValue('--source') ? path.resolve(argValue('--source') as string) : pickSource()
const data = readJson(source) as CardsFile
const res = validateCardsFile(data)
res.warnings.forEach((w) => console.log(formatIssue(w)))
if (!res.ok) {
  res.errors.forEach((e) => console.error(formatIssue(e)))
  console.error(`✗ ${path.basename(source)} 驗證失敗，未產生資料`)
  process.exit(1)
}

const legacyMap: Record<string, string> = {}
for (const c of data.cards) if (typeof c.legacyIndex === 'number') legacyMap[String(c.legacyIndex)] = c.cardId
const cards: Card[] = data.cards
  .filter((c) => mode === 'preview' || c.status === 'approved')
  .sort((a, b) => a.cardId.localeCompare(b.cardId))

const out: PublishedCards = {
  schemaVersion: 1, mode, builtAt: new Date().toISOString(), source: path.basename(source), cards, legacyMap,
}
const dest = argValue('--out') ? path.resolve(argValue('--out') as string) : path.join(root, 'public/data/cards.json')
fs.mkdirSync(path.dirname(dest), { recursive: true })
fs.writeFileSync(dest, JSON.stringify(out, null, 1) + '\n')
console.log(`✓ ${mode}：${cards.length}/${data.cards.length} 張 ← ${path.basename(source)} → ${path.relative(root, dest)}`)
if (mode === 'production' && cards.length === 0) console.log('  （注意：目前沒有任何 approved 卡，正式版將顯示「尚無核定卡片」）')
