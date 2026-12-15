import './app.css'
import { Catalog } from '../core/catalog'
import { DailyService, webLocks } from '../core/daily'
import { migrateLegacyDemo } from '../core/legacy'
import { MemoryStorage } from '../core/store'
import type { Card, CardId, PublishedCards } from '../core/types'
import { RARITIES, TOTAL_CARDS } from '../core/types'
import { getCardArt, loadManifest, thumbUrl, backUrl, cssUrl, renderCard, type ArtManifest, type RenderHandle } from '../render'
import { createDeck, DECK_SLOTS } from './deck'
import { drawSky } from './sky'
import { createSound } from './sound'

const $ = <T extends HTMLElement>(q: string) => document.querySelector(q) as T
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
/**
 * 抽卡機制：
 *  - 'letter'（預設，「禱告．拾光」）：不限次數、隨時可抽，不需確認讀經；收藏改為「卡牌總覽」（列出全部已上線的卡）。
 *  - 'daily'：原本的每日一抽（台北午夜換日、需確認讀完 10 章、收藏只存抽過的卡）。建置時設 VITE_DRAW_MODE=daily 可切回。
 */
const MODE: 'letter' | 'daily' = import.meta.env.VITE_DRAW_MODE === 'daily' ? 'daily' : 'letter'
const LETTER = MODE === 'letter'
const ASSET_BASE = (import.meta.env.VITE_ART_BASE as string | undefined) ?? './art/'

/** 以 DOM API 建立元素（文字一律用 textContent，不拼 HTML，避免卡片文字被當成標籤）。 */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string>> = {}, ...kids: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) if (v !== undefined) e.setAttribute(k, v)
  e.append(...kids)
  return e
}

async function loadPublished(): Promise<PublishedCards> {
  const r = await fetch('data/cards.json', { cache: 'no-cache' })
  if (!r.ok) throw new Error(`卡片資料載入失敗（${r.status}）。請先執行 npm run data`)
  return (await r.json()) as PublishedCards
}

async function boot() {
  let published: PublishedCards
  try { published = await loadPublished() } catch (e) {
    $('#hint').textContent = (e as Error).message
    return
  }
  const catalog = Catalog.from(published)
  const preview = catalog.mode === 'preview'
  const manifest: ArtManifest | null = await loadManifest(ASSET_BASE)

  // 卡背圖：首頁 21 張卡背與卡面外框共用
  const back = backUrl(ASSET_BASE, manifest)
  if (back) document.documentElement.style.setProperty('--sg-back', cssUrl(back))

  // ---- 時鐘（預覽版可用 ?now= 或 __shiguang.setNow 模擬跨日）----
  let nowOverride: number | null = null
  const clock = () => nowOverride ?? Date.now()
  // 禱告．拾光模式不保存任何抽卡紀錄（記憶體儲存，重新整理就清空）
  const svc = new DailyService({ storage: LETTER ? new MemoryStorage() : localStorage, catalog, clock, locks: webLocks })
  if (!LETTER) migrateLegacyDemo(localStorage, svc.load(), catalog.legacyMap)

  const sound = createSound($('#sound'))
  const modal = $<HTMLDialogElement>('#modal')
  const draw = $<HTMLButtonElement>('#draw')
  const rail = $('#rail')
  let busy = false
  let scene: RenderHandle | null = null
  let dayTimer = 0

  if (preview) {
    const banner = $('#env-banner')
    banner.hidden = false
    banner.textContent = '預覽版：含尚未上線的卡與暫代圖，僅供內部測試，請勿公開。'
  }
  drawSky($('canvas.stars'))
  let skyTimer = 0
  addEventListener('resize', () => { clearTimeout(skyTimer); skyTimer = window.setTimeout(() => drawSky($('canvas.stars')), 200) })

  // ---- 單卡展示 ----
  function destroyScene() { scene?.destroy(); scene = null }
  // close 事件是非同步的：若在事件送達前就開了新對話框（modal.open 為 true），不可誤殺新的場景
  modal.addEventListener('close', () => { if (modal.open) return; destroyScene(); modal.className = '' })

  function show(...content: Array<Node>) {
    destroyScene()
    const close = h('button', { class: 'close', 'aria-label': '關閉' }, '×')
    close.onclick = () => modal.close()
    modal.replaceChildren(close, ...content)
    if (!modal.open) modal.showModal()
    modal.scrollTop = 0
  }

  function view(id: CardId, mode: 0 | 1 | 2, list?: CardId[]) {
    const card = catalog.get(id)
    if (!card) return
    const tagText = [LETTER ? '禱告．拾光' : '今日的祝福', '卡面預覽', '我的收藏'][mode]
    const stage = h('div', { class: 'stage' })
    const flipBtn = h('button', { class: 'fliptip' }, '↻　查看背面')
    const pauseBtn = h('button', { class: 'pauseWaves', hidden: '' }, 'Ⅱ　暫停動畫')
    const tools = h('div', { class: 'actions' }, flipBtn, pauseBtn)
    const nodes: Node[] = [h('div', { class: 'tag' }, tagText ?? ''), stage, tools]
    if (mode === 0) {
      if (LETTER) {
        const again = h('button', { class: 'main' }, '再抽一張')
        again.onclick = () => { modal.close(); setTimeout(() => letterDraw(), 0) }
        const toAll = h('button', { class: 'link' }, '卡牌總覽'); toAll.onclick = () => { location.href = 'gallery.html' }
        nodes.push(again, toAll, h('div', { class: 'note' }, '不限次數，隨時可以再抽一張'))
      } else {
        const toAlbum = h('button', { class: 'main' }, '查看我的收藏')
        toAlbum.onclick = () => gallery(false)
        nodes.push(toAlbum, h('div', { class: 'note' }, '已自動收藏，明天再來領取祝福'))
      }
    } else {
      const acts = h('div', { class: 'actions' })
      if (mode === 1 && list && list.length > 1) {
        const i = list.indexOf(id)
        const prev = h('button', {}, '‹ 上一張'); prev.onclick = () => view(list[(i + list.length - 1) % list.length]!, 1, list)
        const next = h('button', {}, '下一張 ›'); next.onclick = () => view(list[(i + 1) % list.length]!, 1, list)
        acts.append(prev)
        const back = h('button', { class: 'link' }, '返回列表'); back.onclick = () => gallery(true)
        acts.append(back, next)
      } else {
        const back = h('button', { class: 'link' }, '返回列表'); back.onclick = () => gallery(mode === 1)
        acts.append(back)
      }
      nodes.push(acts)
    }
    show(...nodes)
    modal.className = 'display'
    scene = renderCard(stage, card, {
      manifest, assetBase: ASSET_BASE, showStatus: preview, reducedMotion: reduced,
      onFlip: (face) => { flipBtn.textContent = face === 'back' ? '↻　回到正面' : '↻　查看背面' },
    })
    const mine = scene
    flipBtn.onclick = () => mine.flip()
    const art = getCardArt(manifest, id)
    if (art?.motion && art.motion.kind !== 'none' && !reduced) {
      pauseBtn.hidden = false
      pauseBtn.onclick = () => {
        if (mine.paused) { mine.resume(); pauseBtn.textContent = 'Ⅱ　暫停動畫' } else { mine.pause(); pauseBtn.textContent = '▷　播放動畫' }
      }
    }
  }

  // ---- 收藏 / 預覽列表 ----
  function gallery(pre: boolean) {
    if (busy) return
    refresh()
    const ids = pre ? previewIds() : svc.visibleOwned()
    const grid = h('div', { class: 'grid' })
    for (const id of ids) {
      const c = catalog.get(id)
      if (!c) continue
      const t = thumbUrl(ASSET_BASE, manifest, id)
      const img = h('img', { class: 'thumb', alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' })
      if (t) { img.src = t; img.onerror = () => { img.removeAttribute('src') } }
      const b = h('button', { 'data-card-id': id }, img, c.title, h('small', {}, c.rarity))
      b.onclick = () => view(id, pre ? 1 : 2, pre ? ids : undefined)
      grid.append(b)
    }
    const intro = pre
      ? '點選卡片欣賞效果，預覽不消耗抽卡機會'
      : ids.length ? `已收藏 ${ids.length} / ${TOTAL_CARDS}　·　目前開放 ${catalog.size} 張` : '還沒有收藏。讀完 10 章後，來抽第一張卡吧！'
    const other = h('button', { class: 'link' }, pre ? '返回選卡' : '預覽四種稀有度')
    other.onclick = () => (pre ? modal.close() : gallery(true))
    const nodes: Node[] = [
      h('div', { class: 'tag' }, 'GRACE COLLECTION'), h('h2', {}, pre ? '卡面預覽' : '我的收藏'), h('p', {}, intro),
      h('p', { class: 'collectionInfo' }, '收藏只計一次，全套 366 張，經典金繪・繁體和合本。'), grid,
    ]
    if (!pre ? hasPreview() : true) nodes.push(other)
    show(...nodes)
    modal.className = ''
  }
  /** 預覽：每種稀有度取第一張（目錄內有的才列）。正式版只會看到已上線的卡。 */
  function previewIds(): CardId[] {
    return RARITIES.flatMap((r) => { const c = catalog.all().find((x) => x.rarity === r); return c ? [c.cardId] : [] })
  }
  const hasPreview = () => previewIds().length > 0

  // ---- 每日抽卡 ----
  function refresh() {
    if (LETTER) return refreshLetter()
    document.title = '拾光聖典 · 每日恩典卡'
    $('main section h1').textContent = '今日恩典卡'
    $('main section .tag').textContent = 'DAILY GRACE'
    const dailyAlbum = [...$('#album').childNodes].find((n) => n.nodeType === 3)
    if (dailyAlbum) dailyAlbum.textContent = '我的收藏'
    const claimed = svc.claimedToday()
    const visible = claimed !== null && catalog.has(claimed)
    $('#count').textContent = `${svc.visibleOwned().length} / ${TOTAL_CARDS}`
    $('#preview-link').hidden = !hasPreview()
    let label = '我已讀完 10 章'
    let icon = true
    let hint = `讀完 10 章，從 ${DECK_SLOTS} 張卡背中選一張`
    let note = '每天限抽一張　·　台灣時間午夜更新'
    draw.disabled = false
    if (catalog.size === 0) {
      label = '尚無可抽的卡片'; icon = false; draw.disabled = true
      hint = '卡片陸續上線中，目前還沒有可抽的卡片。'
      note = '每天限抽一張　·　台灣時間午夜更新'
    } else if (claimed && visible) {
      label = '重看今日抽卡'; icon = false; hint = '今天已抽過，重播會顯示同一張卡'; note = '今日已領取　·　台灣時間午夜更新'
    } else if (claimed) {
      label = '今日已領取'; icon = false; draw.disabled = true; hint = '今天已領取過了，明天再來'; note = '台灣時間午夜更新'
    }
    draw.textContent = ''
    if (icon) draw.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg>')
    draw.append(label)
    $('#hint').textContent = hint
    $('#note').textContent = note
    scheduleDayChange()
  }
  function refreshLetter() {
    document.title = '拾光聖典 · 禱告．拾光'
    $('main section h1').textContent = '禱告．拾光'
    $('main section .tag').textContent = 'PRAYER ・ GRACE'
    const albumBtn = $('#album')
    const txt = [...albumBtn.childNodes].find((n) => n.nodeType === 3)
    if (txt) txt.textContent = '卡牌總覽'
    $('#count').textContent = `${catalog.size} 張`
    $('#preview-link').hidden = true
    draw.textContent = ''
    if (catalog.size === 0) {
      draw.append('尚無可抽的卡片'); draw.disabled = true
      $('#hint').textContent = '卡片陸續上線中，目前還沒有可抽的卡片。'
      $('#note').textContent = '不限次數，想禱告時就來抽一張'
      return
    }
    draw.disabled = false
    draw.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.2 5.6L20 10l-4.4 3.6L17 19l-5-3-5 3 1.4-5.4L4 10l5.8-1.4z"/></svg>')
    draw.append('開始禱告')
    $('#hint').textContent = '選一張卡，領受今天給你的話'
    $('#note').textContent = '不限次數　·　想禱告時就來抽一張'
  }
  /** 禱告．拾光：從全部已上線的卡中隨機抽一張（不連續抽到同一張），不計次、不存檔。 */
  let lastLetter: CardId | null = null
  function pickLetter(): CardId | null {
    const ids = catalog.ids()
    if (ids.length === 0) return null
    const pool = ids.length > 1 ? ids.filter((i) => i !== lastLetter) : ids
    const buf = new Uint32Array(1); crypto.getRandomValues(buf)
    return pool[buf[0]! % pool.length]!
  }
  function letterDraw() {
    if (busy || draw.disabled) return
    deck.settle()
    const id = pickLetter()
    if (!id) return
    lastLetter = id
    play(id)
  }
  /** 台北午夜自動換日（也在回到頁面、跨分頁寫入時重新檢查）。 */
  function scheduleDayChange() {
    if (LETTER) return
    clearTimeout(dayTimer)
    dayTimer = window.setTimeout(() => refresh(), Math.min(svc.msUntilNextDay() + 500, 2 ** 31 - 1))
  }

  const deck = createDeck({
    rail, counter: $('#deck-counter'), reduced, isBusy: () => busy, onActivate: () => draw.click(),
    onMove: (slot) => sound.tone(430 + (slot % 4) * 36),
  })
  // 禱告．拾光：卡背可無限滑動，不顯示張數或編號（抽到哪張卡與滑到哪一張卡背無關，全部隨機）
  if (LETTER) { const c = $('#deck-counter'); c.style.visibility = 'hidden'; c.removeAttribute('aria-live') }
  $('#prev').onclick = () => deck.move(-1)
  $('#next').onclick = () => deck.move(1)

  draw.onclick = async () => {
    if (LETTER) return letterDraw()
    if (busy || draw.disabled) return
    deck.settle()
    refresh()
    const today = svc.claimedToday()
    if (today && catalog.has(today)) return play(today)
    await svc.confirmReading() // 模擬「已讀完 10 章」確認；正式版改由伺服器端確認來源提供
    const reveal = h('button', { class: 'main', id: 'reveal' }, '✦　翻開這張卡　✦')
    reveal.onclick = () => void claim()
    const again = h('button', { class: 'link' }, '重新選卡'); again.onclick = () => modal.close()
    show(
      h('div', { class: 'tag' }, 'DAILY GRACE'), h('h2', {}, '今日讀經完成'),
      h('p', {}, `你選了第 ${deck.selected() + 1} 張卡。今天只能抽一次。`), h('br'), h('br'), reveal, again,
    )
    modal.className = ''
  }

  let claiming = false
  async function claim() {
    if (busy || claiming) return // 介面層也擋連點；資料層（DailyService）另有冪等保證
    claiming = true
    let r: Awaited<ReturnType<typeof svc.claimToday>>
    try { r = await svc.claimToday() } finally { claiming = false } // 冪等：連點、重整、多分頁都只會領一張
    refresh()
    switch (r.status) {
      case 'claimed': case 'already': modal.close(); play(r.cardId); break
      case 'storage-error': $('#note').textContent = '瀏覽器無法保存紀錄，今日卡片未領取'; modal.close(); break
      case 'empty-pool': modal.close(); break
      case 'needs-confirmation': modal.close(); break
    }
  }

  function play(id: CardId) {
    if (busy) return
    busy = true
    rail.classList.add('opening');
    [392, 494, 587, 784, 988, 1175].forEach((f, j) => sound.tone(f, j * 0.13))
    setTimeout(() => { busy = false; rail.classList.remove('opening'); refresh(); view(id, 0) }, reduced ? 0 : 1000)
  }

  $('#album').addEventListener('click', () => { if (LETTER) location.href = 'gallery.html'; else gallery(false) })
  $('#preview-link').addEventListener('click', () => gallery(true))
  addEventListener('focus', refresh)
  addEventListener('storage', refresh)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })
  refresh()

  // ---- 預覽版除錯鉤子（正式版不提供）----
  if (preview) {
    const q = new URLSearchParams(location.search).get('now')
    if (q && !Number.isNaN(Date.parse(q))) nowOverride = Date.parse(q)
    ;(window as unknown as Record<string, unknown>).__shiguang = {
      svc, catalog, manifest,
      setNow(v: string | number | null) { nowOverride = v === null ? null : typeof v === 'number' ? v : Date.parse(v); refresh() },
      resetState() { localStorage.clear(); location.reload() },
      get activeScene() { return scene },
      view: (id: CardId) => view(id, 1),
      refresh,
    }
  }
}

void boot()
export type { Card }

// PWA：只在正式建置註冊 Service Worker（開發模式不註冊，避免快取干擾）
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* 不支援或被封鎖時略過 */ }) })
}
