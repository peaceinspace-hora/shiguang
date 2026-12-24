import './card.css'
import './Legendary-frame.css'
import { hashSeed, seededRandom } from '../core/rng'
import { RARITIES, TOTAL_CARDS, type Card } from '../core/types'
import { backUrl, cssUrl, getCardArt, loadImage, loadManifest, releaseImage, urlFor } from './assets'
import { getGrainUrl } from './grain'
import type { ArtManifest, CardArt, ExtraLayer, ReliefLayer } from './manifest'
import { startMotion, type MotionController } from './motion'

/**
 * renderCard：把一張卡畫進 container（只做卡面渲染，與網站、內容、收藏邏輯無關）。
 * 規格：docs/render-contract-v01.md 第 6 節。第一期只有 classic。
 */
export interface RenderOptions {
  /** 第一期只支援 'classic'；其他值會被忽略並退回 classic。 */
  style?: 'classic'
  /** 預設讀系統 prefers-reduced-motion。true 時不播放動畫、不傾斜、不閃光。 */
  reducedMotion?: boolean
  /** 已載入的 manifest；省略時由 assetBase 載入；傳 null 代表「沒有美術」。 */
  manifest?: ArtManifest | null
  /** 資產根路徑（對應 02_ART/），預設 './art/'。 */
  assetBase?: string
  face?: 'front' | 'back'
  /** 顯示「預覽・未上線／暫代圖」標示（只在預覽版使用）。 */
  showStatus?: boolean
  /** 開場翻入動畫，預設 true（reducedMotion 時一律不播）。 */
  intro?: boolean
  onFlip?: (face: 'front' | 'back') => void
  onAssetError?: (info: { cardId: string; role: string; src: string }) => void
}

export type RenderState = 'loading' | 'ready' | 'fallback' | 'destroyed'

export interface RenderHandle {
  /** 圖層載入完成（失敗也會 resolve，改走缺圖替代）。 */
  readonly ready: Promise<void>
  readonly state: RenderState
  readonly face: 'front' | 'back'
  /** 使用者是否手動暫停。 */
  readonly paused: boolean
  flip(to?: 'front' | 'back'): void
  pause(): void
  resume(): void
  /** 停止動畫、取消請求、移除 DOM、釋放圖像。之後呼叫其他方法是安全的空操作。 */
  destroy(): void
}

/** 指標傾斜的總角度範圍（度）：Y 軸左右各 ±16°、X 軸上下各 ±14°。原本只有 ±7°／±6°，幾乎看不出來。 */
const TILT_Y = 32
const TILT_X = 28

/**
 * 依標點把一段中文拆成「子句」（標點留在句尾）。卡面文字換行時只在子句之間斷行，
 * 例如「受傷的過去沒有被白費，／饒恕能讓生命重新得自由。」，不會把一句拆在字中間。
 * 子句本身太長放不下時仍會在子句內自然換行。
 */
export function splitClauses(text: string): string[] {
  return text.split(/(?<=[，、；：。？！,;:!?][」』）)]?)/).filter((x) => x !== '')
}
/**
 * 文字區放不下時，把經文／白話句／出處的字級等比縮小（最多縮到 72%），直到放得下為止。
 * 依標點斷行有時會比自然換行多一行，這是為了保證文字不被截掉。
 */
export function fitCopy(copy: HTMLElement): number {
  let v = 1
  copy.style.setProperty('--sg-fit', '1')
  while (v > 0.72 && copy.scrollHeight > copy.clientHeight + 1) { v = Math.round((v - 0.03) * 100) / 100; copy.style.setProperty('--sg-fit', String(v)) }
  return v
}
/** 把子句中以頓號結尾的片段併回後一個片段：「但信心、」「盼望與愛會一直留存，」→ 一組。 */
export function groupByComma(clauses: string[]): string[][] {
  const out: string[][] = []
  let open = false
  for (const c of clauses) { if (open) out[out.length - 1]!.push(c); else out.push([c]); open = c.endsWith('、') }
  return out
}
const clauseEl = (...kids: Array<string | Node>) => { const i = document.createElement('i'); i.className = 'sg-cl'; i.append(...kids); return i }
/**
 * 建立「依標點斷行」的文字節點；textContent 與原文完全相同。
 * commaFirst：優先斷在逗號、句號等處；頓號前後視為一組，整組一行放不下時才斷在頓號（白話句使用）。
 */
function clauseText<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string, commaFirst = false): HTMLElementTagNameMap[K] {
  const e = el(tag, cls)
  const clauses = splitClauses(text)
  for (const g of commaFirst ? groupByComma(clauses) : clauses.map((c) => [c])) e.append(g.length === 1 ? clauseEl(g[0]!) : clauseEl(...g.map((c) => clauseEl(c))))
  return e
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

const polygonCss = (pts: Array<[number, number]>) => `polygon(${pts.map(([x, y]) => `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`).join(',')})`

export function renderCard(container: HTMLElement, card: Card, opts: RenderOptions = {}): RenderHandle {
  const rank = Math.max(0, RARITIES.indexOf(card.rarity))
  const reduced = opts.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  const assetBase = opts.assetBase ?? './art/'

  let state: RenderState = 'loading'
  let destroyed = false
  let userPaused = false
  let turned = opts.face === 'back'
  let motion: MotionController | null = null
  let flipUntil = 0
  let axis = { x: 0, y: 180 }
  const cleanups: Array<() => void> = []
  const images: HTMLImageElement[] = []
  let intro: Animation | null = null

  // ---------- DOM ----------
  const scene = el('div', 'sg-scene is-loading')
  scene.dataset.cardId = card.cardId
  scene.dataset.rank = String(rank)
  scene.tabIndex = 0
  scene.setAttribute('role', 'button')
  scene.setAttribute('aria-label', `${card.title}，點擊翻面`)
  scene.setAttribute('aria-pressed', String(turned))
  if (reduced) scene.classList.add('sg-reduced')

  const tilt = el('div', 'sg-tilt')
  const spin = el('div', 'sg-spin')
  const plane = el('div', 'sg-plane'); plane.dataset.rank = String(rank); plane.dataset.rarity = card.rarity
  const cardEl = el('div', `sg-card r${rank}`)
  const inner = el('div', 'sg-inner')
  const windowEl = el('div', 'sg-window')
  const copy = el('div', 'sg-copy')
  copy.append(
    el('strong', '', card.title),
    clauseText('div', 'sg-verse', card.verse),
    el('small', '', `${card.reference}　✦　${card.cardId} / ${TOTAL_CARDS}`),
    clauseText('span', '', card.line, true),
  )
  inner.append(windowEl, copy)
  if (typeof ResizeObserver !== 'undefined') {
    let raf = 0
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => fitCopy(copy)) })
    ro.observe(copy)
    cleanups.push(() => { ro.disconnect(); cancelAnimationFrame(raf) })
    void document.fonts?.ready.then(() => fitCopy(copy))
  }
  cardEl.append(inner)
  const depth = el('div', 'sg-depth')
  const glints = el('div', `sg-glints r${rank}`); glints.setAttribute('aria-hidden', 'true')
  const badge = el('div', 'sg-badge', card.rarity)
  depth.append(glints, badge)
  const crystal = el('div', 'sg-crystal')
  const beam = el('div', 'sg-beam')
  plane.append(cardEl, depth, crystal, beam)
  const rev = el('div', 'sg-rev'); rev.setAttribute('aria-hidden', String(!turned))
  rev.append(el('div', 'sg-beam'))
  spin.append(plane, rev)
  tilt.append(spin)
  scene.append(tilt)

  // 稀有度星塵（種子固定：同一張卡每次看到的星點位置相同）
  if (rank > 0) {
    const rnd = seededRandom(hashSeed(`sparks|${card.cardId}`))
    for (let i = 0; i < (rank === 3 ? 19 : 11); i++) {
      const s = el('b', 'sg-spark', '✦')
      s.style.cssText = `left:${(rnd() * 98).toFixed(1)}%;top:${(rnd() * 97).toFixed(1)}%;animation-delay:-${(rnd() * 4).toFixed(2)}s`
      glints.append(s)
    }
  }
  if (rank === 2) { const g = getGrainUrl(); if (g) scene.style.setProperty('--sg-grain', `url(${g})`) }

  container.append(scene)

  // ---------- 翻面 ----------
  const applyFace = () => {
    spin.style.transform = turned ? `rotateX(${axis.x}deg) rotateY(${axis.y}deg)` : ''
    rev.style.transform = `rotateX(${-axis.x}deg) rotateY(${-axis.y}deg) translateZ(3px)`
    scene.setAttribute('aria-pressed', String(turned))
    plane.setAttribute('aria-hidden', String(turned))
    rev.setAttribute('aria-hidden', String(!turned))
  }
  // 翻面期間（約 1.5 秒）暫停所有動畫與昂貴的材質特效（彩虹膜、顆粒遮罩、星塵、投影），
  // 讓手機把算力全部用在 3D 旋轉上；翻完再恢復。
  let flipping = false
  let flipTimer = 0
  const syncRun = () => {
    const running = !userPaused && !turned && !flipping && !reduced && !document.hidden && !destroyed
    scene.classList.toggle('sg-paused', !running)
    if (!motion) return
    if (running) motion.resume(); else motion.pause()
  }
  function turn(e?: MouseEvent, to?: 'front' | 'back') {
    if (destroyed) return
    const now = performance.now()
    if (now < flipUntil) return
    const want = to ? to === 'back' : !turned
    if (want === turned) return
    flipUntil = now + (reduced ? 0 : 1520)
    if (!turned) {
      const r = scene.getBoundingClientRect()
      const real = !!e && e.detail > 0
      const a = real ? (e!.clientX - r.left) / r.width - 0.5 : -0.5
      const b = real ? (e!.clientY - r.top) / r.height - 0.5 : 0
      const x = Math.abs(b) > Math.abs(a) ? Math.sign(b) * 180 : 0
      axis = { x, y: x ? 0 : a > 0 ? -180 : 180 }
    }
    turned = want
    applyFace()
    scene.classList.remove('sg-sweep'); void scene.offsetWidth; scene.classList.add('sg-sweep')
    if (!reduced) {
      flipping = true
      scene.classList.add('sg-flipping')
      clearTimeout(flipTimer)
      flipTimer = window.setTimeout(() => { flipping = false; scene.classList.remove('sg-flipping'); syncRun() }, 1580)
    }
    syncRun()
    opts.onFlip?.(turned ? 'back' : 'front')
  }
  if (turned) applyFace()

  // ---------- 指標互動：傾斜視差與高光 ----------
  const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, type: K | string, fn: (e: never) => void) => {
    t.addEventListener(type, fn as EventListener)
    cleanups.push(() => t.removeEventListener(type, fn as EventListener))
  }
  if (!reduced) {
    on(scene, 'pointermove', (e: PointerEvent) => {
      const r = scene.getBoundingClientRect()
      const a = (e.clientX - r.left) / r.width, b = (e.clientY - r.top) / r.height
      tilt.style.transform = `rotateY(${(a - 0.5) * TILT_Y}deg) rotateX(${(0.5 - b) * TILT_X}deg)`
      scene.style.setProperty('--mx', `${a * 100}%`)
      scene.style.setProperty('--my', `${b * 100}%`)
      scene.style.setProperty('--angle', `${(a + b) * 180}deg`)
      glints.style.transform = `translateZ(45px) translateX(${(a - 0.5) * 3}%)`
    })
    on(scene, 'pointerleave', () => { tilt.style.transform = ''; glints.style.transform = '' })
  }
  on(scene, 'click', (e: MouseEvent) => turn(e))
  on(scene, 'keydown', (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turn() } })
  on(document, 'visibilitychange', syncRun)

  if (!reduced && opts.intro !== false && !turned && typeof scene.animate === 'function') {
    intro = scene.animate([
      { transform: 'perspective(1100px) rotateY(-84deg) scale(.78)' },
      { transform: 'perspective(1100px) rotateY(11deg) scale(1.025)', offset: 0.72 },
      { transform: 'none' },
    ], { duration: 1380, easing: 'ease-out' })
  }

  // ---------- 美術載入 ----------
  const reportError = (role: string, src: string) => opts.onAssetError?.({ cardId: card.cardId, role, src })

  const addFallback = (note: string) => {
    if (windowEl.querySelector('.sg-fallback')) return
    const f = el('div', 'sg-fallback')
    f.append(el('b', '', '✦'), el('div', '', note))
    windowEl.append(f)
  }

  function makeImgLayer(url: string, role: string, classes: string): { box: HTMLElement; ok: Promise<boolean> } {
    const box = el('div', `sg-layer ${classes}`)
    const img = el('img')
    images.push(img)
    box.append(img)
    return { box, ok: loadImage(img, url, () => reportError(role, url)) }
  }

  const ready: Promise<void> = (async () => {
    const manifest = opts.manifest !== undefined ? opts.manifest : await loadManifest(assetBase)
    if (destroyed) return
    const back = backUrl(assetBase, manifest)
    if (back) scene.style.setProperty('--sg-back', cssUrl(back))

    const art: CardArt | undefined = getCardArt(manifest, card.cardId)
    if (opts.showStatus) {
      const notes: string[] = []
      if (!card.released) notes.push('預覽・未上線')
      if (!art || art.status === 'placeholder') notes.push('暫代圖')
      if (notes.length) depth.append(el('div', 'sg-ribbon', notes.join('・')))
    }
    if (!art) {
      addFallback('圖片準備中')
      state = 'fallback'
      scene.classList.remove('is-loading')
      return
    }

    const jobs: Array<Promise<boolean>> = []
    const layers = new Map<string, HTMLElement>()
    const baseUrl = urlFor(assetBase, art, art.base.src)

    // 下角有金色翼飾，較長的一行小字需保留安全距離。
    if (card.cardId === '030' && art.assetVersion === 4) {
      const caption = copy.querySelector('span')
      if (caption) caption.style.fontSize='calc(3.62cqw * var(--sg-fit, 1))'
    }
    // base
    const base = makeImgLayer(baseUrl, 'base', 'base film')
    windowEl.prepend(base.box)
    layers.set('base', base.box)
    const baseOk = base.ok
    jobs.push(baseOk)

    // 浮出層：有去背圖用圖片，沒有就用 base 加多邊形裁切
    const flowTargets = new Set<string>()
    const motionDef = art.motion
    if (motionDef?.kind === 'layers') for (const l of motionDef.layers) if (l.preset === 'flow') flowTargets.add(l.target)
    const reliefs: ReliefLayer[] = [...(art.relief ?? [])].sort((a, b) => (a.depth === 'mid' ? -1 : 1) - (b.depth === 'mid' ? -1 : 1))
    for (const r of reliefs) {
      const wrap = el('div', `sg-relief ${r.depth}`)
      let layer: HTMLElement
      if (r.src) {
        const reliefUrl = urlFor(assetBase, art, r.src)
        const l = makeImgLayer(reliefUrl, `relief:${r.id}`, 'film alpha')
        // 材質膜（film）要貼著物件的透明輪廓，不能蓋滿整個畫布：用同一張圖的透明度當遮罩
        l.box.style.setProperty('--sg-alpha', cssUrl(reliefUrl))
        layer = l.box
        jobs.push(l.ok.then((ok) => { if (!ok) wrap.remove(); return ok }))
      } else if (r.clip) {
        layer = el('div', 'sg-layer film')
        layer.style.backgroundImage = `url("${baseUrl}")`
        layer.style.backgroundSize = '100% 100%'
        layer.style.clipPath = polygonCss(r.clip)
      } else continue
      if (r.depth === 'mid' && ((card.cardId === '288' && art.assetVersion === 5) ||
          (card.cardId === '031' && art.assetVersion === 4))) {
        // 馬耳與手指保留至畫布邊緣，略微下移以避開卡框頂飾。
        wrap.style.transform = 'translateZ(18px) translateY(2.3%)'
        layer.style.maskImage = 'linear-gradient(to right,transparent,black 5%,black 97%,transparent),linear-gradient(transparent,black 2%,black 89.6%,transparent 95%)'
      }
      wrap.append(layer)
      depth.prepend(wrap)
      layers.set(`relief:${r.id}`, layer)
    }
    // 讓 mid 在 near 下方（depth.prepend 會反序，所以重新排序）
    const order = [...depth.querySelectorAll<HTMLElement>('.sg-relief')].sort((a, b) => (a.classList.contains('mid') ? -1 : 1) - (b.classList.contains('mid') ? -1 : 1))
    order.forEach((n) => depth.insertBefore(n, glints))

    // 動畫用額外圖層
    const extras: ExtraLayer[] = motionDef && (motionDef.kind === 'layers' || motionDef.kind === 'custom') ? motionDef.extras ?? [] : []
    for (const ex of extras) {
      const wrap = el('div', `sg-extra depth-${ex.depth ?? 'mid'} blend-${ex.blend ?? 'normal'}`)
      // 這兩版的光效依人物輪廓對位，和對應浮層共用深度，包含減少動態模式。
      if (card.cardId === '027' && art.assetVersion === 5 && ex.id === 'forefire')
        wrap.style.transform = 'translateZ(26px)'
      if ((card.cardId === '027' && art.assetVersion === 5 && ex.id === 'tongues') ||
          (card.cardId === '032' && art.assetVersion === 6 && ex.id.startsWith('wings-')))
        wrap.style.transform = 'translateZ(18px)'
      if ((card.cardId === '213' && art.assetVersion === 3 && ex.id.startsWith('gems-')) ||
          (card.cardId === '020' && art.assetVersion === 5 && ex.depth === 'mid'))
        wrap.style.transform = 'translateZ(18px)'
      const painted = (card.cardId === '288' && art.assetVersion === 5) ||
        (card.cardId === '212' && art.assetVersion === 3) ||
        (['028','029','030','031','211'].includes(card.cardId) && art.assetVersion === 4)
      if (painted && ex.depth !== 'base') {
        wrap.style.transform = ex.depth === 'near' ? 'translateZ(26px)' : 'translateZ(18px)'
        if (ex.id === 'crown') wrap.style.transform += ' translateY(2.3%)'
        if (ex.id !== 'mantle') wrap.style.maskImage = 'linear-gradient(transparent,black 4%,black 93%,transparent)'
      }
      const isFlow = flowTargets.has(`extra:${ex.id}`)
      if (isFlow) wrap.classList.add('flow')
      const url = urlFor(assetBase, art, ex.src)
      let layer: HTMLElement
      if (isFlow) {
        // 無縫捲動：圖層框 222%，背景橫向重複兩次
        layer = el('div', 'sg-layer')
        layer.style.backgroundImage = `url("${url}")`
        const probe = new Image(); images.push(probe)
        jobs.push(loadImage(probe, url, () => reportError(`extra:${ex.id}`, url)).then((ok) => { if (!ok) wrap.remove(); return ok }))
      } else {
        const l = makeImgLayer(url, `extra:${ex.id}`, '')
        layer = l.box
        jobs.push(l.ok.then((ok) => { if (!ok) wrap.remove(); return ok }))
      }
      wrap.append(layer)
      layers.set(`extra:${ex.id}`, layer)
      if (painted && ex.id === 'crown') depth.insertBefore(wrap,depth.querySelector('.sg-relief.mid'))
      else if (ex.depth === 'base') windowEl.append(wrap)
      else depth.insertBefore(wrap, glints)
    }

    await Promise.all(jobs)
    if (destroyed) return

    if (!(await baseOk)) {
      base.box.remove(); layers.delete('base')
      addFallback('圖片準備中')
      state = 'fallback'
    } else state = 'ready'
    scene.classList.remove('is-loading')

    // 動畫
    if (motionDef && motionDef.kind !== 'none' && !reduced) {
      motion = startMotion({
        cardId: card.cardId, art, motion: motionDef, reduced, layers, windowEl, depthEl: depth,
        baseImage: (base.box.querySelector('img') as HTMLImageElement | null), resolve: (s) => urlFor(assetBase, art, s), onError: reportError,
      })
      syncRun()
    }
  })().catch((e) => {
    // 任何意外都退回缺圖版面，不讓錯誤中斷其他功能
    if (destroyed) return
    console.warn('[renderCard]', card.cardId, e)
    addFallback('圖片準備中')
    state = 'fallback'
    scene.classList.remove('is-loading')
  })

  // ---------- 控制 ----------
  const handle: RenderHandle = {
    ready,
    get state() { return state },
    get face() { return turned ? 'back' : 'front' },
    get paused() { return userPaused },
    flip: (to) => turn(undefined, to),
    pause() { if (destroyed) return; userPaused = true; syncRun() },
    resume() { if (destroyed) return; userPaused = false; syncRun() },
    destroy() {
      if (destroyed) return
      destroyed = true
      state = 'destroyed'
      intro?.cancel(); intro = null
      motion?.destroy(); motion = null
      clearTimeout(flipTimer)
      cleanups.splice(0).forEach((f) => f())
      scene.getAnimations?.({ subtree: true }).forEach((a) => a.cancel())
      images.splice(0).forEach(releaseImage)
      scene.querySelectorAll('canvas').forEach((c) => { c.width = c.height = 0 })
      scene.remove()
    },
  }
  return handle
}
