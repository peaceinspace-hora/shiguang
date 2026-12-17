/**
 * 抽卡規則的參考實作（純函式、不依賴 DOM），對應 docs/draw-rules-v01.md。
 * 用途：①示範版的「模擬伺服器」使用；②工程師可以拿它對照自己的實作與測試案例。
 * 亂數一律由呼叫端傳入（rng 回傳 [0,1)），所以測試可以固定結果。
 */
import type { CardId } from '../core/types'

export const START_DAY = '2027-01-01'
export const END_DAY = '2027-12-31'
export const PERIOD_ROLL = 0.05

export type Phase = 'before' | 'active' | 'after'
export type Rng = () => number

/** 牧師卡機率表（規則 §4）。順序與卡號對應，合計 100%。 */
export const PASTOR_TABLE: ReadonlyArray<{ cardId: CardId; p: number }> = [
  { cardId: '367', p: 0.15 }, { cardId: '368', p: 0.15 }, { cardId: '369', p: 0.15 },
  { cardId: '370', p: 0.15 }, { cardId: '371', p: 0.15 }, { cardId: '372', p: 0.15 },
  { cardId: '373', p: 0.08 }, { cardId: '374', p: 0.02 },
]

export interface PeriodCard { cardId: CardId; start: string; end: string }

/** 台北日期字串 → 該月最後一天？（牧師日，規則 §2；不寫死日期，2028 年 2 月自然是 2/29）*/
export function isPastorDay(day: string): boolean {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return d === new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** 活動階段：開跑前／進行中／結束後（規則 §2、§10）。 */
export function phaseOf(day: string): Phase {
  if (day < START_DAY) return 'before'
  if (day > END_DAY) return 'after'
  return 'active'
}

/** 牧師卡：每次獨立，不排除已擁有（規則 §4）。 */
export function pickPastor(rng: Rng): CardId {
  let r = rng()
  for (const row of PASTOR_TABLE) { if (r < row.p) return row.cardId; r -= row.p }
  return PASTOR_TABLE[PASTOR_TABLE.length - 1]!.cardId
}

/** 目前進行中（含頭尾）的期間限定卡。 */
export function activePeriodCards(day: string, all: readonly PeriodCard[]): PeriodCard[] {
  return all.filter((c) => c.start <= day && day <= c.end)
}

export interface GeneralDrawInput {
  day: string
  rng: Rng
  /** 001–366 */
  generalIds: readonly CardId[]
  /** 此會友已擁有的全部卡號（含期間限定卡）*/
  owned: ReadonlySet<CardId>
  periodCards: readonly PeriodCard[]
  /** 期間卡每日機率，規則固定 5%；示範版可調高 */
  periodRoll?: number
}
export interface GeneralDrawResult { cardId: CardId; category: 'general' | 'period'; repeat: boolean }

const pickUniform = <T,>(list: readonly T[], rng: Rng): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))]!

/** 每日一般抽卡（規則 §3）：先擲期間卡，再從尚未擁有的一般卡均勻抽。 */
export function drawGeneral(i: GeneralDrawInput): GeneralDrawResult {
  const open = activePeriodCards(i.day, i.periodCards).filter((c) => !i.owned.has(c.cardId))
  if (open.length > 0 && i.rng() < (i.periodRoll ?? PERIOD_ROLL)) {
    return { cardId: pickUniform(open, i.rng).cardId, category: 'period', repeat: false }
  }
  const pool = i.generalIds.filter((id) => !i.owned.has(id))
  if (pool.length === 0) return { cardId: pickUniform(i.generalIds, i.rng), category: 'general', repeat: true }
  return { cardId: pickUniform(pool, i.rng), category: 'general', repeat: false }
}

export type EventState = 'open' | 'not-started' | 'expired'
/** 一日限定活動時段判斷（規則 §5）。時間以毫秒時間戳比較，含頭尾。 */
export function eventState(nowMs: number, startMs: number, endMs: number): EventState {
  if (nowMs < startMs) return 'not-started'
  if (nowMs > endMs) return 'expired'
  return 'open'
}

/** 天父的信：按「種類」均勻抽（同一張抽到幾次都只算一種；規則 §8）。 */
export function pickLetter(owned: ReadonlyMap<CardId, number>, rng: Rng): CardId | null {
  const kinds = [...owned.keys()].sort()
  return kinds.length === 0 ? null : pickUniform(kinds, rng)
}
