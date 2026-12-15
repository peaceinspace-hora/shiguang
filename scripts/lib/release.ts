/**
 * 上線閘門（release gate）——流程 v02（2026-12-14 起）。
 *
 * 一張卡「上線」＝同時滿足：
 *   1. 內容檔有這張卡，且這張卡沒有驗證 error（卡號、CUV 欄位、出處可解析、無簡體字…）。
 *   2. 美術 manifest 有這張卡，且 `status` 為 `ready` 或 `draft`（2026-12-15 起專案負責人決定 draft 也自動放行；`placeholder` 暫代圖不放行；`--ready-only` 可改為只收 ready）。
 *   3. base／thumb 檔案實際存在；Legendary 的 manifest 必須有 motion。
 * 不再要求教會核定（approved）。本程式**不修改內容檔的 status**，上線與否只看上述條件。
 * 任何一項不滿足 → 該卡「待上線」，其他卡照常上線，不會互相拖累。
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Card, CardId, Issue } from '../../src/core/types'

export type PendingReason =
  | 'no-content'      // 內容檔還沒有這張卡（Gemini 尚未交）
  | 'content-error'   // 這張卡的內容有驗證 error
  | 'no-art'          // manifest 沒有這張卡（Codex 尚未交）
  | 'art-not-ready'   // 美術 status 還不是 ready
  | 'art-file-missing'// 檔案不存在
  | 'legendary-motion'// Legendary 沒有動畫

export interface PendingCard { cardId: CardId; reason: PendingReason; detail: string }
export interface ReleaseResult { released: Card[]; pending: PendingCard[]; total: number }

interface ManifestLike { cards?: Record<string, { status?: string; base?: { src?: string }; thumb?: { src?: string }; motion?: { kind?: string } }> }

export function loadArtManifest(artDir: string): ManifestLike | null {
  const p = path.join(artDir, 'manifest.json')
  if (!fs.existsSync(p)) return null
  return JSON.parse(fs.readFileSync(p, 'utf8')) as ManifestLike
}

export function computeRelease(opts: {
  cards: readonly Card[]
  errors: readonly Issue[]
  manifest: ManifestLike | null
  artDir: string
  total?: number
  /** 預設（true）：美術 status 為 ready 或 draft 都放行；placeholder 一律不放行。設 false（--ready-only）則只收 ready。 */
  acceptDraft?: boolean
}): ReleaseResult {
  const total = opts.total ?? 366
  const byId = new Map(opts.cards.map((c) => [c.cardId, c]))
  const errorIds = new Map<string, string>()
  for (const e of opts.errors) if (e.cardId && !errorIds.has(e.cardId)) errorIds.set(e.cardId, `${e.code}：${e.message}`)
  const released: Card[] = []
  const pending: PendingCard[] = []
  for (let n = 1; n <= total; n++) {
    const id = String(n).padStart(3, '0')
    const card = byId.get(id)
    if (!card) { pending.push({ cardId: id, reason: 'no-content', detail: '內容檔沒有這張卡' }); continue }
    const ce = errorIds.get(id)
    if (ce) { pending.push({ cardId: id, reason: 'content-error', detail: ce }); continue }
    const art = opts.manifest?.cards?.[id]
    if (!art) { pending.push({ cardId: id, reason: 'no-art', detail: 'manifest 沒有這張卡的美術' }); continue }
    const okStatus = art.status === 'ready' || (opts.acceptDraft !== false && art.status === 'draft')
    if (!okStatus) { pending.push({ cardId: id, reason: 'art-not-ready', detail: `美術 status＝${art.status ?? '（空）'}，需為 ${opts.acceptDraft === false ? 'ready' : 'ready 或 draft'}` }); continue }
    const missing = [art.base?.src, art.thumb?.src].filter((s): s is string => !s || !fs.existsSync(path.join(opts.artDir, s)))
    if (missing.length) { pending.push({ cardId: id, reason: 'art-file-missing', detail: 'base 或 thumb 檔案不存在' }); continue }
    if (card.rarity === 'Legendary' && (!art.motion || art.motion.kind === 'none' || !card.motion.trim())) {
      pending.push({ cardId: id, reason: 'legendary-motion', detail: 'Legendary 需要 motion（內容的動作說明＋美術的動畫）' }); continue
    }
    released.push({ ...card, released: true })
  }
  return { released, pending, total }
}

/** content/ 內版本號最大的 cards-vNN.json 或 approved-vNN.json（同版號時 approved 優先）。 */
export function pickContentFile(root: string): string {
  const dir = path.join(root, 'content')
  const cands = fs.readdirSync(dir).flatMap((f) => {
    const m = /^(cards|approved)-v(\d+)\.json$/.exec(f)
    return m ? [{ f, v: Number(m[2]), a: m[1] === 'approved' ? 1 : 0 }] : []
  }).sort((x, y) => y.v - x.v || y.a - x.a)
  if (!cands[0]) throw new Error('content/ 內找不到 cards-vNN.json 或 approved-vNN.json')
  return path.join(dir, cands[0].f)
}

/**
 * 內容覆寫（content-overrides.json）：專案負責人對個別卡文字的決定，在建置時套用，不改 Gemini 的內容檔。
 * 目前用途：經文字形以「傳統和合本」為準。Gemini 下一版內容若已更正，請刪除對應項目。
 */
export function applyContentOverrides<T extends { cardId: string }>(cards: readonly T[], root: string, log = true): T[] {
  const p = path.join(root, 'content-overrides.json')
  if (!fs.existsSync(p)) return [...cards]
  const ov = JSON.parse(fs.readFileSync(p, 'utf8')) as { cards?: Record<string, Record<string, unknown>> }
  return cards.map((c) => {
    const patch = ov.cards?.[c.cardId]
    if (!patch) return c
    const fields = Object.keys(patch)
    if (log) console.log(`  內容覆寫 ${c.cardId}：${fields.join('、')}（見 content-overrides.json）`)
    return { ...c, ...patch }
  })
}
