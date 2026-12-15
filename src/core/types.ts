/** 卡牌資料型別。欄位與 01_CONTENT/cards-v01.json 完全一致（schemaVersion 1）。 */

export const RARITIES = ['Common', 'Rare', 'Epic', 'Legendary'] as const
export type Rarity = (typeof RARITIES)[number]

export const STATUSES = ['draft', 'review', 'approved'] as const
export type Status = (typeof STATUSES)[number]

/** 第一期只使用繁體中文和合本。 */
export const BIBLE_VERSION = 'CUV' as const
/** 第一期只有經典金繪。 */
export const STYLE = 'classic' as const
export const TOTAL_CARDS = 366

/** 三位數字串 "001"–"366"。永遠用字串，不要轉成數字。 */
export type CardId = string

export interface Card {
  cardId: CardId
  /** 舊 Demo 的陣列位置，只用於遷移舊收藏。 */
  legacyIndex?: number
  title: string
  rarity: Rarity
  reference: string
  version: typeof BIBLE_VERSION
  verse: string
  sourceUrl: string
  line: string
  scene: string
  motion: string
  status: Status
  reviewNotes: string
  /** 只由 build-data 的上線閘門寫入（見 scripts/lib/release.ts）；內容檔裡的這個欄位不具效力。 */
  released?: boolean
}

export interface CardsFile {
  schemaVersion: 1
  cards: Card[]
}

/** build-data 產出、網站實際讀取的檔案。 */
export interface PublishedCards {
  schemaVersion: 1
  mode: 'production' | 'preview'
  /** 正式版的上線規則：art-ready＝內容通過驗證且美術 status 為 ready（不需教會核定）。 */
  gate?: 'art-ready'
  builtAt: string
  /** 來源內容檔名，例如 cards-v01.json / approved-v01.json */
  source: string
  cards: Card[]
  /** 舊 Demo 位置 → cardId，僅供遷移舊收藏。 */
  legacyMap: Record<string, CardId>
}

export type Severity = 'error' | 'warning'
export interface Issue {
  severity: Severity
  code: string
  cardId?: string
  field?: string
  message: string
}

export const CARD_FIELDS = [
  'cardId', 'legacyIndex', 'title', 'rarity', 'reference', 'version', 'verse',
  'sourceUrl', 'line', 'scene', 'motion', 'status', 'reviewNotes',
] as const
