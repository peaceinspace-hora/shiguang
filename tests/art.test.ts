import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import { afterEach, describe, expect, it } from 'vitest'
import { parseWebp } from '../scripts/lib/webp'
import { checkArt } from '../scripts/lib/checkArt'
import type { ArtManifest } from '../src/render/manifest'
import { ROOT, sampleFile } from './helpers'

const fx = (n: string) => new Uint8Array(fs.readFileSync(path.join(ROOT, 'tests/fixtures', n)))
const schemaPath = path.join(ROOT, 'schemas/art-manifest.schema-v01.json')
const codes = (r: ReturnType<typeof checkArt>) => r.issues.map((i) => i.code)

describe('parseWebp', () => {
  it('lossy RGB', () => expect(parseWebp(fx('lossy-rgb.webp'))).toMatchObject({ width: 40, height: 50, alpha: false, animated: false }))
  it('lossy + alpha', () => expect(parseWebp(fx('lossy-alpha.webp'))).toMatchObject({ width: 40, height: 50, alpha: true }))
  it('lossless RGB', () => expect(parseWebp(fx('lossless-rgb.webp'))).toMatchObject({ width: 40, height: 50, alpha: false, format: 'lossless' }))
  it('lossless + alpha', () => expect(parseWebp(fx('lossless-alpha.webp'))).toMatchObject({ width: 40, height: 50, alpha: true }))
  it('動畫 WebP 被辨識', () => expect(parseWebp(fx('animated.webp')).animated).toBe(true))
  it('非 WebP 丟出錯誤', () => expect(() => parseWebp(fx('not-webp.webp'))).toThrow(/WebP/))
})

describe('manifest 範例與 Schema', () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false })
  ;(addFormats as unknown as (a: unknown) => void)(ajv)
  const validate = ajv.compile(JSON.parse(fs.readFileSync(schemaPath, 'utf8')))
  const example = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas/manifest-example-v01.json'), 'utf8'))
  it('範例 manifest 符合 Schema', () => expect(validate(example()), JSON.stringify(validate.errors)).toBe(true))
  it('擋下錯誤卡號、錯誤 target、缺必要欄位', () => {
    const m = example()
    m.cards['367'] = structuredClone(m.cards['023'])
    expect(validate(m)).toBe(false)
    const m2 = example(); delete m2.cards['023'].base
    expect(validate(m2)).toBe(false)
    const m3 = example(); m3.cards['288'].motion.layers[0].target = 'foo'
    expect(validate(m3)).toBe(false)
    const m4 = example(); m4.cards['288'].motion.layers[0].preset = 'explode'
    expect(validate(m4)).toBe(false)
  })
})

describe('checkArt', () => {
  const tmps: string[] = []
  afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })
  /** 複製暫代圖到暫存資料夾，讓每個測試各自破壞 */
  function fixture(mutate?: (root: string, m: ArtManifest) => void) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'art-'))
    tmps.push(dir)
    fs.cpSync(path.join(ROOT, 'art-placeholder'), dir, { recursive: true })
    const mp = path.join(dir, 'manifest.json')
    const m = JSON.parse(fs.readFileSync(mp, 'utf8')) as ArtManifest
    mutate?.(dir, m)
    fs.writeFileSync(mp, JSON.stringify(m))
    return dir
  }
  const run = (dir: string, extra: Partial<Parameters<typeof checkArt>[0]> = {}) =>
    checkArt({ root: dir, cards: sampleFile().cards, schemaPath, ...extra })

  it('暫代圖通過', () => {
    const r = run(fixture())
    expect(r.issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(r.ok).toBe(true)
    expect(r.cards).toBe(4)
  })
  it('找不到 manifest', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empty-')); tmps.push(dir)
    expect(codes(run(dir))).toContain('MANIFEST_MISSING')
  })
  it('檔案不存在', () => {
    const r = run(fixture((d) => fs.rmSync(path.join(d, 'classic/117/v1/thumb.webp'))))
    expect(codes(r)).toContain('FILE_MISSING'); expect(r.ok).toBe(false)
  })
  it('尺寸錯誤', () => {
    const r = run(fixture((d) => fs.copyFileSync(path.join(ROOT, 'tests/fixtures/lossy-rgb.webp'), path.join(d, 'classic/023/v1/base.webp'))))
    expect(codes(r)).toContain('DIMENSIONS')
  })
  it('動畫 WebP 被拒', () => {
    const r = run(fixture((d) => fs.copyFileSync(path.join(ROOT, 'tests/fixtures/animated.webp'), path.join(d, 'classic/023/v1/base.webp'))))
    expect(codes(r)).toContain('ANIMATED')
  })
  it('浮出層沒有透明通道', () => {
    const r = run(fixture((d, m) => {
      fs.copyFileSync(path.join(d, 'classic/042/v1/base.webp'), path.join(d, 'classic/042/v1/relief-mid.webp'))
      m.cards['042']!.relief = [{ id: 'mid', depth: 'mid', src: 'classic/042/v1/relief-mid.webp' }]
    }))
    expect(codes(r)).toContain('ALPHA_MISSING')
  })
  it('版本資料夾與 assetVersion 不一致', () => {
    const r = run(fixture((_d, m) => { m.cards['023']!.assetVersion = 2 }))
    expect(codes(r)).toContain('PATH_VERSION')
  })
  it('路徑卡號與條目不符', () => {
    const r = run(fixture((_d, m) => { m.cards['023']!.base.src = 'classic/117/v1/base.webp' }))
    expect(codes(r)).toContain('PATH_ID')
  })
  it('內容檔沒有的卡號', () => {
    const r = run(fixture((_d, m) => { m.cards['100'] = structuredClone(m.cards['023']!) }))
    expect(codes(r)).toContain('CARD_UNKNOWN')
  })
  it('卡號格式錯誤由 Schema 擋下', () => {
    const r = run(fixture((_d, m) => { (m.cards as Record<string, unknown>)['23'] = m.cards['023'] }))
    expect(codes(r)).toContain('SCHEMA')
  })
  it('動畫 target 指不到圖層', () => {
    const r = run(fixture((_d, m) => {
      m.cards['288']!.motion = { kind: 'layers', layers: [{ target: 'extra:nope', preset: 'bob' }] }
    }))
    expect(codes(r)).toContain('MOTION_TARGET')
  })
  it('場景文字改了 → 警告圖可能過期', () => {
    const r = run(fixture((_d, m) => { m.cards['023']!.sceneSnapshot = { scene: '舊的場景描述' } }))
    expect(codes(r)).toContain('STALE')
    expect(r.ok).toBe(true)
  })
  it('--strict：ready 的 Legendary 沒有浮出層與動作 → 不完整', () => {
    const r = run(fixture((_d, m) => {
      const c = m.cards['288']!; c.status = 'ready'; c.relief = []; c.motion = { kind: 'none' }
    }), { strict: true })
    expect(codes(r)).toEqual(expect.arrayContaining(['INCOMPLETE', 'LEGENDARY_MOTION']))
    expect(r.ok).toBe(false)
  })
  it('--strict 不加 --cards 會提醒', () => {
    expect(codes(run(fixture(), { strict: true, cards: undefined }))).toContain('STRICT_NEEDS_CARDS')
  })
  it('未實作的客製模組只警告', () => {
    const r = run(fixture((_d, m) => { m.cards['288']!.motion = { kind: 'custom', module: 'unknown-mod' } }))
    expect(codes(r)).toContain('CUSTOM_MODULE'); expect(r.ok).toBe(true)
  })
})
