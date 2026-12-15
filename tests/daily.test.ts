import { describe, expect, it } from 'vitest'
import { Catalog } from '../src/core/catalog'
import { DailyService, noLock, type ClaimResult } from '../src/core/daily'
import { migrateLegacyDemo } from '../src/core/legacy'
import { LEGACY_DEMO_KEY, loadState, MemoryStorage, STATE_KEY } from '../src/core/store'
import { nextTaipeiMidnight, taipeiDay } from '../src/core/time'
import { makeCard, sampleFile, T } from './helpers'

const catalogOf = (n: number, status: 'approved' | 'draft' = 'approved', mode: 'production' | 'preview' = 'preview') =>
  new Catalog(Array.from({ length: n }, (_, i) => makeCard({ cardId: String(i + 1).padStart(3, '0'), status })), mode)

function make(opts: { catalog?: Catalog; storage?: MemoryStorage; now?: { t: number } } = {}) {
  const now = opts.now ?? { t: T('2026-12-14T10:00:00+08:00') }
  const storage = opts.storage ?? new MemoryStorage()
  const svc = new DailyService({
    storage, catalog: opts.catalog ?? catalogOf(10), clock: () => now.t, locks: noLock, userIdFactory: () => 'user-1',
  })
  return { svc, storage, now }
}
const claimed = (r: ClaimResult) => { if (r.status !== 'claimed' && r.status !== 'already') throw new Error(r.status); return r.cardId }

describe('台北換日', () => {
  it('午夜前後', () => {
    expect(taipeiDay(T('2026-12-14T23:59:59+08:00'))).toBe('2026-12-14')
    expect(taipeiDay(T('2026-12-15T00:00:00+08:00'))).toBe('2026-12-15')
    expect(taipeiDay(Date.parse('2026-12-14T15:59:59Z'))).toBe('2026-12-14')
    expect(taipeiDay(Date.parse('2026-12-14T16:00:00Z'))).toBe('2026-12-15')
  })
  it('下一個午夜', () => {
    expect(nextTaipeiMidnight(T('2026-12-14T10:00:00+08:00'))).toBe(T('2026-12-15T00:00:00+08:00'))
    expect(nextTaipeiMidnight(T('2026-12-14T23:59:59.999+08:00'))).toBe(T('2026-12-15T00:00:00+08:00'))
    expect(nextTaipeiMidnight(T('2026-12-15T00:00:00+08:00'))).toBe(T('2026-12-16T00:00:00+08:00'))
  })
  it('跨年與閏日', () => {
    expect(taipeiDay(T('2027-12-31T23:59:59+08:00'))).toBe('2027-12-31')
    expect(taipeiDay(T('2028-02-28T23:59:59+08:00'))).toBe('2028-02-28')
    expect(taipeiDay(T('2028-02-29T00:00:00+08:00'))).toBe('2028-02-29')
  })
})

describe('目錄：未通過上線閘門不發布', () => {
  it('production 只收通過上線閘門（released）的卡，status 不影響', () => {
    const f = sampleFile()
    f.cards[0]!.released = true
    const prod = new Catalog(f.cards, 'production')
    expect(prod.ids()).toEqual(['023'])
    expect(prod.has('117')).toBe(false)
    const prev = new Catalog(f.cards, 'preview')
    expect(prev.ids()).toEqual(['023', '042', '117', '288'])
  })
  it('目前 4 張樣卡都沒有 released → production 為空', () => {
    expect(new Catalog(sampleFile().cards, 'production').size).toBe(0)
  })
})

describe('每日抽卡', () => {
  it('未確認讀經前不能抽', async () => {
    const { svc } = make()
    expect((await svc.claimToday()).status).toBe('needs-confirmation')
    expect(svc.claimedToday()).toBeNull()
  })

  it('確認後抽到一張並存下卡號；重播只回同一張', async () => {
    const { svc } = make()
    await svc.confirmReading()
    const r = await svc.claimToday()
    expect(r.status).toBe('claimed')
    const id = claimed(r)
    expect(svc.claimedToday()).toBe(id)
    expect((await svc.claimToday())).toEqual({ status: 'already', day: '2026-12-14', cardId: id })
    expect(svc.ownedIds()).toEqual([id])
  })

  it('連點：同時 20 次請求只領 1 張', async () => {
    const { svc, storage } = make()
    await svc.confirmReading()
    let writes = 0
    const real = storage.setItem.bind(storage)
    storage.setItem = (k, v) => { writes++; real(k, v) }
    const results = await Promise.all(Array.from({ length: 20 }, () => svc.claimToday()))
    expect(new Set(results.map(claimed)).size).toBe(1)
    expect(writes).toBe(1) // 只寫入一次
    expect(svc.ownedIds()).toHaveLength(1)
    // 連點結束後再點：回報 already，不再寫入
    expect((await svc.claimToday()).status).toBe('already')
    expect(writes).toBe(1)
  })

  it('重整頁面（新服務實例、同一儲存）拿到同一張，不多領', async () => {
    const a = make()
    await a.svc.confirmReading()
    const id = claimed(await a.svc.claimToday())
    const b = make({ storage: a.storage, now: a.now })
    const r = await b.svc.claimToday()
    expect(r).toEqual({ status: 'already', day: '2026-12-14', cardId: id })
    expect(b.svc.ownedIds()).toEqual([id])
  })

  it('跨分頁競態：兩個分頁在同一狀態各自抽，結果相同（種子決定）', async () => {
    const a = make()
    await a.svc.confirmReading()
    // 模擬兩個分頁都在對方寫入前讀到同一份狀態：各拿一份複製的儲存
    const snapshot = a.storage.getItem(STATE_KEY) as string
    const sA = new MemoryStorage(); sA.setItem(STATE_KEY, snapshot)
    const sB = new MemoryStorage(); sB.setItem(STATE_KEY, snapshot)
    const ra = await make({ storage: sA, now: a.now }).svc.claimToday()
    const rb = await make({ storage: sB, now: a.now }).svc.claimToday()
    expect(claimed(ra)).toBe(claimed(rb))
  })

  it('跨日：新的一天可再領，但需重新確認讀經', async () => {
    const { svc, now } = make()
    await svc.confirmReading()
    const d1 = claimed(await svc.claimToday())
    now.t = T('2026-12-15T00:00:00+08:00')
    expect(svc.today()).toBe('2026-12-15')
    expect(svc.claimedToday()).toBeNull() // 昨天的結果不顯示在今天
    expect((await svc.claimToday()).status).toBe('needs-confirmation')
    await svc.confirmReading()
    const d2 = claimed(await svc.claimToday())
    expect(d2).not.toBe(d1) // 未集滿前不重複
    expect(svc.ownedIds().sort()).toEqual([d1, d2].sort())
  })

  it('23:59:59 確認、00:00:00 才領 → 不能沿用前一天的確認', async () => {
    const { svc, now } = make()
    now.t = T('2026-12-14T23:59:59+08:00')
    await svc.confirmReading()
    now.t = T('2026-12-15T00:00:00+08:00')
    expect((await svc.claimToday()).status).toBe('needs-confirmation')
  })

  it('未集滿前不重複；集滿後可重抽，但收藏以卡號去重', async () => {
    const { svc, now } = make({ catalog: catalogOf(5) })
    const seen: string[] = []
    for (let d = 0; d < 5; d++) {
      now.t = T('2026-12-14T10:00:00+08:00') + d * 86400_000
      await svc.confirmReading()
      seen.push(claimed(await svc.claimToday()))
    }
    expect(new Set(seen).size).toBe(5) // 5 天抽滿 5 張，沒有重複
    now.t += 86400_000
    await svc.confirmReading()
    const again = claimed(await svc.claimToday())
    expect(seen).toContain(again)
    expect(svc.ownedIds()).toHaveLength(5)
  })

  it('稀有度只是卡面屬性：每張被抽到的機會相同', async () => {
    const cards = ['Common', 'Rare', 'Epic', 'Legendary'].map((r, i) => makeCard({ cardId: `00${i + 1}`, rarity: r as never }))
    const counts: Record<string, number> = {}
    for (let u = 0; u < 400; u++) {
      const storage = new MemoryStorage()
      const svc = new DailyService({
        storage, catalog: new Catalog(cards, 'preview'), clock: () => T('2026-12-14T10:00:00+08:00'),
        locks: noLock, userIdFactory: () => `user-${u}`,
      })
      await svc.confirmReading()
      const id = claimed(await svc.claimToday())
      counts[id] = (counts[id] ?? 0) + 1
    }
    for (const id of ['001', '002', '003', '004']) expect(counts[id]).toBeGreaterThan(60) // 期望 100
  })

  it('production 沒有任何已上線的卡 → 空卡池，不領卡', async () => {
    const { svc } = make({ catalog: new Catalog(sampleFile().cards, 'production') })
    await svc.confirmReading()
    expect((await svc.claimToday()).status).toBe('empty-pool')
    expect(svc.ownedIds()).toEqual([])
  })

  it('儲存空間寫入失敗 → 回報錯誤，不當作已領取', async () => {
    const { svc, storage } = make()
    await svc.confirmReading()
    const real = storage.setItem.bind(storage)
    storage.setItem = () => { throw new Error('QuotaExceededError') }
    const r = await svc.claimToday()
    expect(r.status).toBe('storage-error')
    storage.setItem = real
    expect(svc.claimedToday()).toBeNull()
    expect(claimed(await svc.claimToday())).toBeTruthy() // 修好後可再領
  })

  it('收藏只存卡號，不存卡片內容', async () => {
    const { svc, storage } = make()
    await svc.confirmReading(); await svc.claimToday()
    const raw = storage.getItem(STATE_KEY) as string
    expect(raw).not.toMatch(/title|verse|測試卡|起初/)
    const s = JSON.parse(raw)
    expect(Object.values(s.claims).every((v) => /^\d{3}$/.test(v as string))).toBe(true)
  })

  it('production 下未核定卡不顯示在收藏（但卡號保留）', async () => {
    const storage = new MemoryStorage()
    const preview = make({ storage, catalog: catalogOf(3, 'draft', 'preview') })
    await preview.svc.confirmReading()
    const id = claimed(await preview.svc.claimToday())
    const prod = make({ storage, catalog: catalogOf(3, 'draft', 'production'), now: preview.now })
    expect(prod.svc.ownedIds()).toEqual([id])
    expect(prod.svc.visibleOwned()).toEqual([])
  })
})

describe('狀態儲存', () => {
  it('壞掉的資料不吃掉：備份到 .corrupt 後重建', () => {
    const s = new MemoryStorage()
    s.setItem(STATE_KEY, '{oops')
    const st = loadState(s, () => 'new-user')
    expect(st.claims).toEqual({})
    expect(s.getItem(`${STATE_KEY}.corrupt`)).toBe('{oops')
  })
  it('過濾不合法的日期與卡號', () => {
    const s = new MemoryStorage()
    s.setItem(STATE_KEY, JSON.stringify({ schema: 2, userId: 'u', claims: { '2026-12-14': '023', 'bad': '117', '2026-12-15': '999' }, confirmed: {} }))
    expect(loadState(s, () => 'x').claims).toEqual({ '2026-12-14': '023' })
  })
})

describe('舊 Demo 收藏遷移（位置 → 卡號）', () => {
  const legacy = new Map([[0, '023'], [1, '117'], [2, '042'], [3, '288']])
  it('用 legacyIndex 對照，不直接當 ID', () => {
    const s = new MemoryStorage()
    s.setItem(LEGACY_DEMO_KEY, JSON.stringify({ '2026-12-10': 3, '2026-12-11': 0, '2026-12-12': 9, 'x': 1 }))
    const st = loadState(s, () => 'u')
    const rep = migrateLegacyDemo(s, st, legacy)
    expect(st.claims).toEqual({ '2026-12-10': '288', '2026-12-11': '023' })
    expect(rep.migrated).toBe(2)
    expect(rep.skipped.map((x) => x.day).sort()).toEqual(['2026-12-12', 'x'])
  })
  it('只遷移一次，且不覆蓋既有紀錄', () => {
    const s = new MemoryStorage()
    s.setItem(LEGACY_DEMO_KEY, JSON.stringify({ '2026-12-10': 3 }))
    const st = loadState(s, () => 'u')
    st.claims['2026-12-10'] = '117'
    expect(migrateLegacyDemo(s, st, legacy).migrated).toBe(0)
    expect(st.claims['2026-12-10']).toBe('117')
    expect(migrateLegacyDemo(s, st, legacy).already).toBe(true)
  })
})
