/**
 * 把美術資產接進網站（public/art）。先跑 check:art，有 error 就中止，不會把壞資產放進網站。
 *   npm run sync:art -- <02_ART 資料夾> [--cards content/cards-v01.json] [--strict]
 *   npm run sync:art -- --placeholder            用 art-placeholder/（開發用暫代圖）
 *   --if-missing                                 public/art 已有 manifest.json 就什麼都不做（給 npm run dev 用）
 * 會把版本最大的 manifest-vNN.json 複製成 public/art/manifest.json；classic/ 內舊版本資料夾一併保留。
 */
import fs from 'node:fs'
import path from 'node:path'
import { formatIssue } from '../src/core/validate'
import type { CardsFile } from '../src/core/types'
import { checkArt, pickManifest } from './lib/checkArt'
import { argValue, hasFlag, readJson, root } from './_shared'

const dest = path.join(root, 'public/art')
if (hasFlag('--if-missing') && fs.existsSync(path.join(dest, 'manifest.json'))) {
  console.log('public/art/manifest.json 已存在，略過同步')
  process.exit(0)
}
const src = hasFlag('--placeholder')
  ? path.join(root, 'art-placeholder')
  : path.resolve(process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && !['--cards'].includes(all[i - 1] ?? '')) ?? '')
if (!hasFlag('--placeholder') && !process.argv.slice(2).some((a) => !a.startsWith('--') && a !== argValue('--cards'))) {
  console.error('用法：npm run sync:art -- <02_ART 資料夾> | --placeholder'); process.exit(2)
}
const cardsPath = argValue('--cards')
const cards = cardsPath ? (readJson(path.resolve(cardsPath)) as CardsFile).cards : undefined
const res = checkArt({ root: src, cards, strict: hasFlag('--strict'), schemaPath: path.join(root, 'schemas/art-manifest.schema-v01.json') })
res.issues.filter((i) => i.severity === 'error').forEach((i) => console.error(formatIssue(i)))
if (!res.ok) { console.error('✗ 檢查未通過，未同步'); process.exit(1) }

fs.mkdirSync(dest, { recursive: true })
fs.cpSync(path.join(src, 'classic'), path.join(dest, 'classic'), { recursive: true })
const mf = pickManifest(src) as string
// 本專案覆寫（art-overrides.json）：不改 Codex 的 manifest，只在接入網站時對個別卡的欄位做淺層覆寫，並明確印出。
const manifest = readJson(path.join(src, mf)) as { cards: Record<string, Record<string, unknown>> }
const ovPath = path.join(root, 'art-overrides.json')
if (fs.existsSync(ovPath) && !hasFlag('--no-overrides')) {
  const ov = readJson(ovPath) as { cards?: Record<string, Record<string, unknown>> }
  for (const [id, patch] of Object.entries(ov.cards ?? {})) {
    if (!manifest.cards[id]) continue
    Object.assign(manifest.cards[id], patch)
    console.log(`  覆寫 ${id}：${Object.keys(patch).join('、')}（見 art-overrides.json）`)
  }
}
fs.writeFileSync(path.join(dest, 'manifest.json'), JSON.stringify(manifest, null, 1))
console.log(`✓ 已同步 ${res.cards} 張卡（${mf} → public/art/manifest.json），檢查檔案 ${res.checkedFiles} 個，警告 ${res.issues.length} 個`)
