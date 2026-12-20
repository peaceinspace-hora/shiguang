import { decodeProgress, encodeProgress } from './backup'
import type { Catalog } from './catalog'
import { hashSeed, seededRandom } from './rng'
import { loadState, makeUserId, saveState, type StorageLike, type UserState } from './store'
import { isLastDayOfMonth, pickPastor, seasonDayNumber, seasonLength, seasonPhase, daysUntilStart, type SeasonConfig, type SeasonPhase } from './season'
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
  | { status: 'before-season'; day: string }
  | { status: 'empty-pool'; day: string }
  | { status: 'storage-error'; day: string; message: string }

export interface DailyOptions {
  storage: StorageLike
  catalog: Catalog
  clock: Clock
  locks?: LockRunner
  userIdFactory?: () => string
  /** 讀經樂期程。沒有（或格式不對）時，維持單純的每日一抽。 */
  season?: SeasonConfig | null
}

export interface SeasonInfo { phase: SeasonPhase; dayNumber: number; length: number; daysUntilStart: number }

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
  readonly season: SeasonConfig | null
  private inflight: Promise<ClaimResult> | null = null

  constructor(o: DailyOptions) {
    this.storage = o.storage
    this.catalog = o.catalog
    this.clock = o.clock
    this.locks = o.locks ?? webLocks
    this.userIdFactory = o.userIdFactory ?? makeUserId
    this.season = o.season ?? null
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
    const claims = this.scopedClaims(this.load())
    return [...new Set(Object.keys(claims).sort().map((d) => claims[d] as CardId))]
  }

  /** 有期程時，只計算活動第一天（含）之後領到的卡；活動開始前的測試紀錄不算進收藏。 */
  private scopedClaims(state: UserState): Record<string, string> {
    if (!this.season) return state.claims
    const start = this.season.startDay
    return Object.fromEntries(Object.entries(state.claims).filter(([d]) => d >= start))
  }

  /** 目前處於活動的哪個階段、讀經第幾天。沒有期程時回傳 null。 */
  seasonInfo(): SeasonInfo | null {
    if (!this.season) return null
    const day = this.today()
    return { phase: seasonPhase(this.season, day), dayNumber: seasonDayNumber(this.season, day), length: seasonLength(this.season), daysUntilStart: daysUntilStart(this.season, day) }
  }

  /** 天父的信的牌庫＝目前已收藏（且已上線）的卡，含牧師卡。 */
  letterPool(): CardId[] { return this.visibleOwned() }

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

  /** 進度碼：把活動期間領到的卡編成一段文字，換手機時貼回去就能還原。 */
  exportCode(): string | null {
    if (!this.season) return null
    return encodeProgress(this.scopedClaims(this.load()), this.season)
  }

  /** 還原進度碼：只補上本機還沒有的日期，不覆蓋、不重複計算；本機已有的日期以本機為準。 */
  importCode(code: string): Promise<{ ok: true; added: number; skipped: number } | { ok: false; error: string }> {
    return this.locks.run('shiguang-claim', () => {
      if (!this.season) return { ok: false as const, error: '目前沒有活動期程，無法還原。' }
      const r = decodeProgress(code, this.season)
      if (!r.ok) return r
      const state = this.load()
      let added = 0, skipped = 0
      for (const [d, id] of Object.entries(r.claims)) {
        if (state.claims[d]) { skipped++; continue }
        state.claims[d] = id; added++
      }
      try { saveState(this.storage, state) } catch (e) { return { ok: false as const, error: `瀏覽器無法保存：${e instanceof Error ? e.message : String(e)}` } }
      return { ok: true as const, added, skipped }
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

    const season = this.season
    if (season && seasonPhase(season, day) === 'pre') return { status: 'before-season', day }

    const ids = this.catalog.ids()
    const pastorIds = this.catalog.pastorIds()
    if (ids.length === 0 && pastorIds.length === 0) return { status: 'empty-pool', day }
    const owned = new Set(Object.values(this.scopedClaims(state)))
    const rnd = seededRandom(hashSeed(`${state.userId}|${day}|${owned.size}`))
    let cardId: CardId | null = null
    // 每月最後一天：只抽牧師卡（可重複；異色版機率最低）。牧師卡尚未上線時照一般卡抽。
    if (season?.pastor.enabled && pastorIds.length > 0 && isLastDayOfMonth(day)) cardId = pickPastor(pastorIds, season, rnd)
    if (!cardId) {
      if (ids.length === 0) return { status: 'empty-pool', day }
      let pool = ids.filter((id) => !owned.has(id))
      if (pool.length === 0) pool = ids
      cardId = pool[Math.floor(rnd() * pool.length)] as CardId
    }

    state.claims[day] = cardId
    try {
      saveState(this.storage, state)
    } catch (e) {
      return { status: 'storage-error', day, message: e instanceof Error ? e.message : String(e) }
    }
    return { status: 'claimed', day, cardId }
  }
}
