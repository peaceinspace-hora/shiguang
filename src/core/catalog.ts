import type { Card, CardId, PublishedCards } from './types'

export type CatalogMode = 'production' | 'preview'

/**
 * 卡牌目錄：唯讀、依卡號索引。
 * - production：**只收 approved**。即使資料檔不小心混入草稿也會被擋下（雙重防線）。
 * - preview：草稿、審稿中都收，供本機預覽；畫面會標示未核定。
 */
export class Catalog {
  readonly mode: CatalogMode
  private readonly map = new Map<CardId, Card>()
  readonly legacyMap: ReadonlyMap<number, CardId>

  constructor(cards: readonly Card[], mode: CatalogMode, legacyMap: Record<string, CardId> = {}) {
    this.mode = mode
    for (const c of cards) {
      if (mode === 'production' && c.status !== 'approved') continue
      if (!this.map.has(c.cardId)) this.map.set(c.cardId, c)
    }
    this.legacyMap = new Map(Object.entries(legacyMap).map(([k, v]) => [Number(k), v]))
  }

  static from(data: PublishedCards, mode: CatalogMode = data.mode): Catalog {
    return new Catalog(data.cards, mode, data.legacyMap)
  }

  get size(): number { return this.map.size }
  has(id: CardId): boolean { return this.map.has(id) }
  get(id: CardId): Card | undefined { return this.map.get(id) }
  all(): Card[] { return [...this.map.values()].sort((a, b) => a.cardId.localeCompare(b.cardId)) }
  /** 卡池＝目錄內全部卡號，由資料決定，不寫死 21 或 4。 */
  ids(): CardId[] { return this.all().map((c) => c.cardId) }
  isApproved(id: CardId): boolean { return this.map.get(id)?.status === 'approved' }
}
