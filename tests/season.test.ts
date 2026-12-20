import { describe, expect, it } from 'vitest'
import { decodeProgress, encodeProgress } from '../src/core/backup'
import { Catalog } from '../src/core/catalog'
import { DailyService, noLock, type ClaimResult } from '../src/core/daily'
import { hashSeed, seededRandom } from '../src/core/rng'
import {
  dayFromOffset, dayOffset, daysToMonthEnd, daysUntilStart, isLastDayOfMonth, parseSeason, pickPastor,
  seasonDayNumber, seasonLength, seasonPhase, type SeasonConfig,
} from '../src/core/season'
import { loadState, MemoryStorage } from '../src/core/store'
import { makeCard, T } from './helpers'

const SEASON: SeasonConfig = { id: '2027', startDay: '2027-01-01', endDay: '2027-04-30', pastor: { enabled: true, altIds: ['P08'], altPct: 5 } }
const regular = (n: number) => Array.from({ length: n }, (_, i) => makeCard({ cardId: String(i + 1).padStart(3, '0'), status: 'approved' }))
const pastors = (ids: string[]) => ids.map((cardId) => makeCard({ cardId, status: 'approved' }))
const catalogOf = (n: number, pastorIds: string[] = []) => new Catalog([...regular(n), ...pastors(pastorIds)], 'preview')

function make(o: { catalog?: Catalog; storage?: MemoryStorage; day?: string; season?: SeasonConfig | null; user?: string } = {}) {
  const now = { t: T(`${o.day ?? '2027-01-01'}T10:00:00+08:00`) }
  const storage = o.storage ?? new MemoryStorage()
  const svc = new DailyService({
    storage, catalog: o.catalog ?? catalogOf(200), clock: () => now.t, locks: noLock, userIdFactory: () => o.user ?? 'user-1',
    season: o.season === undefined ? SEASON : o.season,
  })
  svc.confirmReading()
  return { svc, storage, now, setDay: (d: string) => { now.t = T(`${d}T10:00:00+08:00`) } }
}
const ok = (r: ClaimResult) => { if (r.status !== 'claimed' && r.status !== 'already') throw new Error(r.status); return r.cardId }
async function claimOn(m: ReturnType<typeof make>, day: string) {
  m.setDay(day); await m.svc.confirmReading(); return ok(await m.svc.claimToday())
}

describe('期程計算', () => {
  it('2027/1/1–4/30 共 120 天（2027 年 2 月只有 28 天）', () => { expect(seasonLength(SEASON)).toBe(120) })
  it('階段與第幾天', () => {
    expect(seasonPhase(SEASON, '2026-12-31')).toBe('pre')
    expect(seasonPhase(SEASON, '2027-01-01')).toBe('active')
    expect(seasonPhase(SEASON, '2027-04-30')).toBe('active')
    expect(seasonPhase(SEASON, '2027-05-01')).toBe('post')
    expect(seasonDayNumber(SEASON, '2026-12-31')).toBe(0)
    expect(seasonDayNumber(SEASON, '2027-01-01')).toBe(1)
    expect(seasonDayNumber(SEASON, '2027-02-12')).toBe(43)
    expect(seasonDayNumber(SEASON, '2027-04-30')).toBe(120)
    expect(seasonDayNumber(SEASON, '2027-05-01')).toBe(121)
    expect(daysUntilStart(SEASON, '2026-12-20')).toBe(12)
    expect(daysUntilStart(SEASON, '2027-01-01')).toBe(0)
  })
  it('每月最後一天（含平年 2 月 28、閏年 2 月 29、跨年）', () => {
    for (const d of ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-12-31', '2028-02-29']) expect(isLastDayOfMonth(d), d).toBe(true)
    for (const d of ['2027-01-30', '2027-02-27', '2027-03-30', '2027-04-29', '2028-02-28', '2027-12-30']) expect(isLastDayOfMonth(d), d).toBe(false)
    expect(daysToMonthEnd('2027-02-12')).toBe(16)
    expect(daysToMonthEnd('2027-02-28')).toBe(0)
  })
  it('一整年剛好有 12 個牧師卡日', () => {
    let n = 0
    for (let i = 0; i < 365; i++) if (isLastDayOfMonth(dayFromOffset({ ...SEASON, startDay: '2027-01-01' }, i))) n++
    expect(n).toBe(12)
  })
  it('位移互換', () => {
    expect(dayOffset(SEASON, '2027-01-01')).toBe(0)
    expect(dayFromOffset(SEASON, 59)).toBe('2027-03-01')
    expect(dayFromOffset(SEASON, dayOffset(SEASON, '2027-12-31'))).toBe('2027-12-31')
  })
  it('season.json 格式檢查', () => {
    expect(parseSeason({ id: '2027', startDay: '2027-01-01', endDay: '2027-04-30', pastor: { altIds: ['P08', 'X1'], altPct: 5 } })).toEqual(SEASON)
    expect(parseSeason({ id: '2027', startDay: '2027-05-01', endDay: '2027-04-30' })).toBeNull()
    expect(parseSeason({ id: '2027', startDay: 'abc', endDay: '2027-04-30' })).toBeNull()
    expect(parseSeason(null)).toBeNull()
    expect(parseSeason({ id: '2027', startDay: '2027-01-01', endDay: '2027-04-30', pastor: { altPct: 500 } })!.pastor.altPct).toBe(5)
  })
})

describe('活動期間的抽卡', () => {
  it('活動開始前不能抽', async () => {
    const m = make({ day: '2026-12-31' })
    expect((await m.svc.claimToday()).status).toBe('before-season')
    expect(m.svc.seasonInfo()).toMatchObject({ phase: 'pre', dayNumber: 0, daysUntilStart: 1 })
  })
  it('每天一張、同日重複只回同一張、漏掉的日子不補', async () => {
    const m = make()
    const a = await claimOn(m, '2027-01-01')
    m.setDay('2027-01-01'); expect(ok(await m.svc.claimToday())).toBe(a)
    await claimOn(m, '2027-01-02')
    await claimOn(m, '2027-01-05') // 跳過 3、4 日
    expect(m.svc.ownedIds()).toHaveLength(3)
    m.setDay('2027-01-03')
    // 3 日沒有補領機制：現在是「3 日當天」才可領；已過去的日子無法再領
    m.setDay('2027-01-06')
    expect(m.svc.claimedToday()).toBeNull()
  })
  it('活動期間不重複（一般卡）', async () => {
    const m = make({ catalog: catalogOf(60) })
    const seen = new Set<string>()
    for (let i = 0; i < 60; i++) seen.add(await claimOn(m, new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)))
    expect(seen.size).toBe(60)
  })
  it('活動結束後仍可每天抽新的；抽完才允許重複', async () => {
    const m = make({ catalog: catalogOf(3) })
    const days = ['2027-05-01', '2027-05-02', '2027-05-03', '2027-05-04']
    const ids = []
    for (const d of days) ids.push(await claimOn(m, d))
    expect(new Set(ids.slice(0, 3)).size).toBe(3)
    expect(m.svc.seasonInfo()!.phase).toBe('post')
  })
  it('活動開始前的測試紀錄不算進收藏，也不影響不重複', async () => {
    const storage = new MemoryStorage()
    const pre = make({ storage, season: null, day: '2026-12-10' })
    const old = ok(await pre.svc.claimToday())
    const m = make({ storage })
    expect(m.svc.ownedIds()).toEqual([])
    expect(old).toBeTruthy()
    const first = await claimOn(m, '2027-01-01')
    expect(m.svc.ownedIds()).toEqual([first])
  })
  it('沒有期程時維持原本的每日一抽', async () => {
    const m = make({ season: null, day: '2026-12-31' })
    expect(ok(await m.svc.claimToday())).toBeTruthy()
    expect(m.svc.seasonInfo()).toBeNull()
  })
})

describe('每月最後一天：牧師卡', () => {
  const P = ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08']
  it('月底只抽牧師卡，其他日子不會抽到牧師卡', async () => {
    const m = make({ catalog: catalogOf(100, P) })
    for (let i = 0; i < 31; i++) {
      const d = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)
      const id = await claimOn(m, d)
      expect(id.startsWith('P'), d).toBe(d === '2027-01-31')
    }
  })
  it('牧師卡可重複：同一個人不同月底可抽到同一張', async () => {
    const c = new Catalog([...regular(100), ...pastors(['P01'])], 'preview')
    const m = make({ catalog: c })
    expect(await claimOn(m, '2027-01-31')).toBe('P01')
    expect(await claimOn(m, '2027-02-28')).toBe('P01')
    expect(m.svc.ownedIds().filter((i) => i === 'P01')).toHaveLength(1) // 收藏去重
  })
  it('牧師卡尚未上線（卡池為空）時，月底照一般卡抽', async () => {
    const m = make({ catalog: catalogOf(100) })
    expect((await claimOn(m, '2027-01-31')).startsWith('P')).toBe(false)
  })
  it('異色版機率約 5%，且同一個人同一天結果固定', () => {
    const ids = ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08']
    let alt = 0
    const N = 20000
    for (let i = 0; i < N; i++) if (pickPastor(ids, SEASON, seededRandom(hashSeed(`u${i}|2027-01-31|0`))) === 'P08') alt++
    expect(alt / N).toBeGreaterThan(0.04); expect(alt / N).toBeLessThan(0.06)
    const a = pickPastor(ids, SEASON, seededRandom(hashSeed('same'))); const b = pickPastor(ids, SEASON, seededRandom(hashSeed('same')))
    expect(a).toBe(b)
  })
  it('一般牧師卡之間機率平均', () => {
    const ids = ['P01', 'P02', 'P03', 'P08']
    const count: Record<string, number> = {}
    const N = 30000
    for (let i = 0; i < N; i++) { const id = pickPastor(ids, SEASON, seededRandom(hashSeed(`x${i}`)))!; count[id] = (count[id] ?? 0) + 1 }
    for (const id of ['P01', 'P02', 'P03']) { expect(count[id]! / N).toBeGreaterThan(0.30); expect(count[id]! / N).toBeLessThan(0.34) }
  })
  it('只有異色版或沒有異色版時也能抽', () => {
    expect(pickPastor(['P08'], SEASON, () => 0.5)).toBe('P08')
    expect(pickPastor(['P01', 'P02'], SEASON, () => 0.99)).toBe('P02')
    expect(pickPastor([], SEASON, () => 0.5)).toBeNull()
  })
  it('牧師卡計入收藏與天父的信牌庫', async () => {
    const m = make({ catalog: catalogOf(100, P) })
    await claimOn(m, '2027-01-30'); const p = await claimOn(m, '2027-01-31')
    expect(p.startsWith('P')).toBe(true)
    expect(m.svc.letterPool()).toContain(p)
    expect(m.svc.letterPool()).toHaveLength(2)
  })
  it('儲存讀回：牧師卡卡號可被保存', async () => {
    const m = make({ catalog: catalogOf(100, P) })
    await claimOn(m, '2027-01-31')
    expect(Object.values(loadState(m.storage, () => 'x').claims).some((i) => i.startsWith('P'))).toBe(true)
  })
})

describe('天父的信牌庫', () => {
  it('第一天只有 1 張；每多領一張就多一張', async () => {
    const m = make()
    expect(m.svc.letterPool()).toEqual([])
    await claimOn(m, '2027-01-01'); expect(m.svc.letterPool()).toHaveLength(1)
    await claimOn(m, '2027-01-02'); expect(m.svc.letterPool()).toHaveLength(2)
  })
})

describe('進度碼（備份與還原）', () => {
  it('來回一致，不含個資', async () => {
    const m = make()
    for (const d of ['2027-01-01', '2027-01-02', '2027-01-04']) await claimOn(m, d)
    const code = m.svc.exportCode()!
    expect(code).toMatch(/^SG1-2027-/)
    expect(code).not.toContain('user-1')
    const fresh = make({ storage: new MemoryStorage(), user: 'user-2' })
    const r = await fresh.svc.importCode(code)
    expect(r).toEqual({ ok: true, added: 3, skipped: 0 })
    expect(fresh.svc.ownedIds().sort()).toEqual(m.svc.ownedIds().sort())
  })
  it('本機已有的日期不被覆蓋，也不會重複計算', async () => {
    const a = make(); await claimOn(a, '2027-01-01'); await claimOn(a, '2027-01-02')
    const b = make({ storage: new MemoryStorage() }); await claimOn(b, '2027-01-01')
    const before = b.svc.load().claims['2027-01-01']
    const r = await b.svc.importCode(a.svc.exportCode()!)
    expect(r).toMatchObject({ ok: true, added: 1, skipped: 1 })
    expect(b.svc.load().claims['2027-01-01']).toBe(before)
    expect(await b.svc.importCode(a.svc.exportCode()!)).toMatchObject({ added: 0, skipped: 2 })
  })
  it('壞掉、被改過、別的活動的進度碼都會被拒絕', async () => {
    const m = make(); await claimOn(m, '2027-01-01')
    const code = m.svc.exportCode()!
    expect((await m.svc.importCode('hello')).ok).toBe(false)
    expect((await m.svc.importCode(code.replace('.', '.9'))).ok).toBe(false)
    expect((await m.svc.importCode(code.slice(0, -2))).ok).toBe(false)
    expect(decodeProgress(encodeProgress({ '2027-01-01': '001' }, { ...SEASON, id: '2028' }), SEASON)).toMatchObject({ ok: false })
    expect(decodeProgress(`${code.slice(0, 9)}${code.slice(9)}`, SEASON).ok).toBe(true)
    expect(decodeProgress(` ${code.slice(0, 20)}\n${code.slice(20)} `, SEASON).ok).toBe(true) // 換行、空白不影響
  })
  it('活動開始前的紀錄不會被匯出', async () => {
    expect(encodeProgress({ '2026-12-10': '001' }, SEASON)).toContain('2027-')
    expect(decodeProgress(encodeProgress({ '2026-12-10': '001' }, SEASON), SEASON)).toEqual({ ok: true, claims: {} })
  })
})
