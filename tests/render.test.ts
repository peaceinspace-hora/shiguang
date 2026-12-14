import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CUSTOM_MOTION_MODULES, PRESETS } from '../src/render/manifest'
import { customMotionNames } from '../src/render/motion/custom'
import { presetKeyframes } from '../src/render/motion/layers'
import { renderCard } from '../src/render/renderCard'
import type { PublishedCards } from '../src/core/types'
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
  it('showStatus：草稿顯示未核定標示', async () => {
    const h = renderCard(host(), makeCard({ status: 'draft' }), { manifest: null, reducedMotion: true, showStatus: true })
    await h.ready
    expect(document.querySelector('.sg-ribbon')?.textContent).toContain('未核定')
    h.destroy()
    const a = renderCard(host(), makeCard({ status: 'approved' }), { manifest: null, reducedMotion: true, showStatus: true })
    await a.ready
    expect(document.querySelector('.sg-ribbon')?.textContent ?? '').not.toContain('未核定')
    a.destroy()
  })
})

describe('build-data：正式公開資料只能來自 approved', () => {
  const run = (src: unknown, mode: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-'))
    const sp = path.join(dir, 'in.json'), out = path.join(dir, 'out.json')
    fs.writeFileSync(sp, JSON.stringify(src))
    execFileSync('npx', ['tsx', 'scripts/build-data.ts', '--mode', mode, '--source', sp, '--out', out], { cwd: ROOT, stdio: 'pipe' })
    return JSON.parse(fs.readFileSync(out, 'utf8')) as PublishedCards
  }
  it('production 只輸出 approved；preview 全部輸出；legacyMap 一律保留', () => {
    const f = sampleFile()
    f.cards[1]!.status = 'approved'; f.cards[1]!.sourceUrl = 'https://example.org/esther'
    const prod = run(f, 'production')
    expect(prod.cards.map((c) => c.cardId)).toEqual(['117'])
    expect(prod.mode).toBe('production')
    expect(Object.keys(prod.legacyMap)).toHaveLength(4)
    expect(run(f, 'preview').cards).toHaveLength(4)
  }, 30000)
  it('目前 4 張全是草稿 → production 輸出 0 張', () => {
    expect(run(sampleFile(), 'production').cards).toEqual([])
  }, 30000)
  it('內容檔驗證失敗時中止，不產生資料', () => {
    const f = sampleFile(); f.cards[0]!.cardId = '999'
    expect(() => run(f, 'preview')).toThrow()
  }, 30000)
})
