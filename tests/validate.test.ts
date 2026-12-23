import { describe, expect, it } from 'vitest'
import { BOOKS, findSimplified, parseReference } from '../src/core/bible'
import { allCardIds, isValidCardId, validateCardsFile } from '../src/core/validate'
import { file, makeCard, sampleFile } from './helpers'

const codes = (r: ReturnType<typeof validateCardsFile>) => r.issues.map((i) => i.code)

describe('聖經書卷表', () => {
  it('66 卷、共 1189 章', () => {
    expect(BOOKS).toHaveLength(66)
    expect(BOOKS.reduce((n, [, c]) => n + c, 0)).toBe(1189)
  })
  it('書名互不重複', () => expect(new Set(BOOKS.map(([n]) => n)).size).toBe(66))
})

describe('parseReference 出處解析', () => {
  it.each([
    '詩篇 23:1', '以斯帖記 4:14 下', '出埃及記 14:14', '馬可福音 4:39 下', '約翰福音 3:16-17',
    '馬可福音 4:35-41', '詩篇 23:1、4', '羅馬書 8:38-39', '約翰一書 4:8', '猶大書 1:24', '詩篇 119:105',
    '路加福音 1:46-2:7', '馬可福音 4:39 下（節錄）', '路加福音 1:38 中（節錄）', '詩篇 27:1 上（節錄）',
    '創世記 21:6a', '創世記 21:6b', '路加福音 22:19b', '帖撒羅尼迦前書 5:16-18',
  ])('接受 %s', (r) => expect(parseReference(r).ok).toBe(true))

  it.each([
    ['', '出處為空'], ['詩篇', '格式'], ['詩篇 151:1', '只有 150 章'], ['約翰福音 22:1', '只有 21 章'],
    ['不存在書 1:1', '找不到書卷'], ['詩篇 23:0', '從 1 開始'], ['詩篇 23:5-2', '顛倒'],
    ['耶和华 1:1', '找不到書卷'], ['約翰二書 2:1', '只有 1 章'],
  ])('拒絕 %j', (r, why) => {
    const res = parseReference(r)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.reason).toContain(why)
  })
  it('回傳章節資訊', () => {
    const r = parseReference('馬可福音 4:35-41')
    expect(r).toMatchObject({ ok: true, ref: { book: '馬可福音', chapter: 4, verseStart: 35, verseEnd: 41 } })
  })
})

describe('簡體偵測', () => {
  it('抓到簡體、放過繁體', () => {
    expect(findSimplified('耶和华是我的牧者')).toEqual(['华'])
    expect(findSimplified('耶和華是我的牧者，我必不致缺乏。')).toEqual([])
    expect(findSimplified('王后以斯帖')).toEqual([]) // 「后」繁體也用
    expect(findSimplified('山谷與幽谷')).toEqual([]) // 「谷」繁體本來就有（山谷）
  })
})

describe('validateCardsFile', () => {
  it('現有 cards-v01.json 通過（只有來源網址警告）', () => {
    const r = validateCardsFile(sampleFile())
    expect(r.ok).toBe(true)
    expect(r.stats.total).toBe(4)
    expect(r.stats.byRarity).toEqual({ Common: 1, Rare: 1, Epic: 1, Legendary: 1 })
    expect(new Set(codes(r))).toEqual(new Set(['SOURCE_EMPTY']))
  })

  it('卡號：範圍 001–366、三位字串', () => {
    expect(isValidCardId('001')).toBe(true)
    expect(isValidCardId('366')).toBe(true)
    for (const bad of ['000', '367', '1', '0001', '12a', 23, null, '']) expect(isValidCardId(bad)).toBe(false)
    expect(codes(validateCardsFile(file(makeCard({ cardId: '000' }))))).toContain('ID_RANGE')
    expect(codes(validateCardsFile(file(makeCard({ cardId: '367' }))))).toContain('ID_RANGE')
    expect(codes(validateCardsFile(file(makeCard({ cardId: '23' }))))).toContain('ID_FORMAT')
    expect(codes(validateCardsFile(file(makeCard({ cardId: 23 as unknown as string }))))).toContain('ID_TYPE')
  })

  it('卡號唯一', () => {
    const r = validateCardsFile(file(makeCard({ cardId: '005' }), makeCard({ cardId: '005', title: '另一張' })))
    expect(codes(r)).toContain('ID_DUP')
    expect(r.ok).toBe(false)
  })

  it('稀有度與狀態只能用規定值（區分大小寫）', () => {
    expect(codes(validateCardsFile(file(makeCard({ rarity: 'common' as never }))))).toContain('RARITY')
    expect(codes(validateCardsFile(file(makeCard({ rarity: 'Mythic' as never }))))).toContain('RARITY')
    expect(codes(validateCardsFile(file(makeCard({ status: 'published' as never }))))).toContain('STATUS')
  })

  it('版本固定 CUV', () => {
    expect(codes(validateCardsFile(file(makeCard({ version: 'NIV' as never }))))).toContain('VERSION')
  })

  it('必填文字不可為空', () => {
    for (const f of ['title', 'reference', 'verse', 'line', 'scene'] as const) {
      const r = validateCardsFile(file(makeCard({ [f]: '  ' })))
      expect(r.errors.some((e) => e.field === f), f).toBe(true)
    }
  })

  it('缺欄位 / 欄位型別錯', () => {
    const c = makeCard() as unknown as Record<string, unknown>
    delete c.line
    expect(codes(validateCardsFile({ schemaVersion: 1, cards: [c] }))).toContain('FIELD_MISSING')
    expect(codes(validateCardsFile(file(makeCard({ verse: 5 as never }))))).toContain('FIELD_TYPE')
  })

  it('出處格式與章數', () => {
    expect(codes(validateCardsFile(file(makeCard({ reference: '詩篇 151:1' }))))).toContain('REFERENCE')
    expect(codes(validateCardsFile(file(makeCard({ reference: 'Psalm 23:1' }))))).toContain('REFERENCE')
  })

  it('簡體字被擋下', () => {
    const r = validateCardsFile(file(makeCard({ verse: '耶和华是我的牧者，我必不致缺乏。' })))
    expect(codes(r)).toContain('SIMPLIFIED')
    expect(r.ok).toBe(false)
  })

  it('legacyIndex 必須是非負整數且唯一', () => {
    expect(codes(validateCardsFile(file(makeCard({ legacyIndex: -1 }))))).toContain('LEGACY_INDEX')
    expect(codes(validateCardsFile(file(makeCard({ legacyIndex: 1.5 }))))).toContain('LEGACY_INDEX')
    const r = validateCardsFile(file(makeCard({ cardId: '001', legacyIndex: 0 }), makeCard({ cardId: '002', legacyIndex: 0 })))
    expect(codes(r)).toContain('LEGACY_DUP')
  })

  it('approved 必須有來源網址；草稿只警告；http 只提醒', () => {
    const draft = validateCardsFile(file(makeCard({ sourceUrl: '' })))
    expect(draft.ok).toBe(true)
    expect(codes(draft)).toContain('SOURCE_EMPTY')
    const appr = validateCardsFile(file(makeCard({ status: 'approved', sourceUrl: '' })))
    expect(appr.ok).toBe(false)
    expect(codes(appr)).toContain('SOURCE_MISSING')
    expect(codes(validateCardsFile(file(makeCard({ sourceUrl: 'not a url' }))))).toContain('SOURCE_URL')
    const http = validateCardsFile(file(makeCard({ sourceUrl: 'http://x.example/1' })))
    expect(http.ok).toBe(true) // http 來源可用，只提醒改 https
    expect(codes(http)).toContain('SOURCE_HTTP')
    expect(validateCardsFile(file(makeCard({ status: 'approved', sourceUrl: 'https://example.org/a' }))).ok).toBe(true)
  })

  it('Legendary 需有場景動作：草稿警告、核定報錯', () => {
    const d = validateCardsFile(file(makeCard({ rarity: 'Legendary', motion: '' })))
    expect(d.ok).toBe(true)
    expect(codes(d)).toContain('MOTION_EMPTY')
    const a = validateCardsFile(file(makeCard({ rarity: 'Legendary', motion: '', status: 'approved', sourceUrl: 'https://example.org' })))
    expect(codes(a)).toContain('MOTION_REQUIRED')
  })

  it('根層與 cards 結構錯誤', () => {
    expect(validateCardsFile(null).ok).toBe(false)
    expect(validateCardsFile([]).ok).toBe(false)
    expect(codes(validateCardsFile({ schemaVersion: 2, cards: [] }))).toContain('SCHEMA_VERSION')
    expect(codes(validateCardsFile({ schemaVersion: 1, cards: {} }))).toContain('CARDS_ARRAY')
  })

  it('--complete：必須 001–366 全到齊', () => {
    const none = validateCardsFile(sampleFile(), { complete: true })
    expect(none.ok).toBe(false)
    expect(codes(none)).toEqual(expect.arrayContaining(['TOTAL', 'MISSING_IDS']))
    const ids = allCardIds()
    expect(ids).toHaveLength(366)
    const full = file(...ids.map((id) => makeCard({ cardId: id, reference: `詩篇 ${(Number(id) % 150) + 1}:${(Number(id) % 20) + 1}` })))
    expect(validateCardsFile(full, { complete: true }).ok).toBe(true)
    full.cards.pop()
    expect(validateCardsFile(full, { complete: true }).ok).toBe(false)
  })

  it('不修改輸入、不改審稿狀態', () => {
    const f = sampleFile()
    const before = JSON.stringify(f)
    validateCardsFile(f)
    expect(JSON.stringify(f)).toBe(before)
  })
})
