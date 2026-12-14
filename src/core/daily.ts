import type { Catalog } from './catalog'
import { hashSeed, seededRandom } from './rng'
import { loadState, makeUserId, saveState, type StorageLike, type UserState } from './store'
import { taipeiDay, nextTaipeiMidnight, type Clock } from './time'
import type { CardId } from './types'

/** 鎖：同一瀏覽器多分頁時，讓「讀 → 判斷 → 寫」成為不可分割的一段。 */
export interface LockRunner {
  run<T>(name: string, fn: () => T | Promise<T>): Promise<T>
}
export const noLock: LockRunner = { run: async (_n, fn) => fn() }
export const webLocks: LockRunner = {
  async run(name, fn) {
    const locks = (globalThis.navigator as Navigator | undefined)?.locks
    if (!locks) return fn()
    return locks.request(name, async () => fn()) as Promise<never>
  },
}

export type ClaimResult =
  | { status: 'claimed'; day: string; cardId: CardId }
  | { status: 'already'; day: string; cardId: CardId }
  | { status: 'needs-confirmation'; day: string }
  | { status: 'empty-pool'; day: string }
  | { status: 'storage-error'; day: string; message: string }

export interface DailyOptions {
  storage: StorageLike
  catalog: Catalog
  clock: Clock
  locks?: LockRunner
  userIdFactory?: () => string
}

/**
 * 每日抽卡與收藏（第一版：本機儲存＋模擬身分）。
 *
 * 保證：
 *  1. 每個台北日期最多領一張：claims[日期] 一旦寫入就不再改（冪等）。
 *  2. 連點／重整／多分頁重試：每次動作都在鎖內「重新讀取 → 判斷 → 寫入」，
 *     並且抽卡用「使用者＋日期＋已收藏數」當種子，即使沒有鎖，兩個分頁讀到同一狀態也會算出同一張。
 *  3. 抽法沿用 Demo：未集滿前不重複；集滿後重新從全卡池抽（收藏仍以卡號去重）。
 *  4. 稀有度只是卡面屬性，不影響機率。
 *  5. 收藏只存卡號。
 *
 * 正式版必須改由伺服器裁決（唯一約束 user_id + day），見 docs/server-design-v01.md。
 */
export class DailyService {
  private readonly storage: StorageLike
  readonly catalog: Catalog
  private readonly clock: Clock
  private readonly locks: LockRunner
  private readonly userIdFactory: () => string
  private inflight: Promise<ClaimResult> | null = null

  constructor(o: DailyOptions) {
    this.storage = o.storage
    this.catalog = o.catalog
    this.clock = o.clock
    this.locks = o.locks ?? webLocks
    this.userIdFactory = o.userIdFactory ?? makeUserId
  }

  /** 每次都重新讀儲存，才看得到其他分頁的更新。 */
  load(): UserState {
    return loadState(this.storage, this.userIdFactory)
  }

  today(): string { return taipeiDay(this.clock()) }
  msUntilNextDay(): number { return nextTaipeiMidnight(this.clock()) - this.clock() }

  /** 今天已領到的卡號（用於重播，只顯示當天結果）。 */
  claimedToday(): CardId | null {
    return this.load().claims[this.today()] ?? null
  }

  isConfirmedToday(): boolean {
    return this.load().confirmed[this.today()] === true
  }

  /** 全部收藏卡號（去重，依領取日期排序）。 */
  ownedIds(): CardId[] {
    const claims = this.load().claims
    return [...new Set(Object.keys(claims).sort().map((d) => claims[d] as CardId))]
  }

  /** 目前目錄內可顯示的收藏（production 下，未核定的卡不顯示）。 */
  visibleOwned(): CardId[] {
    return this.ownedIds().filter((id) => this.catalog.has(id))
  }

  /** 模擬的「已讀完 10 章」確認。正式版改由伺服器端的讀經確認來源提供。 */
  async confirmReading(): Promise<string> {
    return this.locks.run('shiguang-claim', () => {
      const state = this.load()
      const day = this.today()
      if (!state.confirmed[day]) {
        state.confirmed[day] = true
        saveState(this.storage, state)
      }
      return day
    })
  }

  claimToday(): Promise<ClaimResult> {
    // 同一頁內連點：共用同一個進行中的請求
    if (this.inflight) return this.inflight
    const p = this.locks
      .run('shiguang-claim', () => this.claimLocked())
      .finally(() => { this.inflight = null })
    this.inflight = p
    return p
  }

  private claimLocked(): ClaimResult {
    const state = this.load()
    const day = this.today() // 在鎖內、讀完狀態後才決定日期，避免跨午夜誤用前一天的確認
    const existing = state.claims[day]
    if (existing) return { status: 'already', day, cardId: existing }
    if (!state.confirmed[day]) return { status: 'needs-confirmation', day }

    const ids = this.catalog.ids()
    if (ids.length === 0) return { status: 'empty-pool', day }
    const owned = new Set(Object.values(state.claims))
    let pool = ids.filter((id) => !owned.has(id))
    if (pool.length === 0) pool = ids
    const rnd = seededRandom(hashSeed(`${state.userId}|${day}|${owned.size}`))
    const cardId = pool[Math.floor(rnd() * pool.length)] as CardId

    state.claims[day] = cardId
    try {
      saveState(this.storage, state)
    } catch (e) {
      return { status: 'storage-error', day, message: e instanceof Error ? e.message : String(e) }
    }
    return { status: 'claimed', day, cardId }
  }
}
