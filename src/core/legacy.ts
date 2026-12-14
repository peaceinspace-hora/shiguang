import type { CardId } from './types'
import { isValidCardId } from './validate'
import { LEGACY_DEMO_KEY, saveState, type StorageLike, type UserState } from './store'

/**
 * 舊 Demo（04_DEMO/index.html）把收藏存成 localStorage['grace-demo-1'] = { "YYYY-MM-DD": 陣列位置 }。
 * 位置不是 ID，**不可直接當卡號**；必須用 legacyIndex 對照表轉成 cardId。
 * 對照不到的位置會被略過並回報，不會猜。
 */
export interface MigrationReport { migrated: number; skipped: Array<{ day: string; legacyIndex: unknown }>; already: boolean }

export function migrateLegacyDemo(
  storage: StorageLike,
  state: UserState,
  legacyMap: ReadonlyMap<number, CardId>,
): MigrationReport {
  if (state.migratedLegacy) return { migrated: 0, skipped: [], already: true }
  const report: MigrationReport = { migrated: 0, skipped: [], already: false }
  const raw = storage.getItem(LEGACY_DEMO_KEY)
  if (raw) {
    try {
      const old = JSON.parse(raw) as Record<string, unknown>
      for (const [day, idx] of Object.entries(old)) {
        const id = typeof idx === 'number' ? legacyMap.get(idx) : undefined
        if (/^\d{4}-\d{2}-\d{2}$/.test(day) && id && isValidCardId(id)) {
          if (!state.claims[day]) { state.claims[day] = id; report.migrated++ }
        } else report.skipped.push({ day, legacyIndex: idx })
      }
    } catch { /* 舊資料壞了就不遷移 */ }
  }
  state.migratedLegacy = true
  saveState(storage, state)
  return report
}
