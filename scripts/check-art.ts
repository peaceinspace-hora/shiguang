/**
 * 美術交付檢查。用法：
 *   npm run check:art -- <02_ART 資料夾> [--manifest manifest-v01.json] [--cards content/cards-v01.json] [--strict]
 * 有 error 時結束碼為 1。
 */
import path from 'node:path'
import { formatIssue } from '../src/core/validate'
import type { CardsFile } from '../src/core/types'
import { checkArt } from './lib/checkArt'
import { argValue, hasFlag, readJson, root } from './_shared'

const dir = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && !['--manifest', '--cards'].includes(all[i - 1] ?? ''))
if (!dir) { console.error('用法：npm run check:art -- <02_ART 資料夾> [--manifest 檔名] [--cards 內容檔] [--strict]'); process.exit(2) }
const cardsPath = argValue('--cards')
const cards = cardsPath ? (readJson(path.resolve(cardsPath)) as CardsFile).cards : undefined
const res = checkArt({
  root: path.resolve(dir), manifest: argValue('--manifest'), cards, strict: hasFlag('--strict'),
  schemaPath: path.join(root, 'schemas/art-manifest.schema-v01.json'),
})
console.log(`資料夾：${path.resolve(dir)}　清單：${res.manifestFile ?? '(找不到)'}　卡數：${res.cards}　已檢查檔案：${res.checkedFiles}`)
res.issues.forEach((i) => console.log(formatIssue(i)))
const e = res.issues.filter((i) => i.severity === 'error').length
console.log(res.ok ? `✓ 通過（${res.issues.length} 個警告）` : `✗ 未通過：${e} 個錯誤`)
process.exit(res.ok ? 0 : 1)
