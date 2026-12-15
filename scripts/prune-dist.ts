/**
 * 正式版打包後處理：dist 內只留「已上線卡片」的美術。
 * 未上線（美術未 ready／暫代圖）的卡不得隨正式版出貨——即使 public/art 裡還留著預覽用的檔案。
 * 做法：依 dist/data/cards.json 的卡號，刪掉其他卡的 classic/<cardId> 目錄，並重寫 dist/art/manifest.json。
 * 預覽版（mode=preview）不處理。
 */
import fs from 'node:fs'
import path from 'node:path'
import { root } from './_shared'

const dist = path.join(root, 'dist')
const dataPath = path.join(dist, 'data/cards.json')
if (!fs.existsSync(dataPath)) { console.error('找不到 dist/data/cards.json，請先 vite build'); process.exit(1) }
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8')) as { mode: string; cards: Array<{ cardId: string }> }
if (data.mode !== 'production') { console.log('預覽版：不修剪 dist/art'); process.exit(0) }

const keep = new Set(data.cards.map((c) => c.cardId))
const artDir = path.join(dist, 'art')
const classic = path.join(artDir, 'classic')
let removed = 0
if (fs.existsSync(classic)) {
  for (const name of fs.readdirSync(classic)) {
    if (name === '_shared' || keep.has(name)) continue
    fs.rmSync(path.join(classic, name), { recursive: true, force: true }); removed++
  }
}
const mp = path.join(artDir, 'manifest.json')
if (fs.existsSync(mp)) {
  const m = JSON.parse(fs.readFileSync(mp, 'utf8')) as { cards: Record<string, unknown> }
  for (const id of Object.keys(m.cards)) if (!keep.has(id)) delete m.cards[id]
  fs.writeFileSync(mp, JSON.stringify(m))
}
console.log(`✓ prune-dist：保留 ${keep.size} 張卡的美術，移除 ${removed} 張未發布卡的美術`)
