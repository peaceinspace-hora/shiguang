import '../app/app.css'
import './gallery.css'
import { Catalog } from '../core/catalog'
import type { CardId, PublishedCards, Rarity } from '../core/types'
import { RARITIES, TOTAL_CARDS } from '../core/types'
import { cssUrl, backUrl, getCardArt, loadManifest, renderCard, thumbUrl, type ArtManifest, type RenderHandle } from '../render'

const $ = <T extends HTMLElement>(q: string) => document.querySelector(q) as T
const ASSET_BASE = (import.meta.env.VITE_ART_BASE as string | undefined) ?? './art/'
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string>> = {}, ...kids: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) if (v !== undefined) e.setAttribute(k, v)
  e.append(...kids)
  return e
}

async function boot() {
  const r = await fetch('data/cards.json', { cache: 'no-cache' })
  if (!r.ok) { $('#summary').textContent = `卡片資料載入失敗（${r.status}）`; return }
  const catalog = Catalog.from((await r.json()) as PublishedCards)
  const manifest: ArtManifest | null = await loadManifest(ASSET_BASE)
  const back = backUrl(ASSET_BASE, manifest)
  if (back) document.documentElement.style.setProperty('--sg-back', cssUrl(back))
  if (catalog.mode === 'preview') { const b = $('#env-banner'); b.hidden = false; b.textContent = '預覽版：含尚未上線的卡與暫代圖，僅供內部測試，請勿公開。' }

  const modal = $<HTMLDialogElement>('#modal')
  let scene: RenderHandle | null = null
  const destroyScene = () => { scene?.destroy(); scene = null }
  modal.addEventListener('close', () => { if (modal.open) return; destroyScene(); modal.className = '' })

  let rarity: Rarity | 'all' = 'all'
  let query = ''
  let shown: CardId[] = []

  function view(id: CardId) {
    const card = catalog.get(id); if (!card) return
    destroyScene()
    const i = shown.indexOf(id)
    const stage = h('div', { class: 'stage' })
    const flipBtn = h('button', { class: 'fliptip' }, '↻　查看背面')
    const pauseBtn = h('button', { class: 'pauseWaves', hidden: '' }, 'Ⅱ　暫停動畫')
    const close = h('button', { class: 'close', 'aria-label': '關閉' }, '×'); close.onclick = () => modal.close()
    const prev = h('button', {}, '‹ 上一張'); prev.onclick = () => shown.length && view(shown[(i + shown.length - 1) % shown.length]!)
    const next = h('button', {}, '下一張 ›'); next.onclick = () => shown.length && view(shown[(i + 1) % shown.length]!)
    const back2 = h('button', { class: 'link' }, '返回列表'); back2.onclick = () => modal.close()
    const nodes: Node[] = [close, h('div', { class: 'tag' }, `卡牌總覽　${id} / ${TOTAL_CARDS}`), stage, h('div', { class: 'actions' }, flipBtn, pauseBtn)]
    if (i >= 0 && shown.length > 1) nodes.push(h('div', { class: 'actions' }, prev, back2, next)); else nodes.push(h('div', { class: 'actions' }, back2))
    modal.replaceChildren(...nodes)
    if (!modal.open) modal.showModal()
    modal.className = 'display'
    scene = renderCard(stage, card, {
      manifest, assetBase: ASSET_BASE, showStatus: catalog.mode === 'preview', reducedMotion: reduced,
      onFlip: (face) => { flipBtn.textContent = face === 'back' ? '↻　回到正面' : '↻　查看背面' },
    })
    const mine = scene
    flipBtn.onclick = () => mine.flip()
    const art = getCardArt(manifest, id)
    if (art?.motion && art.motion.kind !== 'none' && !reduced) {
      pauseBtn.hidden = false
      pauseBtn.onclick = () => { if (mine.paused) { mine.resume(); pauseBtn.textContent = 'Ⅱ　暫停動畫' } else { mine.pause(); pauseBtn.textContent = '▷　播放動畫' } }
    }
  }

  const grid = $('#grid')
  function render() {
    const q = query.trim().toLowerCase()
    const list = catalog.all().filter((c) => (rarity === 'all' || c.rarity === rarity) &&
      (!q || [c.cardId, c.title, c.reference, c.verse, c.line].some((s) => s.toLowerCase().includes(q))))
    shown = list.map((c) => c.cardId)
    grid.replaceChildren(...list.map((c) => {
      const t = thumbUrl(ASSET_BASE, manifest, c.cardId)
      const img = h('img', { class: 'thumb', alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' })
      if (t) { img.src = t; img.onerror = () => img.removeAttribute('src') }
      const b = h('button', { 'data-card-id': c.cardId }, img, h('span', { class: 'no' }, c.cardId), h('span', { class: 't' }, c.title), h('small', { class: c.rarity }, c.rarity))
      b.onclick = () => view(c.cardId)
      return b
    }))
    $('#none').hidden = list.length > 0
    const counts = RARITIES.map((r) => `${r} ${catalog.all().filter((c) => c.rarity === r).length}`).join('・')
    $('#summary').textContent = `已上線 ${catalog.size} / ${TOTAL_CARDS} 張（${counts}）　·　目前顯示 ${list.length} 張`
  }

  const chips = $('#chips')
  for (const r of ['all', ...RARITIES] as const) {
    const b = h('button', { 'aria-pressed': String(r === 'all'), 'data-rarity': r }, r === 'all' ? '全部' : r)
    b.onclick = () => { rarity = r; chips.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); render() }
    chips.append(b)
  }
  $<HTMLInputElement>('#q').addEventListener('input', (e) => { query = (e.target as HTMLInputElement).value; render() })
  render()
}
void boot()

// PWA：只在正式建置註冊 Service Worker（開發模式不註冊，避免快取干擾）
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* 不支援或被封鎖時略過 */ }) })
}
