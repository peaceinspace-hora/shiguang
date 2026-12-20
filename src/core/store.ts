import { isPastorId } from './season'
import { isValidCardId } from './validate'

/** localStorage 的最小介面，方便測試與日後換成伺服器。 */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export class MemoryStorage implements StorageLike {
  private data = new Map<string, string>()
  getItem(k: string) { return this.data.get(k) ?? null }
  setItem(k: string, v: string) { this.data.set(k, v) }
  removeItem(k: string) { this.data.delete(k) }
}

/** 在另一個儲存空間上加前綴，讓「模擬日期」的資料與真實紀錄完全分開。 */
export class PrefixStorage implements StorageLike {
  constructor(private readonly inner: StorageLike, private readonly prefix: string) {}
  getItem(k: string) { return this.inner.getItem(this.prefix + k) }
  setItem(k: string, v: string) { this.inner.setItem(this.prefix + k, v) }
  removeItem(k: string) { this.inner.removeItem(this.prefix + k) }
}

export const STATE_KEY = 'shiguang.v1.state'
export const LEGACY_DEMO_KEY = 'grace-demo-1'

/**
 * 本機狀態（第一版用模擬身分，正式版改由伺服器保存，見 docs/server-design-v01.md）。
 * 收藏「只存卡號」：claims 是 日期 → 卡號；收藏 = 所有 claims 的卡號集合。
 */
export interface UserState {
  schema: 2
  userId: string
  /** 台北日期 → 當天領到的卡號 */
  claims: Record<string, string>
  /** 台北日期 → 已確認讀完 10 章（模擬的讀經確認來源）*/
  confirmed: Record<string, true>
  migratedLegacy?: boolean
}

export function emptyState(userId: string): UserState {
  return { schema: 2, userId, claims: {}, confirmed: {} }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** 讀取並檢查狀態；格式壞掉時保留原文到 `${key}.corrupt` 後重建，不靜默吃掉資料。 */
export function loadState(storage: StorageLike, makeUserId: () => string, key = STATE_KEY): UserState {
  const raw = storage.getItem(key)
  if (raw) {
    try {
      const p = JSON.parse(raw) as Partial<UserState>
      if (p && p.schema === 2 && typeof p.userId === 'string' && p.userId && p.claims && typeof p.claims === 'object') {
        const claims: Record<string, string> = {}
        for (const [d, id] of Object.entries(p.claims)) {
          if (DATE_RE.test(d) && (isValidCardId(id) || (typeof id === 'string' && isPastorId(id)))) claims[d] = id
        }
        const confirmed: Record<string, true> = {}
        for (const d of Object.keys(p.confirmed ?? {})) if (DATE_RE.test(d)) confirmed[d] = true
        return { schema: 2, userId: p.userId, claims, confirmed, ...(p.migratedLegacy ? { migratedLegacy: true } : {}) }
      }
    } catch { /* fallthrough */ }
    try { storage.setItem(`${key}.corrupt`, raw) } catch { /* 無法備份也不阻擋 */ }
  }
  return emptyState(makeUserId())
}

export function saveState(storage: StorageLike, state: UserState, key = STATE_KEY): void {
  storage.setItem(key, JSON.stringify(state))
}

export function makeUserId(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c?.randomUUID) return c.randomUUID()
  return `u-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}
