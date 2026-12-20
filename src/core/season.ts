import { taipeiDay } from './time'

/**
 * 讀經樂期程（日期一律為台北時間的 "YYYY-MM-DD"）。
 * 設定放在 public/data/season.json，改日期或異色版機率不必動程式。
 */
export interface SeasonConfig {
  id: string
  startDay: string
  endDay: string
  pastor: {
    /** 是否啟用「每月最後一天抽牧師卡」。牧師卡卡池為空時，月底自動照一般卡抽。 */
    enabled: boolean
    /** 異色版的卡號（最低機率）。 */
    altIds: string[]
    /** 異色版出現的機率（百分比，0–100）。 */
    altPct: number
  }
}

export type SeasonPhase = 'pre' | 'active' | 'post'

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

/** 台北日期字串 → 以 UTC 午夜表示的天數（只用來做日期加減，與時區無關）。 */
const dayIndex = (d: string): number => Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY_MS)

export const PASTOR_ID_RE = /^P\d{2}$/
export const isPastorId = (id: string): boolean => PASTOR_ID_RE.test(id)

/** 檢查並整理 season.json；格式不對回傳 null（網站就當作沒有期程，維持每日一抽）。 */
export function parseSeason(raw: unknown): SeasonConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const p = (r.pastor ?? {}) as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.startDay !== 'string' || typeof r.endDay !== 'string') return null
  if (!DAY_RE.test(r.startDay) || !DAY_RE.test(r.endDay) || Number.isNaN(Date.parse(r.startDay)) || Number.isNaN(Date.parse(r.endDay))) return null
  if (dayIndex(r.endDay) < dayIndex(r.startDay)) return null
  const altIds = Array.isArray(p.altIds) ? p.altIds.filter((x): x is string => typeof x === 'string' && isPastorId(x)) : []
  const altPct = typeof p.altPct === 'number' && p.altPct >= 0 && p.altPct <= 100 ? p.altPct : 5
  return { id: r.id, startDay: r.startDay, endDay: r.endDay, pastor: { enabled: p.enabled !== false, altIds, altPct } }
}

export function seasonPhase(s: SeasonConfig, day: string): SeasonPhase {
  if (day < s.startDay) return 'pre'
  if (day > s.endDay) return 'post'
  return 'active'
}

/** 活動總天數（含頭尾）。2027-01-01 到 04-30 是 120 天。 */
export function seasonLength(s: SeasonConfig): number { return dayIndex(s.endDay) - dayIndex(s.startDay) + 1 }

/** 讀經第幾天（第一天＝1）。活動開始前回傳 0；結束後回傳大於總天數的數字。 */
export function seasonDayNumber(s: SeasonConfig, day: string): number {
  return Math.max(0, dayIndex(day) - dayIndex(s.startDay) + 1)
}

/** 距離活動開始還有幾天（開始當天或之後為 0）。 */
export function daysUntilStart(s: SeasonConfig, day: string): number {
  return Math.max(0, dayIndex(s.startDay) - dayIndex(day))
}

/** 這一天是不是當月最後一天。 */
export function isLastDayOfMonth(day: string): boolean {
  return taipeiDay((dayIndex(day) + 1) * DAY_MS) .slice(0, 7) !== day.slice(0, 7)
}

/** 距離當月最後一天還有幾天（今天就是最後一天＝0）。 */
export function daysToMonthEnd(day: string): number {
  const [y, m] = day.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return last - Number(day.slice(8, 10))
}

/** 活動第一天算起的第幾天位移（第一天＝0）；可為負數。 */
export function dayOffset(s: SeasonConfig, day: string): number { return dayIndex(day) - dayIndex(s.startDay) }
/** dayOffset 的反運算。 */
export function dayFromOffset(s: SeasonConfig, n: number): string { return taipeiDay((dayIndex(s.startDay) + n) * DAY_MS + DAY_MS / 2) }

/** 把「某個台北日期」換成當天中午的時間戳（模擬日期用）。 */
export function noonOf(day: string): number { return Date.parse(`${day}T12:00:00+08:00`) }

/**
 * 牧師卡抽法：以 altPct 的機率抽異色版，其餘在一般牧師卡中平均抽；
 * 沒有異色版（或沒有一般牧師卡）時，在現有的牧師卡裡平均抽。rnd 為 [0,1) 的亂數函式。
 */
export function pickPastor(ids: readonly string[], s: SeasonConfig, rnd: () => number): string | null {
  if (ids.length === 0) return null
  const alt = ids.filter((i) => s.pastor.altIds.includes(i))
  const normal = ids.filter((i) => !s.pastor.altIds.includes(i))
  if (alt.length === 0 || normal.length === 0) return ids[Math.floor(rnd() * ids.length)]!
  if (rnd() * 100 < s.pastor.altPct) return alt[Math.floor(rnd() * alt.length)]!
  return normal[Math.floor(rnd() * normal.length)]!
}
