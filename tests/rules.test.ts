import { describe, expect, it } from 'vitest'
import { seededRandom } from '../src/core/rng'
import {
  PASTOR_TABLE, activePeriodCards, drawGeneral, eventState, isPastorDay, phaseOf, pickLetter, pickPastor, type PeriodCard,
} from '../src/demo/rules'

const general = Array.from({ length: 366 }, (_, i) => String(i + 1).padStart(3, '0'))

describe('牧師日與階段（規則 §2）', () => {
  it('2027 年 12 個牧師日，且是每月最後一天', () => {
    const days: string[] = []
    for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) {
      const s = `2027-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      if (new Date(s).getUTCMonth() === m - 1 && isPastorDay(s)) days.push(s)
    }
    expect(days).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30',
      '2027-07-31', '2027-08-31', '2027-09-30', '2027-10-31', '2027-11-30', '2027-12-31'])
  })
  it('閏年 2028 年 2 月的最後一天是 2/29', () => {
    expect(isPastorDay('2028-02-29')).toBe(true)
    expect(isPastorDay('2028-02-28')).toBe(false)
  })
  it('階段：開跑前、進行中、結束後', () => {
    expect(phaseOf('2026-12-31')).toBe('before')
    expect(phaseOf('2027-01-01')).toBe('active')
    expect(phaseOf('2027-12-31')).toBe('active')
    expect(phaseOf('2028-01-01')).toBe('after')
  })
})

describe('牧師卡機率（規則 §4，E7）', () => {
  it('機率表合計 100%', () => {
    expect(PASTOR_TABLE.reduce((s, r) => s + r.p, 0)).toBeCloseTo(1, 10)
  })
  it('抽樣 100,000 次，各卡比例在誤差 ±0.5 個百分點內', () => {
    const rng = seededRandom(20270131)
    const n = 100_000
    const count = new Map<string, number>()
    for (let i = 0; i < n; i++) { const id = pickPastor(rng); count.set(id, (count.get(id) ?? 0) + 1) }
    for (const row of PASTOR_TABLE) expect(Math.abs((count.get(row.cardId) ?? 0) / n - row.p)).toBeLessThan(0.005)
  })
})

describe('每日一般卡（規則 §3，E3、E10、E11）', () => {
  it('連抽 365 天互不重複，且都在 001–366', () => {
    const rng = seededRandom(1)
    const owned = new Set<string>()
    for (let i = 0; i < 365; i++) {
      const r = drawGeneral({ day: '2027-05-05', rng, generalIds: general, owned, periodCards: [] })
      expect(r.repeat).toBe(false)
      expect(owned.has(r.cardId)).toBe(false)
      owned.add(r.cardId)
    }
    expect(owned.size).toBe(365)
    expect([...owned].every((id) => general.includes(id))).toBe(true)
  })
  const period: PeriodCard[] = [{ cardId: '376', start: '2027-03-01', end: '2027-03-14' }]
  it('期間內約 5% 抽到期間卡，且只在期間內', () => {
    const rng = seededRandom(7)
    let hit = 0
    const n = 50_000
    for (let i = 0; i < n; i++) {
      if (drawGeneral({ day: '2027-03-05', rng, generalIds: general, owned: new Set(), periodCards: period }).category === 'period') hit++
    }
    expect(Math.abs(hit / n - 0.05)).toBeLessThan(0.005)
    for (let i = 0; i < 2000; i++) {
      expect(drawGeneral({ day: '2027-03-15', rng, generalIds: general, owned: new Set(), periodCards: period }).category).toBe('general')
      expect(drawGeneral({ day: '2027-02-28', rng, generalIds: general, owned: new Set(), periodCards: period }).category).toBe('general')
    }
  })
  it('已擁有的期間卡不再被選中', () => {
    const rng = seededRandom(9)
    for (let i = 0; i < 3000; i++) {
      const r = drawGeneral({ day: '2027-03-05', rng, generalIds: general, owned: new Set(['376']), periodCards: period })
      expect(r.cardId).not.toBe('376')
    }
  })
  it('進行中的期間卡判斷含頭尾', () => {
    expect(activePeriodCards('2027-03-01', period)).toHaveLength(1)
    expect(activePeriodCards('2027-03-14', period)).toHaveLength(1)
    expect(activePeriodCards('2027-03-15', period)).toHaveLength(0)
  })
  it('極端情況：一般卡全部擁有時允許重複並標記', () => {
    const r = drawGeneral({ day: '2027-05-05', rng: seededRandom(3), generalIds: general, owned: new Set(general), periodCards: [] })
    expect(r.repeat).toBe(true)
  })
})

describe('一日限定時段（規則 §5，E12）', () => {
  const s = Date.parse('2027-02-06T10:00:00+08:00')
  const e = Date.parse('2027-02-06T13:00:00+08:00')
  it('開始前、期間內（含頭尾）、結束後', () => {
    expect(eventState(s - 1, s, e)).toBe('not-started')
    expect(eventState(s, s, e)).toBe('open')
    expect(eventState(e, s, e)).toBe('open')
    expect(eventState(e + 1, s, e)).toBe('expired')
  })
})

describe('天父的信（規則 §8）', () => {
  it('沒有擁有任何卡時回傳 null', () => { expect(pickLetter(new Map(), seededRandom(1))).toBeNull() })
  it('按種類均勻：張數多寡不影響機率', () => {
    const owned = new Map([['001', 1], ['373', 9]])
    const rng = seededRandom(11)
    let a = 0
    const n = 20_000
    for (let i = 0; i < n; i++) if (pickLetter(owned, rng) === '001') a++
    expect(Math.abs(a / n - 0.5)).toBeLessThan(0.02)
  })
})
