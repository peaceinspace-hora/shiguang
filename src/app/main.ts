import './app.css'
import { Catalog } from '../core/catalog'
import { DailyService, webLocks } from '../core/daily'
import { migrateLegacyDemo } from '../core/legacy'
import { daysToMonthEnd, isLastDayOfMonth, isPastorId, noonOf, parseSeason, type SeasonConfig } from '../core/season'
import { MemoryStorage, PrefixStorage } from '../core/store'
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
 *  - 'daily'（預設）：每天只能抽一張（台北午夜換日）、收藏只存抽過的卡（我的收藏）。2026-12-15 起不再要求確認讀完 10 章。
 *  - 'letter'：不限次數、隨時可抽，不存紀錄；「卡牌總覽」列出全部已上線的卡。建置時設 VITE_DRAW_MODE=letter 可切換。
 */
const MODE: 'letter' | 'daily' = import.meta.env.VITE_DRAW_MODE === 'letter' ? 'letter' : 'daily'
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

async function loadSeason(): Promise<SeasonConfig | null> {
  try {
    const r = await fetch('data/season.json', { cache: 'no-cache' })
    return r.ok ? parseSeason(await r.json()) : null
  } catch { return null }
}
/** 月/日（不補零），例如 2027-01-01 → 1/1。 */
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`

async function boot() {
  let published: PublishedCards
  try { published = await loadPublished() } catch (e) {
    $('#hint').textContent = (e as Error).message
    return
  }
  const catalog = Catalog.from(published)
  const season = LETTER ? null : await loadSeason()
  // 測試用：網址加 ?today=2027-02-12 就會以那一天（台北中午）運作，資料存在獨立空間，不影響真實紀錄。
  const simParam = new URLSearchParams(location.search).get('today')
  const simDay = !LETTER && simParam && /^\d{4}-\d{2}-\d{2}$/.test(simParam) && !Number.isNaN(Date.parse(simParam)) ? simParam : null
  const preview = catalog.mode === 'preview'
  const manifest: ArtManifest | null = await loadManifest(ASSET_BASE)

  // 卡背圖：首頁 21 張卡背與卡面外框共用
  const back = backUrl(ASSET_BASE, manifest)
  if (back) document.documentElement.style.setProperty('--sg-back', cssUrl(back))

  // ---- 時鐘（預覽版可用 ?now= 或 __shiguang.setNow 模擬跨日）----
  let nowOverride: number | null = null
  const clock = () => nowOverride ?? (simDay ? noonOf(simDay) : Date.now())
  // 禱告．拾光模式不保存任何抽卡紀錄（記憶體儲存，重新整理就清空）
  const storage = LETTER ? new MemoryStorage() : simDay ? new PrefixStorage(localStorage, 'sim:') : localStorage
  const svc = new DailyService({ storage, catalog, clock, locks: webLocks, season })
  if (!LETTER && !simDay) migrateLegacyDemo(localStorage, svc.load(), catalog.legacyMap)
  if (simDay) {
    const sb = document.createElement('div'); sb.id = 'sim-banner'
    sb.textContent = `模擬日期：${simDay}（測試用，資料與你的真實紀錄分開）`
    document.body.prepend(sb)
  }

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

  function view(id: CardId, mode: 0 | 1 | 2 | 3, list?: CardId[]) {
    const card = catalog.get(id)
    if (!card) return
    const tagText = [LETTER ? '禱告．拾光' : '今日的祝福', '卡面預覽', '我的收藏', '天父的信'][mode]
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
    } else if (mode === 3) {
      const again = h('button', { class: 'main' }, '再抽一封')
      again.onclick = () => { modal.close(); setTimeout(() => openLetter(), 0) }
      const backBtn = h('button', { class: 'link' }, '返回集卡冊'); backBtn.onclick = () => modal.close()
      nodes.push(again, backBtn, h('div', { class: 'note' }, '只從你已收集的卡裡抽，不限次數'))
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
        const back = h('button', { class: 'link' }, tabsOn && mode === 2 ? '返回集卡冊' : '返回列表'); back.onclick = () => (tabsOn && mode === 2 ? modal.close() : gallery(mode === 1))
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
    document.title = '拾光聖典 · 禱告．拾光'
    $('main section h1').textContent = '禱告．拾光'
    $('main section .tag').textContent = 'PRAYER ・ GRACE'
    const dailyAlbum = [...$('#album').childNodes].find((n) => n.nodeType === 3)
    if (dailyAlbum) dailyAlbum.textContent = '我的收藏'
    const claimed = svc.claimedToday()
    const visible = claimed !== null && catalog.has(claimed)
    const info = svc.seasonInfo()
    applySeasonUi(info)
    $('#count').textContent = `${svc.visibleOwned().length} / ${TOTAL_CARDS}`
    $('#preview-link').hidden = !hasPreview()
    let label = '開始禱告'
    let icon = true
    let hint = '選一張卡，領受今天給你的話'
    let note = '每天一張　·　台灣時間午夜更新'
    draw.disabled = false
    if (catalog.size === 0) {
      label = '尚無可抽的卡片'; icon = false; draw.disabled = true
      hint = '卡片陸續上線中，目前還沒有可抽的卡片。'
      note = '每天一張　·　台灣時間午夜更新'
    } else if (info?.phase === 'pre' && season) {
      label = `${md(season.startDay)} 開始`; icon = false; draw.disabled = true
      hint = `讀經樂 ${season.startDay.slice(0, 4)}/${md(season.startDay)} 開始，還有 ${info.daysUntilStart} 天`
      note = '每天一張　·　台灣時間午夜更新'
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
  // ---- 讀經樂：進度、分頁、集卡冊與天父的信 ----
  let tabsOn = false
  let tab: 'draw' | 'album' = 'draw'
  function applySeasonUi(info: ReturnType<typeof svc.seasonInfo>) {
    const badge = $('#season-badge'), bar = $('#season-bar'), tip = $('#pastor-tip')
    tabsOn = !LETTER && !!info && ((info.phase === 'active' && info.dayNumber >= 2) || info.phase === 'post')
    $('#tabs').hidden = !tabsOn
    $('#album').hidden = tabsOn
    if (!tabsOn && tab === 'album') showTab('draw')
    if (!info || !season) { badge.hidden = true; bar.hidden = true; tip.hidden = true; return }
    badge.hidden = false
    if (info.phase === 'pre') { badge.textContent = `${md(season.startDay)} 開始`; bar.hidden = true }
    else if (info.phase === 'active') {
      badge.textContent = `讀經第 ${info.dayNumber} 天 · ${info.dayNumber}/${info.length}`
      bar.hidden = false; ($('#season-bar i') as HTMLElement).style.width = `${Math.min(100, (info.dayNumber / info.length) * 100)}%`
    } else { badge.textContent = '讀經樂完成 · 持續抽卡'; bar.hidden = false; ($('#season-bar i') as HTMLElement).style.width = '100%' }
    // 牧師卡限定日提示：只在牧師卡真的上線後才顯示
    const today = svc.today()
    const left = daysToMonthEnd(today)
    if (season.pastor.enabled && catalog.pastorIds().length > 0 && info.phase !== 'pre' && left <= 7) {
      const last = new Date(Date.parse(today) + left * 86_400_000).toISOString().slice(0, 10)
      tip.textContent = left === 0 ? '★ 今天是牧師卡限定日' : `★ ${md(last)} 牧師卡限定日（還有 ${left} 天）`
      tip.hidden = false
    } else tip.hidden = true
  }
  function showTab(t: 'draw' | 'album') {
    tab = t
    $('#draw-view').hidden = t !== 'draw'
    $('#album-view').hidden = t !== 'album'
    $('#tab-draw').setAttribute('aria-selected', String(t === 'draw'))
    $('#tab-album').setAttribute('aria-selected', String(t === 'album'))
    if (t === 'album') { renderAlbum(); window.scrollTo(0, 0) }
  }
  function renderAlbum() {
    const root = $('#album-view')
    const owned = svc.visibleOwned()
    const pool = svc.letterPool()
    const total = catalog.ids().length + catalog.pastorIds().length
    const letterBtn = h('button', { class: 'main', id: 'letter-btn' }, '打開天父的信')
    letterBtn.disabled = pool.length === 0
    letterBtn.onclick = () => openLetter()
    const letterBox = h('section', { class: 'letterBox' },
      h('h2', {}, '天父的信'),
      h('p', {}, pool.length ? `從你已收集的 ${pool.length} 張卡裡，抽一封給此刻的你` : '先去抽今天的卡，收藏的卡就能成為天父的信'),
      letterBtn, h('div', { class: 'note' }, '不限次數'))
    const grid = h('div', { class: 'grid' })
    const ordered = [...owned].sort((a, b) => Number(isPastorId(b)) - Number(isPastorId(a)) || a.localeCompare(b))
    for (const id of ordered) {
      const c = catalog.get(id)
      if (!c) continue
      const t = thumbUrl(ASSET_BASE, manifest, id)
      const img = h('img', { class: 'thumb', alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' })
      if (t) { img.src = t; img.onerror = () => { img.removeAttribute('src') } }
      const b = h('button', { 'data-card-id': id, ...(isPastorId(id) ? { class: 'pastorCard' } : {}) }, img, c.title, h('small', {}, isPastorId(id) ? '牧師卡' : c.rarity))
      b.onclick = () => view(id, 2)
      grid.append(b)
    }
    for (let i = 0; i < Math.min(6, Math.max(0, total - owned.length)); i++) grid.append(h('div', { class: 'ph', 'aria-hidden': 'true' }, '?'))
    const head = h('div', { class: 'albumHead' }, h('h2', {}, '集卡冊'), h('small', {}, `${owned.length} / ${total}`))

    // 備份與還原
    const code = svc.exportCode() ?? ''
    const out = h('textarea', { readonly: '', 'aria-label': '我的進度碼', rows: '3' }); out.value = code
    const copy = h('button', { class: 'link' }, '複製進度碼')
    const msg = h('span', { class: 'msg', 'aria-live': 'polite' }, backupNote)
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(code); backupNote = '已複製' } catch { out.select(); backupNote = '請手動複製上方文字' }
      msg.textContent = backupNote
    }
    const inp = h('textarea', { 'aria-label': '貼上進度碼', rows: '3', placeholder: 'SG1-…' })
    const restore = h('button', { class: 'link' }, '還原進度')
    restore.onclick = async () => {
      const r = await svc.importCode(inp.value)
      if (!r.ok) { backupNote = r.error; msg.textContent = backupNote; return }
      backupNote = `已還原：新增 ${r.added} 張${r.skipped ? `，${r.skipped} 天本機已有，保留原樣` : ''}`
      refresh(); renderAlbum()
      ;($('#album-view .backup') as HTMLDetailsElement).open = true
    }
    const backup = h('details', { class: 'backup' }, h('summary', {}, '備份與還原進度'),
      h('p', {}, '換手機、清除瀏覽器資料前，先複製進度碼；在新手機貼上就能還原。進度碼只記錄「哪一天領到哪一張卡」，沒有個人資料。建議把這個網站「加入主畫面」，用桌面圖示開啟。'),
      out, h('div', { class: 'row' }, copy, msg), inp, h('div', { class: 'row' }, restore))
    root.replaceChildren(letterBox, head, grid, backup)
  }
  const lastPick = { id: null as CardId | null }
  let backupNote = ''
  function openLetter() {
    if (busy) return
    const pool = svc.letterPool()
    if (pool.length === 0) return
    const cand = pool.length > 1 ? pool.filter((i) => i !== lastPick.id) : pool
    const buf = new Uint32Array(1); crypto.getRandomValues(buf)
    const id = cand[buf[0]! % cand.length]!
    lastPick.id = id
    view(id, 3)
  }
  $('#tab-draw').onclick = () => showTab('draw')
  $('#tab-album').onclick = () => showTab('album')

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
  // 卡背可無限滑動，不顯示張數或編號（抽到哪張卡與停在哪一張卡背無關）
  { const c = $('#deck-counter'); c.style.visibility = 'hidden'; c.removeAttribute('aria-live') }
  $('#prev').onclick = () => deck.move(-1)
  $('#next').onclick = () => deck.move(1)

  draw.onclick = async () => {
    if (LETTER) return letterDraw()
    if (busy || draw.disabled) return
    deck.settle()
    refresh()
    const today = svc.claimedToday()
    if (today && catalog.has(today)) return play(today)
    // 2026-12-15 起不再要求確認讀完 10 章：每天第一次按下就直接領取（DailyService 內部仍需要一筆確認紀錄，這裡自動補上）
    await svc.confirmReading()
    await claim()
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
      case 'before-season': modal.close(); break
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
