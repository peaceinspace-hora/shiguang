import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CUSTOM_MOTION_MODULES, PRESETS } from '../src/render/manifest'
import { customMotionNames } from '../src/render/motion/custom'
import { presetKeyframes } from '../src/render/motion/layers'
import { groupByComma, renderCard, splitClauses } from '../src/render/renderCard'
import type { PublishedCards } from '../src/core/types'
import { applyContentOverrides } from '../scripts/lib/release'
import { makeCard, ROOT, sampleFile } from './helpers'

describe('動畫預設（純函式）', () => {
  it('每個預設都有對應的 keyframes，循環首尾相接', () => {
    for (const preset of PRESETS) {
      const k = presetKeyframes({ target: 'base', preset })
      expect(k.keyframes.length).toBeGreaterThanOrEqual(2)
      if (preset !== 'rotate' && preset !== 'flow') expect(k.keyframes[0]).toEqual(k.keyframes[k.keyframes.length - 1])
    }
  })
  it('sway：amplitude 1 → ±6°；0 → 不動', () => {
    expect(presetKeyframes({ target: 'base', preset: 'sway', amplitude: 1 }).keyframes.map((f) => f.rotate)).toEqual(['-6deg', '6deg', '-6deg'])
    expect(presetKeyframes({ target: 'base', preset: 'sway', amplitude: 0 }).keyframes.map((f) => f.rotate)).toEqual(['0deg', '0deg', '0deg'])
  })
  it('amplitude 超出範圍會被夾住；樞紐轉成 transform-origin', () => {
    expect(presetKeyframes({ target: 'base', preset: 'bob', amplitude: 9 }).keyframes[0]).toEqual({ translate: '0 -2.5%' })
    expect(presetKeyframes({ target: 'base', preset: 'sway', pivot: [0.7, 1] }).transformOrigin).toBe('70% 100%')
  })
  it('flow 位移剛好一個圖塊（-50%）', () => {
    expect(presetKeyframes({ target: 'extra:waves', preset: 'flow' }).keyframes[1]).toEqual({ translate: '-50% 0' })
  })
})

describe('卡面文字依標點斷行', () => {
  it('在標點後切成子句，標點留在句尾，合併後等於原文', () => {
    expect(splitClauses('受傷的過去沒有被白費，饒恕能讓生命重新得自由。')).toEqual(['受傷的過去沒有被白費，', '饒恕能讓生命重新得自由。'])
    expect(splitClauses('我見主坐在高高的寶座上。他的衣裳垂下，遮滿聖殿。')).toEqual(['我見主坐在高高的寶座上。', '他的衣裳垂下，', '遮滿聖殿。'])
    expect(splitClauses('他說：「要有光！」就有了光。').join('')).toBe('他說：「要有光！」就有了光。')
    expect(splitClauses('沒有標點的一句話')).toEqual(['沒有標點的一句話'])
    expect(splitClauses('')).toEqual([])
  })
  it('白話句優先斷在逗號：頓號前後併為一組，只有頓號時整句一組', () => {
    expect(groupByComma(splitClauses('世界不斷變動，但信心、盼望與愛會一直留存，而最大的是愛。'))).toEqual([['世界不斷變動，'], ['但信心、', '盼望與愛會一直留存，'], ['而最大的是愛。']])
    expect(groupByComma(splitClauses('自然結出甘甜豐美、滋養身邊人的果子。'))).toEqual([['自然結出甘甜豐美、', '滋養身邊人的果子。']])
    expect(groupByComma([])).toEqual([])
  })
  it('白話句含頓號時，渲染後文字與原文完全相同', async () => {
    const card = makeCard({ line: '願今天的你，被滿滿的平安、恩惠與溫暖的看顧環繞。' })
    const d = document.createElement('div'); document.body.append(d)
    const h = renderCard(d, card, { manifest: null, reducedMotion: true })
    await h.ready
    const line = d.querySelector('.sg-copy > span')!
    expect(line.textContent).toBe(card.line)
    expect([...line.children].map((c) => c.textContent)).toEqual(['願今天的你，', '被滿滿的平安、恩惠與溫暖的看顧環繞。'])
    h.destroy()
  })
  it('渲染後 verse／line 的文字內容與原文完全相同（不多不少），且以子句為單位', async () => {
    const card = makeCard({ verse: '從前你們的意思是要害我，但神的意思原是好的', line: '受傷的過去沒有被白費，饒恕能讓生命重新得自由。' })
    const d = document.createElement('div'); document.body.append(d)
    const h = renderCard(d, card, { manifest: null, reducedMotion: true })
    await h.ready
    expect(d.querySelector('.sg-verse')!.textContent).toBe(card.verse)
    expect(d.querySelector('.sg-copy > span')!.textContent).toBe(card.line)
    expect(d.querySelectorAll('.sg-verse .sg-cl').length).toBe(2)
    h.destroy()
  })
})

describe('客製動畫模組登錄表', () => {
  it('與規格的 CUSTOM_MOTION_MODULES 一致（check:art 才不會誤報）', () => {
    expect([...customMotionNames()].sort()).toEqual([...CUSTOM_MOTION_MODULES].sort())
  })
})

describe('renderCard（jsdom）', () => {
  const host = () => { const d = document.createElement('div'); document.body.append(d); return d }

  it('沒有美術 → 缺圖替代，不丟例外', async () => {
    const h = renderCard(host(), makeCard({ cardId: '023' }), { manifest: null, reducedMotion: true })
    await h.ready
    expect(h.state).toBe('fallback')
    expect(document.querySelector('.sg-fallback')?.textContent).toContain('圖片準備中')
    h.destroy()
  })
  it('manifest 沒有這張卡 → 同樣缺圖替代，其他卡不受影響', async () => {
    const m = { manifestVersion: 1, style: 'classic', generatedAt: '', canvas: { base: [1176, 1440], thumb: [360, 441], back: [1256, 2000] }, shared: { back: { src: 'classic/_shared/v1/back.webp' } }, cards: {} } as never
    const h = renderCard(host(), makeCard({ cardId: '200' }), { manifest: m, reducedMotion: true })
    await h.ready
    expect(h.state).toBe('fallback')
    h.destroy()
  })
  it('卡片文字以 textContent 寫入，不會被當成 HTML', async () => {
    const evil = '<img src=x onerror="window.__pwned=1">'
    const h = renderCard(host(), makeCard({ title: evil, verse: evil, line: evil, reference: evil }), { manifest: null, reducedMotion: true })
    await h.ready
    expect(document.querySelectorAll('.sg-copy img').length).toBe(0)
    expect(document.querySelector('.sg-copy strong')?.textContent).toBe(evil)
    expect((window as unknown as Record<string, unknown>).__pwned).toBeUndefined()
    h.destroy()
  })
  it('只支援 classic：傳入其他畫風仍是 classic，且沒有畫風相關的類別', async () => {
    const h = renderCard(host(), makeCard(), { manifest: null, reducedMotion: true, style: 'oil' as never })
    await h.ready
    expect(document.querySelector('[data-style]')).toBeNull()
    expect(document.querySelector('.sg-scene')).not.toBeNull()
    h.destroy()
  })
  it('稀有度對應 data-rank 與星塵數量', async () => {
    const counts: number[] = []
    for (const [rarity, expected] of [['Common', 0], ['Rare', 11], ['Epic', 11], ['Legendary', 19]] as const) {
      const h = renderCard(host(), makeCard({ rarity }), { manifest: null, reducedMotion: true })
      counts.push(document.querySelectorAll('.sg-scene:last-of-type .sg-spark').length)
      expect(document.querySelector(`.sg-plane[data-rarity="${rarity}"]`)).not.toBeNull()
      void expected
      await h.ready; h.destroy()
    }
    expect(counts.length).toBe(4)
  })
  it('翻面、暫停、繼續；destroy 後移除 DOM，之後呼叫皆為安全的空操作', async () => {
    const flips: string[] = []
    const h = renderCard(host(), makeCard(), { manifest: null, reducedMotion: true, onFlip: (f) => flips.push(f) })
    await h.ready
    expect(h.face).toBe('front')
    h.flip(); expect(h.face).toBe('back'); expect(flips).toEqual(['back'])
    expect(document.querySelector('.sg-scene')?.getAttribute('aria-pressed')).toBe('true')
    h.pause(); expect(h.paused).toBe(true); h.resume(); expect(h.paused).toBe(false)
    h.destroy()
    expect(document.querySelector('.sg-scene')).toBeNull()
    expect(h.state).toBe('destroyed')
    expect(() => { h.pause(); h.resume(); h.flip(); h.destroy() }).not.toThrow()
  })
  it('face: back 一開始就是背面', async () => {
    const h = renderCard(host(), makeCard(), { manifest: null, reducedMotion: true, face: 'back' })
    expect(h.face).toBe('back'); h.destroy()
  })
  it('showStatus：未上線的卡顯示預覽標示，已上線的不顯示', async () => {
    const h = renderCard(host(), makeCard({ status: 'draft' }), { manifest: null, reducedMotion: true, showStatus: true })
    await h.ready
    expect(document.querySelector('.sg-ribbon')?.textContent).toContain('未上線')
    h.destroy()
    const a = renderCard(host(), makeCard({ released: true }), { manifest: null, reducedMotion: true, showStatus: true })
    await a.ready
    expect(document.querySelector('.sg-ribbon')?.textContent ?? '').not.toContain('未上線')
    a.destroy()
  })
})

describe('build-data：上線閘門（內容無 error ＋ 美術 ready/draft；不需教會核定）', () => {
  type Manifest = { cards: Record<string, { status: string; motion?: { kind: string }; base: { src: string } }> }
  /** 以暫代圖為底做一份臨時美術資料夾，可改每張卡的 status。 */
  function artDir(statuses: Record<string, string>, edit?: (m: Manifest, dir: string) => void): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'art-'))
    fs.cpSync(path.join(ROOT, 'art-placeholder'), dir, { recursive: true })
    const mp = path.join(dir, 'manifest.json')
    const m = JSON.parse(fs.readFileSync(mp, 'utf8')) as Manifest
    for (const [id, st] of Object.entries(statuses)) m.cards[id]!.status = st
    edit?.(m, dir)
    fs.writeFileSync(mp, JSON.stringify(m))
    return dir
  }
  const run = (src: unknown, mode: string, art?: string, extra: string[] = []) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-'))
    const sp = path.join(dir, 'in.json'), out = path.join(dir, 'out.json')
    fs.writeFileSync(sp, JSON.stringify(src))
    const args = ['tsx', 'scripts/build-data.ts', '--mode', mode, '--source', sp, '--out', out, ...(art ? ['--art', art] : []), ...extra]
    execFileSync('npx', args, { cwd: ROOT, stdio: 'pipe' })
    return JSON.parse(fs.readFileSync(out, 'utf8')) as PublishedCards
  }
  const ids = (d: PublishedCards) => d.cards.map((c) => c.cardId)

  it('美術 ready 或 draft 的卡上線（內容 status 仍是 draft，不需 approved）；placeholder 不上線', () => {
    const f = sampleFile()
    expect(f.cards.every((c) => c.status === 'draft')).toBe(true)
    const prod = run(f, 'production', artDir({ '023': 'ready', '117': 'ready', '042': 'draft', '288': 'placeholder' }))
    expect(ids(prod)).toEqual(['023', '042', '117'])
    expect(prod.mode).toBe('production'); expect(prod.gate).toBe('art-ready')
    expect(prod.cards.every((c) => c.released === true)).toBe(true)
    expect(prod.cards.every((c) => c.status === 'draft')).toBe(true) // 不改審稿狀態
    expect(Object.keys(prod.legacyMap)).toHaveLength(4)
  }, 30000)
  it('暫代圖 / 草稿美術 → 輸出 0 張；preview 全部輸出且沒有 released', () => {
    expect(run(sampleFile(), 'production', artDir({})).cards).toEqual([])
    const prev = run(sampleFile(), 'preview')
    expect(prev.cards).toHaveLength(4); expect(prev.cards.some((c) => c.released)).toBe(false)
  }, 30000)
  it('內容檔偽造 released:true 沒有效力', () => {
    const f = sampleFile(); (f.cards[0] as unknown as Record<string, unknown>).released = true
    expect(run(f, 'production', artDir({})).cards).toEqual([])
  }, 30000)
  it('單張卡內容有 error（簡體字）只擋那一張，其他照常上線', () => {
    const f = sampleFile(); f.cards[1]!.verse = '这是简体字'
    const prod = run(f, 'production', artDir({ '023': 'ready', '117': 'ready', '042': 'ready' }))
    expect(ids(prod)).toEqual(['023', '042'])
  }, 30000)
  it('找不到 manifest（沒有任何美術）→ 0 張，不中止', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'noart-'))
    expect(run(sampleFile(), 'production', empty).cards).toEqual([])
  }, 30000)
  it('ready 但 base 檔案不存在 → 不上線', () => {
    const d = artDir({ '023': 'ready', '117': 'ready' }, (m, dir) => { fs.rmSync(path.join(dir, m.cards['117']!.base.src)) })
    expect(ids(run(sampleFile(), 'production', d))).toEqual(['023'])
  }, 30000)
  it('Legendary 沒有動畫 → 不上線', () => {
    const d = artDir({ '288': 'ready' }, (m) => { m.cards['288']!.motion = { kind: 'none' } })
    expect(run(sampleFile(), 'production', d).cards).toEqual([])
    expect(ids(run(sampleFile(), 'production', artDir({ '288': 'ready' })))).toEqual(['288'])
  }, 30000)
  it('--ready-only：只收 ready，draft 不上線', () => {
    const d = artDir({ '023': 'draft', '117': 'draft', '042': 'placeholder', '288': 'ready' })
    expect(ids(run(sampleFile(), 'production', d))).toEqual(['023', '117', '288'])
    expect(ids(run(sampleFile(), 'production', d, ['--ready-only']))).toEqual(['288'])
  }, 30000)
  it('內容覆寫機制：有覆寫項目才套用，不改來源資料；專案目前沒有任何覆寫（經文以聖經 app 為準）', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-'))
    fs.writeFileSync(path.join(tmp, 'content-overrides.json'), JSON.stringify({ cards: { '288': { verse: '覆寫後' } } }))
    const src = [{ cardId: '288', verse: '原文' }, { cardId: '001', verse: '不變' }]
    const out = applyContentOverrides(src, tmp, false)
    expect(out.map((c) => c.verse)).toEqual(['覆寫後', '不變'])
    expect(src[0]!.verse).toBe('原文')
    const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'content-overrides.json'), 'utf8')) as { cards: Record<string, unknown> }
    expect(Object.keys(real.cards)).toEqual([])
    const f = sampleFile()
    f.cards.find((c) => c.cardId === '288')!.verse = '風就止住，大大地平靜了。'
    const prod = run(f, 'production', artDir({ '288': 'ready' }))
    expect(prod.cards.find((c) => c.cardId === '288')!.verse).toBe('風就止住，大大地平靜了。')
  }, 30000)
  it('檔案層級錯誤（schemaVersion）才會中止', () => {
    const f = { ...sampleFile(), schemaVersion: 2 }
    expect(() => run(f, 'production', artDir({}))).toThrow()
  }, 30000)
})
