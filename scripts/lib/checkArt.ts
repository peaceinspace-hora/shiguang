/**
 * 美術交付檢查（給 Codex 交付前自檢，也給 Claude Code 接入前把關）。
 * 規格見 docs/render-contract-v01.md 第 11 節。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import {
  BUDGET_KB, CANVAS, CARD_TOTAL_KB, COMPLETENESS, CUSTOM_MOTION_MODULES, allSources,
  type ArtManifest, type CardArt, type Motion,
} from '../../src/render/manifest'
import type { Card, Issue, Severity } from '../../src/core/types'
import { parseWebp } from './webp'

export interface CheckOptions {
  /** 02_ART 資料夾（或其複本，例如 public/art） */
  root: string
  /** 指定 manifest 檔名；預設取資料夾內版本號最大的 manifest-vNN.json 或 manifest.json */
  manifest?: string
  /** 內容檔的卡片（用來對照卡號、稀有度、sceneSnapshot）*/
  cards?: Card[]
  strict?: boolean
  schemaPath: string
}

export interface CheckResult { ok: boolean; issues: Issue[]; manifestFile: string | null; checkedFiles: number; cards: number }

export function pickManifest(root: string): string | null {
  const files = fs.readdirSync(root)
  const versioned = files.filter((f) => /^manifest-v\d+\.json$/.test(f)).sort((a, b) => Number(/(\d+)/.exec(b)?.[1]) - Number(/(\d+)/.exec(a)?.[1]))
  return versioned[0] ?? (files.includes('manifest.json') ? 'manifest.json' : null)
}

export function checkArt(o: CheckOptions): CheckResult {
  const issues: Issue[] = []
  const add = (severity: Severity, code: string, message: string, cardId?: string, field?: string) =>
    issues.push({ severity, code, message, ...(cardId ? { cardId } : {}), ...(field ? { field } : {}) })
  const err = (c: string, m: string, id?: string, f?: string) => add('error', c, m, id, f)
  const warn = (c: string, m: string, id?: string, f?: string) => add('warning', c, m, id, f)
  const result = (manifestFile: string | null, checkedFiles = 0, cards = 0): CheckResult =>
    ({ ok: !issues.some((i) => i.severity === 'error'), issues, manifestFile, checkedFiles, cards })

  if (!fs.existsSync(o.root)) { err('ROOT', `找不到資料夾：${o.root}`); return result(null) }
  const mf = o.manifest ?? pickManifest(o.root)
  if (!mf) { err('MANIFEST_MISSING', `在 ${o.root} 找不到 manifest-vNN.json 或 manifest.json`); return result(null) }
  const mfPath = path.join(o.root, mf)
  let manifest: ArtManifest
  try { manifest = JSON.parse(fs.readFileSync(mfPath, 'utf8')) as ArtManifest } catch (e) {
    err('MANIFEST_JSON', `${mf} 不是合法 JSON：${(e as Error).message}`); return result(mf)
  }

  // --- 1. JSON Schema ---
  const ajv = new Ajv2020({ allErrors: true, strict: false })
  ;(addFormats as unknown as (a: unknown) => void)(ajv)
  const validate = ajv.compile(JSON.parse(fs.readFileSync(o.schemaPath, 'utf8')))
  if (!validate(manifest)) {
    for (const e of validate.errors ?? []) err('SCHEMA', `${e.instancePath || '/'} ${e.message ?? ''}`)
    return result(mf)
  }

  const contentById = new Map((o.cards ?? []).map((c) => [c.cardId, c]))
  let checked = 0
  const cache = new Map<string, number>()

  const fileSize = (src: string, id?: string, field?: string): number | null => {
    const abs = path.join(o.root, src)
    if (!fs.existsSync(abs)) { err('FILE_MISSING', `檔案不存在：${src}`, id, field); return null }
    const kb = fs.statSync(abs).size / 1024
    cache.set(src, kb); checked++
    return kb
  }
  const checkWebp = (src: string, id: string | undefined, field: string, want: readonly [number, number], alpha: boolean, limitKb: number) => {
    const kb = fileSize(src, id, field); if (kb === null) return
    if (!src.endsWith('.webp')) { err('EXT', `必須是 .webp：${src}`, id, field); return }
    let info
    try { info = parseWebp(fs.readFileSync(path.join(o.root, src))) } catch (e) { err('WEBP', `${src}：${(e as Error).message}`, id, field); return }
    if (info.animated) err('ANIMATED', `${src} 是動畫 WebP，不允許（動畫請用 motion）`, id, field)
    if (info.width !== want[0] || info.height !== want[1]) err('DIMENSIONS', `${src} 尺寸 ${info.width}×${info.height}，應為 ${want[0]}×${want[1]}`, id, field)
    if (alpha && !info.alpha) err('ALPHA_MISSING', `${src} 需要透明通道（去背圖層），但沒有 alpha`, id, field)
    if (!alpha && info.alpha) err('ALPHA_UNEXPECTED', `${src} 不應有透明通道`, id, field)
    if (kb > limitKb) err('SIZE', `${src} 為 ${kb.toFixed(0)} KB，超過上限 ${limitKb} KB`, id, field)
    else if (kb > limitKb * 0.8) warn('SIZE_NEAR', `${src} 為 ${kb.toFixed(0)} KB，接近上限 ${limitKb} KB`, id, field)
  }
  const checkVideo = (src: string, id: string, field: string, limitKb: number, ext: 'mp4' | 'webm') => {
    const kb = fileSize(src, id, field); if (kb === null) return
    if (!src.endsWith(`.${ext}`)) err('EXT', `必須是 .${ext}：${src}`, id, field)
    if (kb > limitKb) err('SIZE', `${src} 為 ${kb.toFixed(0)} KB，超過上限 ${limitKb} KB`, id, field)
    const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,codec_name,pix_fmt', '-of', 'csv=p=0', path.join(o.root, src)], { encoding: 'utf8' })
    if (probe.status === 0) {
      const [codec, w, h, pix] = probe.stdout.trim().split(',')
      if (Number(w) !== CANVAS.video[0] || Number(h) !== CANVAS.video[1]) err('DIMENSIONS', `${src} 影片尺寸 ${w}×${h}，應為 ${CANVAS.video[0]}×${CANVAS.video[1]}`, id, field)
      if (ext === 'mp4' && (codec !== 'h264' || pix !== 'yuv420p')) err('CODEC', `${src} 應為 H.264 / yuv420p，實際 ${codec}/${pix}`, id, field)
      if (ext === 'webm' && codec !== 'vp9') err('CODEC', `${src} 應為 VP9，實際 ${codec}`, id, field)
    } else warn('VIDEO_UNVERIFIED', `${src}：本機沒有 ffprobe，無法檢查影片尺寸與編碼`, id, field)
  }

  // --- 2. 全域畫布宣告需與規格一致 ---
  for (const k of ['base', 'thumb', 'back'] as const) {
    const [w, h] = manifest.canvas[k]
    if (w !== CANVAS[k][0] || h !== CANVAS[k][1]) warn('CANVAS_DECL', `canvas.${k} 宣告為 ${w}×${h}，與規格 ${CANVAS[k][0]}×${CANVAS[k][1]} 不同；規格改版需先通知 Claude Code`)
  }

  // --- 3. 共用卡背 ---
  if (!manifest.shared.back.src.includes('/_shared/')) err('SHARED_PATH', '卡背應放在 classic/_shared/v{n}/')
  checkWebp(manifest.shared.back.src, undefined, 'shared.back', CANVAS.back, false, BUDGET_KB.back)

  // --- 4. 逐卡 ---
  const ids = Object.keys(manifest.cards).sort()
  for (const id of ids) {
    const c: CardArt = manifest.cards[id]!
    const content = contentById.get(id)
    if (o.cards && !content) err('CARD_UNKNOWN', `內容檔沒有卡號 ${id}`, id)

    // 版本資料夾與 assetVersion 一致
    for (const src of allSources(c)) {
      const m = /^classic\/(\d{3}|_shared)\/v(\d+)\//.exec(src)
      if (!m) { err('PATH', `路徑格式應為 classic/{cardId}/v{n}/檔名：${src}`, id); continue }
      if (m[1] !== id) err('PATH_ID', `${src} 的卡號資料夾 ${m[1]} 與條目 ${id} 不符`, id)
      if (Number(m[2]) !== c.assetVersion) err('PATH_VERSION', `${src} 的 v${m[2]} 與 assetVersion ${c.assetVersion} 不一致`, id)
    }

    checkWebp(c.base.src, id, 'base', CANVAS.base, false, BUDGET_KB.base)
    checkWebp(c.thumb.src, id, 'thumb', CANVAS.thumb, false, BUDGET_KB.thumb)
    const ids2 = new Set<string>()
    for (const r of c.relief ?? []) {
      if (ids2.has(r.id)) err('RELIEF_DUP', `relief id「${r.id}」重複`, id, 'relief')
      ids2.add(r.id)
      if (r.src) checkWebp(r.src, id, `relief:${r.id}`, CANVAS.base, true, BUDGET_KB.relief)
    }
    const mo: Motion | undefined = c.motion
    if (mo && (mo.kind === 'layers' || mo.kind === 'custom')) {
      for (const e of mo.extras ?? []) checkWebp(e.src, id, `extra:${e.id}`, CANVAS.base, true, BUDGET_KB.extra)
    }
    if (mo?.kind === 'layers') {
      const extraIds = new Set((mo.extras ?? []).map((e) => e.id))
      for (const l of mo.layers) {
        const t = l.target
        const okTarget = t === 'base' || (t.startsWith('relief:') && ids2.has(t.slice(7))) || (t.startsWith('extra:') && extraIds.has(t.slice(6)))
        if (!okTarget) err('MOTION_TARGET', `motion.layers 的 target「${t}」找不到對應圖層`, id, 'motion')
        if (l.preset === 'flow' && t.startsWith('extra:') === false) warn('FLOW_TARGET', 'flow（水平無縫捲動）通常只用在可無縫接合的 extra 圖層', id, 'motion')
      }
    }
    if (mo?.kind === 'video') {
      checkVideo(mo.mp4, id, 'motion.mp4', BUDGET_KB.mp4, 'mp4')
      if (mo.webm) checkVideo(mo.webm, id, 'motion.webm', BUDGET_KB.webm, 'webm')
      checkWebp(mo.poster, id, 'motion.poster', CANVAS.video, false, BUDGET_KB.poster)
    }
    if (mo?.kind === 'custom' && !CUSTOM_MOTION_MODULES.includes(mo.module)) {
      warn('CUSTOM_MODULE', `客製動畫模組「${mo.module}」尚未實作，網站會退為靜態，請通知 Claude Code`, id, 'motion')
    }

    // 單卡總量
    const total = allSources(c).reduce((n, s) => n + (cache.get(s) ?? 0), 0)
    const cap = content?.rarity === 'Legendary' ? CARD_TOTAL_KB.Legendary : CARD_TOTAL_KB.default
    if (total > cap) err('CARD_TOTAL', `單卡總量 ${total.toFixed(0)} KB，超過 ${cap} KB`, id)

    // 與內容檔對照
    if (content) {
      const snap = c.sceneSnapshot
      if (snap) {
        for (const [k, cur] of [['title', content.title], ['scene', content.scene], ['motion', content.motion]] as const) {
          if (snap[k] !== undefined && snap[k] !== cur) warn('STALE', `sceneSnapshot.${k} 與內容檔不同（圖可能已過期）：圖＝「${snap[k]}」內容＝「${cur}」`, id, 'sceneSnapshot')
        }
      } else if (c.status !== 'placeholder') warn('SNAPSHOT_MISSING', '建議填寫 sceneSnapshot，之後內容修改時才能偵測圖是否過期', id)
      if (content.rarity === 'Legendary' && (!mo || mo.kind === 'none')) {
        if (c.status === 'ready') err('LEGENDARY_MOTION', 'Legendary 必須有場景動作（motion）', id, 'motion')
        else warn('LEGENDARY_MOTION', 'Legendary 尚未設定 motion（定稿前必須有）', id, 'motion')
      }
      // --strict：ready 的卡依稀有度檢查完整度
      if (o.strict && c.status === 'ready') {
        const need = COMPLETENESS[content.rarity]
        const hasMid = (c.relief ?? []).some((r) => r.id === 'mid')
        const hasNear = (c.relief ?? []).some((r) => r.id === 'near')
        if (need.reliefMid && !hasMid) err('INCOMPLETE', `${content.rarity} 需要 relief-mid`, id, 'relief')
        if (need.reliefNear && !hasNear) err('INCOMPLETE', `${content.rarity} 需要 relief-near`, id, 'relief')
        if (need.motion && (!mo || mo.kind === 'none')) err('INCOMPLETE', `${content.rarity} 需要 motion`, id, 'motion')
      }
    }
  }
  if (o.strict && !o.cards) err('STRICT_NEEDS_CARDS', '--strict 需要搭配 --cards <內容檔> 才能判斷稀有度')
  return result(mf, checked, ids.length)
}
