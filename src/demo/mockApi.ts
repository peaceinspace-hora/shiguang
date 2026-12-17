/**
 * 模擬伺服器（示範版專用）。方法與回應的形狀對應 docs/api-contract-v01.md；
 * 資料存在瀏覽器 localStorage，日期由「模擬時鐘」決定。**正式系統由工程師的伺服器取代，這份不會上線。**
 */
import type { CardId } from '../core/types'
import { taipeiDay } from '../core/time'
import { CATEGORY_LABEL, DEMO_EVENT, PERIOD_CARDS, categoryOf, type Category } from './demoData'
import {
  END_DAY, START_DAY, drawGeneral, eventState, isPastorDay, phaseOf, pickLetter, pickPastor, type Phase, type Rng,
} from './rules'

const KEY = 'shiguang.demo.v1'

interface Db {
  v: 1
  simNow: number
  loggedIn: boolean
  draws: Array<{ day: string; kind: 'general' | 'pastor'; cardId: CardId }>
  claims: Array<{ eventId: string; cardId: CardId }>
  periodRoll: number
  forcePastor: CardId | null
}

export class ApiError extends Error {
  constructor(readonly code: string, message: string, readonly status = 409) { super(message) }
}

const DEFAULT_NOW = Date.parse('2027-01-01T09:00:00+08:00')
const cryptoRng: Rng = () => { const b = new Uint32Array(1); crypto.getRandomValues(b); return b[0]! / 4294967296 }

export class MockApi {
  private db: Db
  constructor(private readonly generalIds: readonly CardId[], private readonly publicIds: ReadonlySet<CardId>, private readonly rng: Rng = cryptoRng) {
    this.db = this.load()
  }

  private fresh(): Db { return { v: 1, simNow: DEFAULT_NOW, loggedIn: false, draws: [], claims: [], periodRoll: 0.05, forcePastor: null } }
  private load(): Db {
    try { const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Db | null; if (p && p.v === 1) return p } catch { /* 重建 */ }
    return this.fresh()
  }
  private save() { localStorage.setItem(KEY, JSON.stringify(this.db)) }

  // ---- 時鐘與狀態（示範控制面板用）----
  get now(): number { return this.db.simNow }
  get today(): string { return taipeiDay(this.db.simNow) }
  get settings() { return { periodRoll: this.db.periodRoll, forcePastor: this.db.forcePastor, loggedIn: this.db.loggedIn } }
  setNow(ms: number) { this.db.simNow = ms; this.save() }
  setPeriodRoll(p: number) { this.db.periodRoll = p; this.save() }
  setForcePastor(id: CardId | null) { this.db.forcePastor = id; this.save() }
  reset() { this.db = this.fresh(); this.save() }

  private requireLogin() { if (!this.db.loggedIn) throw new ApiError('unauthorized', '請先登入', 401) }
  private requireActive(): string {
    const day = this.today
    const ph = phaseOf(day)
    if (ph === 'before') throw new ApiError('not-started', '2027-01-01 才開始', 409)
    if (ph === 'after') throw new ApiError('ended', '抽卡活動已結束', 409)
    return day
  }
  private ownedCounts(): Map<CardId, number> {
    const m = new Map<CardId, number>()
    for (const d of this.db.draws) m.set(d.cardId, (m.get(d.cardId) ?? 0) + 1)
    for (const c of this.db.claims) m.set(c.cardId, (m.get(c.cardId) ?? 0) + 1)
    return m
  }

  // ---- API ----
  async config() {
    const day = this.today
    const phase: Phase = phaseOf(day)
    return {
      serverTime: this.db.simNow, today: day, phase, startDay: START_DAY, endDay: END_DAY,
      isPastorDay: isPastorDay(day), unlockedAll: phase === 'after', packVersion: 'demo', categories: CATEGORY_LABEL,
    }
  }
  async login() { this.db.loggedIn = true; this.save(); return { loggedIn: true } }
  async logout() { this.db.loggedIn = false; this.save(); return { loggedIn: false } }

  async me() {
    this.requireLogin()
    const day = this.today
    const phase = phaseOf(day)
    const g = this.db.draws.find((d) => d.day === day && d.kind === 'general')
    const p = this.db.draws.find((d) => d.day === day && d.kind === 'pastor')
    return {
      today: day,
      general: g ? { status: 'claimed' as const, cardId: g.cardId } : { status: phase === 'active' ? ('available' as const) : ('closed' as const) },
      pastor: p ? { status: 'claimed' as const, cardId: p.cardId }
        : !isPastorDay(day) ? { status: 'not-pastor-day' as const }
        : { status: phase === 'active' ? ('available' as const) : ('closed' as const) },
    }
  }

  async drawGeneral() {
    this.requireLogin()
    const day = this.requireActive()
    const done = this.db.draws.find((d) => d.day === day && d.kind === 'general')
    if (done) return { status: 'already' as const, day, cardId: done.cardId, category: categoryOf(done.cardId), isNew: false }
    const owned = new Set(this.ownedCounts().keys())
    const r = drawGeneral({ day, rng: this.rng, generalIds: this.generalIds, owned, periodCards: PERIOD_CARDS, periodRoll: this.db.periodRoll })
    this.db.draws.push({ day, kind: 'general', cardId: r.cardId }); this.save()
    return { status: 'claimed' as const, day, cardId: r.cardId, category: r.category as Category, isNew: !owned.has(r.cardId) }
  }

  async drawPastor() {
    this.requireLogin()
    const day = this.requireActive()
    if (!isPastorDay(day)) throw new ApiError('not-pastor-day', '今天不是牧師日', 409)
    const before = this.ownedCounts()
    const done = this.db.draws.find((d) => d.day === day && d.kind === 'pastor')
    if (done) return { status: 'already' as const, day, cardId: done.cardId, category: 'pastor' as const, isNew: false, count: before.get(done.cardId) ?? 1 }
    const cardId = this.db.forcePastor ?? pickPastor(this.rng)
    this.db.forcePastor = null
    this.db.draws.push({ day, kind: 'pastor', cardId }); this.save()
    return { status: 'claimed' as const, day, cardId, category: 'pastor' as const, isNew: !before.has(cardId), count: (before.get(cardId) ?? 0) + 1 }
  }

  async collection() {
    this.requireLogin()
    const first = new Map<CardId, string>()
    for (const d of this.db.draws) if (!first.has(d.cardId)) first.set(d.cardId, d.day)
    return { cards: [...this.ownedCounts()].map(([cardId, count]) => ({ cardId, count, firstDay: first.get(cardId) ?? '' })).sort((a, b) => a.cardId.localeCompare(b.cardId)) }
  }

  /** 天父的信：不記錄。結束後（unlockedAll）牌庫是 374 張＋自己的限定卡；未登入也可用。 */
  async letter() {
    const owned = this.db.loggedIn ? this.ownedCounts() : new Map<CardId, number>()
    const pool = new Map(owned)
    if (phaseOf(this.today) === 'after') for (let i = 1; i <= 374; i++) pool.set(String(i).padStart(3, '0'), 1)
    const cardId = pickLetter(pool, this.rng)
    if (!cardId) throw new ApiError('empty-collection', '還沒有任何卡，請先抽今天的卡', 409)
    return { cardId }
  }

  /** 該會友能不能看這張卡的內容（規則 §9）。 */
  canView(id: CardId): boolean {
    if (this.publicIds.has(id)) return true
    if (phaseOf(this.today) === 'after' && Number(id) <= 374) return true
    return this.db.loggedIn && this.ownedCounts().has(id)
  }

  async eventInfo(token: string) {
    if (token !== DEMO_EVENT.token) throw new ApiError('invalid', '這個連結無效', 404)
    const st = eventState(this.db.simNow, Date.parse(DEMO_EVENT.startAt), Date.parse(DEMO_EVENT.endAt))
    return { state: st === 'open' ? 'open' : st, endsAt: DEMO_EVENT.endAt, title: DEMO_EVENT.title }
  }

  async eventClaim(token: string) {
    this.requireLogin()
    const info = await this.eventInfo(token)
    const had = this.db.claims.find((c) => c.eventId === DEMO_EVENT.id)
    if (had) return { status: 'already' as const, cardId: had.cardId, category: 'oneday' as const, isNew: false }
    if (info.state === 'not-started') throw new ApiError('not-started', '活動尚未開始', 409)
    if (info.state === 'expired') throw new ApiError('expired', '已超過領取時間，不補發', 409)
    this.db.claims.push({ eventId: DEMO_EVENT.id, cardId: DEMO_EVENT.cardId }); this.save()
    return { status: 'claimed' as const, cardId: DEMO_EVENT.cardId, category: 'oneday' as const, isNew: true }
  }
}
