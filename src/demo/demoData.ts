/**
 * 示範版用的假卡（牧師卡、限定卡）。美術沿用既有一般卡的圖，文字一律標示「示範」，
 * 正式的牧師卡與限定卡由美術與牧師另行製作，**不會**出現在示範版或公開檔案裡。
 */
import type { Card, CardId } from '../core/types'
import type { ArtManifest } from '../render'
import { getCardArt } from '../render'
import type { PeriodCard } from './rules'

export type Category = 'general' | 'pastor' | 'oneday' | 'period'

export const CATEGORY_LABEL: Record<Category, string> = {
  general: '經典金繪',
  pastor: '牧師卡',
  oneday: '一日限定',
  period: '期間限定',
}

export interface DemoEvent { id: string; token: string; cardId: CardId; startAt: string; endAt: string; title: string }

export const DEMO_EVENT: DemoEvent = {
  id: 'ev-newyear', token: 'demo-newyear', cardId: '375',
  startAt: '2027-02-06T10:00:00+08:00', endAt: '2027-02-06T13:00:00+08:00', title: '大年初一聚會（示範）',
}

export const PERIOD_CARDS: PeriodCard[] = [
  { cardId: '376', start: '2027-03-01', end: '2027-03-14' },
  { cardId: '377', start: '2027-06-01', end: '2027-06-10' },
]

const DEMO_TEXT = [
  { id: '367', cat: 'pastor', title: '（示範）牧師 A' },
  { id: '368', cat: 'pastor', title: '（示範）牧師 B' },
  { id: '369', cat: 'pastor', title: '（示範）牧師 C' },
  { id: '370', cat: 'pastor', title: '（示範）牧師 D' },
  { id: '371', cat: 'pastor', title: '（示範）牧師 E' },
  { id: '372', cat: 'pastor', title: '（示範）牧師 F' },
  { id: '373', cat: 'pastor', title: '（示範）主任牧師' },
  { id: '374', cat: 'pastor', title: '（示範）主任牧師・異色版' },
  { id: '375', cat: 'oneday', title: '（示範）新年限定' },
  { id: '376', cat: 'period', title: '（示範）三月主題' },
  { id: '377', cat: 'period', title: '（示範）六月主題' },
] as const

export const categoryOf = (id: CardId): Category => {
  const n = Number(id)
  if (n <= 366) return 'general'
  if (n <= 374) return 'pastor'
  return DEMO_TEXT.find((t) => t.id === id)?.cat ?? 'oneday'
}

/** 依既有卡的美術複製出示範卡。來源只挑沒有動畫、有中景圖層的卡，避免客製動畫模組綁定原卡。 */
export function buildDemoCards(generalCards: readonly Card[], manifest: ArtManifest): { cards: Card[]; manifest: ArtManifest } {
  const sources = generalCards.filter((c) => {
    if (c.rarity === 'Legendary') return false
    const a = getCardArt(manifest, c.cardId)
    return !!a && (!a.motion || a.motion.kind === 'none') && (a.relief ?? []).some((r) => r.id === 'mid')
  })
  const step = Math.max(1, Math.floor(sources.length / DEMO_TEXT.length))
  const cards: Card[] = []
  const extra: ArtManifest['cards'] = {}
  DEMO_TEXT.forEach((t, i) => {
    const src = sources[(i * step) % sources.length]
    if (!src) return
    const art = getCardArt(manifest, src.cardId)
    if (!art) return
    extra[t.id] = { ...art, sceneSnapshot: { title: t.title } }
    cards.push({
      cardId: t.id, title: t.title, rarity: src.rarity, reference: '示範卡', version: 'CUV',
      verse: '這是示範用的卡面，正式內容由美術與牧師另行製作。',
      sourceUrl: '', line: `${CATEGORY_LABEL[t.cat]}　示範`, scene: '', motion: '', status: 'approved', reviewNotes: '', released: true,
    })
  })
  return { cards, manifest: { ...manifest, cards: { ...manifest.cards, ...extra } } }
}
