/**
 * 驗證內容檔。用法：
 *   npm run validate:cards -- content/cards-v01.json [--complete] [--quiet]
 * 有 error 時結束碼為 1。警告不影響結束碼。
 */
import path from 'node:path'
import { formatIssue, validateCardsFile } from '../src/core/validate'
import { argValue, hasFlag, readJson, root } from './_shared'

const file = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? path.join(root, 'content/cards-v01.json'))
const res = validateCardsFile(readJson(file), { complete: hasFlag('--complete') })
console.log(`檔案：${file}`)
console.log(`卡數：${res.stats.total}　稀有度：${JSON.stringify(res.stats.byRarity)}　狀態：${JSON.stringify(res.stats.byStatus)}`)
if (!hasFlag('--quiet')) res.issues.forEach((i) => console.log(formatIssue(i)))
console.log(res.ok ? `✓ 通過（${res.warnings.length} 個警告）` : `✗ 未通過：${res.errors.length} 個錯誤、${res.warnings.length} 個警告`)
void argValue
process.exit(res.ok ? 0 : 1)
