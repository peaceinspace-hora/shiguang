/**
 * 示範版入口：把完整的遊戲流程（登入、今日抽卡、月底牧師卡、集卡冊、天父的信、一日限定領取、
 * 活動結束後解鎖）接在「模擬伺服器」上。畫面與卡面沿用正式網站的元件。
 * 正式版只要把 MockApi 換成對 docs/api-contract-v01.md 的真實 HTTP 呼叫，畫面不用重做。
 */
import '../app/app.css'
import './demo.css'
import type { Card, CardId, PublishedCards } from '../core/types'
import { backUrl, cssUrl, getCardArt, loadManifest, renderCard, thumbUrl, type ArtManifest, type RenderHandle } from '../render'
import { createDeck } from '../app/deck'
import { drawSky } from '../app/sky'
import { createSound } from '../app/sound'
import { CATEGORY_LABEL, DEMO_EVENT, buildDemoCards, categoryOf } from './demoData'
import { ApiError, MockApi } from './mockApi'

const $ = <T extends HTMLElement>(q: string) => document.querySelector(q) as T
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const ASSET_BASE = '../art/'
const TZ_MS = 8 * 3600_000

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string>> = {}, ...kids: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) if (v !== undefined) e.setAttribute(k, v)
  e.append(...kids)
  return e
}
const fmt = (ms: number) => new Date(ms + TZ_MS).toISOString().slice(0, 16).replace('T', ' ')
const WEEK = ['日', '一', '二', '三', '四', '五', '六']
const weekday = (ms: number) => WEEK[new Date(ms + TZ_MS).getUTCDay()]!
const pad = (n: number) => String(n).padStart(3, '0')

async function boot() {
  const r = await fetch('../data/cards.json', { cache: 'no-cache' }).catch(() => null)
  const manifest0 = await loadManifest(ASSET_BASE)
  if (!r || !r.ok || !manifest0) { $('#hint').textContent = '資料載入失敗，請稍後再試。'; return }
  const published = (await r.json()) as PublishedCards
  const general = published.cards.filter((c) => c.released).sort((a, b) => a.cardId.localeCompare(b.cardId))
  const demo = buildDemoCards(general, manifest0)
  const manifest: ArtManifest = demo.manifest
  const cards = new Map<CardId, Card>([...general, ...demo.cards].map((c) => [c.cardId, c]))
  const api = new MockApi(general.map((c) => c.cardId), new Set(general.map((c) => c.cardId)))

  const back = backUrl(ASSET_BASE, manifest)
  if (back) document.documentElement.style.setProperty('--sg-back', cssUrl(back))
  drawSky($('canvas.stars'))

  const sound = createSound($('#sound'))
  const modal = $<HTMLDialogElement>('#modal')
  const draw = $<HTMLButtonElement>('#draw')
  const pastor = $<HTMLButtonElement>('#pastor')
  const rail = $('#rail')
  const login = $('#login')
  const panel = $('#panel')
  let busy = false
  let scene: RenderHandle | null = null
  let pendingEvent = false
  let mode: 'daily' | 'letter' = 'daily'

  // ---- 視窗 ----
  function destroyScene() { scene?.destroy(); scene = null }
  modal.addEventListener('close', () => { if (modal.open) return; destroyScene(); modal.className = '' })
  function show(...content: Node[]) {
    destroyScene()
    const close = h('button', { class: 'close', 'aria-label': '關閉' }, '×')
    close.onclick = () => modal.close()
    modal.replaceChildren(close, ...content)
    if (!modal.open) modal.showModal()
    modal.scrollTop = 0
  }
  function message(title: string, body: string, ...extra: Node[]) {
    show(h('div', { class: 'tag' }, 'GRACE'), h('h2', {}, title), h('p', { class: 'msg' }, body), ...extra)
    modal.className = ''
  }
  const fail = (e: unknown) => {
    if (e instanceof ApiError) {
      if (e.status === 401) { login.hidden = false; return }
      message('現在不能這樣做', e.message)
    } else { message('發生錯誤', e instanceof Error ? e.message : String(e)) }
    void refresh()
  }

  // ---- 單卡展示 ----
  function view(id: CardId, tag: string, extra: Node[] = [], count = 0) {
    const card = cards.get(id)
    if (!card) return
    const cat = categoryOf(id)
    const stage = h('div', { class: 'stage' })
    const flipBtn = h('button', { class: 'fliptip' }, '↻　查看背面')
    const nodes: Node[] = [h('div', { class: 'tag' }, tag), stage, h('div', { class: 'actions' }, flipBtn)]
    if (cat !== 'general') nodes.push(h('div', { class: `cat-tag ${cat}` }, CATEGORY_LABEL[cat]))
    if (count > 1) nodes.push(h('div', {}, h('span', { class: 'count-tag' }, `已擁有 ×${count}`)))
    nodes.push(...extra)
    show(...nodes)
    modal.className = 'display'
    scene = renderCard(stage, card, {
      manifest, assetBase: ASSET_BASE, reducedMotion: reduced,
      onFlip: (face) => { flipBtn.textContent = face === 'back' ? '↻　回到正面' : '↻　查看背面' },
    })
    // 示範卡：卡面角標改成分類名稱，卡號不顯示「/ 366」
    if (cat !== 'general') {
      stage.classList.add('demo-fake')
      const badge = stage.querySelector('.sg-badge'); if (badge) badge.textContent = CATEGORY_LABEL[cat]
      const small = stage.querySelector('.sg-copy small'); if (small) small.textContent = `${card.reference}　✦　${card.cardId}`
    }
    const mine = scene
    flipBtn.onclick = () => mine.flip()
  }
  const toAlbum = () => { const b = h('button', { class: 'main' }, '查看集卡冊'); b.onclick = () => void collection(); return b }

  function play(id: CardId, tag: string, extra: Node[] = [], count = 0) {
    if (busy) return
    busy = true
    rail.classList.add('opening')
    ;[392, 494, 587, 784, 988, 1175].forEach((f, j) => sound.tone(f, j * 0.13))
    setTimeout(() => { busy = false; rail.classList.remove('opening'); void refresh(); view(id, tag, extra, count) }, reduced ? 0 : 1000)
  }

  // ---- 主畫面狀態 ----
  async function updateCount(phase: string, logged: boolean) {
    if (logged && phase !== 'after') {
      const c = await api.collection()
      $('#count').textContent = `${c.cards.filter((x) => Number(x.cardId) <= 374).length} / 374`
    } else $('#count').textContent = phase === 'after' ? '全部解鎖' : ''
  }
  async function refresh() {
    const cfg = await api.config()
    const logged = api.settings.loggedIn
    login.hidden = logged
    $('#statusbar').replaceChildren(
      h('span', {}, '模擬時間 ', h('b', {}, `${fmt(cfg.serverTime)}（週${weekday(cfg.serverTime)}）`)),
      h('span', { class: 'chip' }, { before: '尚未開跑', active: '活動進行中', after: '活動已結束' }[cfg.phase]),
      h('span', { class: `chip${cfg.isPastorDay ? ' on' : ''}` }, cfg.isPastorDay ? '今天是牧師日' : '一般日'),
    )
    document.body.classList.toggle('letter', mode === 'letter')
    deck.setFan(mode === 'letter')
    $('main section h1').textContent = mode === 'letter' ? '天父的信' : '禱告．拾光'
    $('#letter').textContent = mode === 'letter' ? '今日抽卡' : '天父的信'
    if (mode === 'letter') {
      draw.disabled = false; pastor.hidden = true
      draw.textContent = '開始禱告'
      $('#hint').textContent = '選一張卡，從你收藏的卡裡領受一封給你的話'
      $('#note').textContent = '不限次數　·　不留紀錄'
      await updateCount(cfg.phase, logged)
      return
    }
    let label = '開始禱告'
    let hint = '選一張卡，領受今天給你的話'
    let note = '每天一張　·　台灣時間午夜更新'
    draw.disabled = false
    pastor.hidden = true
    if (cfg.phase === 'before') { label = '2027-01-01 開跑'; draw.disabled = true; hint = '活動還沒開始，請在控制面板跳到開跑日。' }
    else if (cfg.phase === 'after') { label = '活動已結束'; draw.disabled = true; hint = '集卡冊已全部解鎖，天父的信牌庫是全部 374 張。'; note = '今日抽卡已關閉' }
    else if (logged) {
      const me = await api.me()
      if (me.general.status === 'claimed') { label = '重看今日抽卡'; hint = '今天已抽過，重播會顯示同一張卡'; note = '今日已領取　·　台灣時間午夜更新' }
      if (cfg.isPastorDay) {
        pastor.hidden = false
        pastor.textContent = me.pastor.status === 'claimed' ? '重看今日牧師卡' : '月底牧師卡'
        note = '牧師日：一般卡與牧師卡各可抽一張'
      }
    }
    draw.textContent = label
    $('#hint').textContent = hint
    $('#note').textContent = note
    await updateCount(cfg.phase, logged)
    if (logged && pendingEvent) { pendingEvent = false; void eventDialog() }
  }

  // ---- 今日抽卡 / 牧師卡 ----
  draw.onclick = async () => {
    if (busy) return
    if (!api.settings.loggedIn && !(mode === 'letter' && (await api.config()).phase === 'after')) { login.hidden = false; return }
    deck.settle()
    if (mode === 'letter') return letterDraw()
    try {
      const res = await api.drawGeneral()
      const tag = res.category === 'period' ? '期間限定卡！' : res.status === 'already' ? '今日的祝福（重播）' : '今日的祝福'
      play(res.cardId, tag, [toAlbum(), h('div', { class: 'note' }, '已自動收藏，明天再來領取祝福')])
    } catch (e) { fail(e) }
  }
  pastor.onclick = async () => {
    if (busy) return
    if (!api.settings.loggedIn) { login.hidden = false; return }
    try {
      const res = await api.drawPastor()
      play(res.cardId, res.status === 'already' ? '月底牧師卡（重播）' : '月底牧師卡', [toAlbum(), h('div', { class: 'note' }, '牧師日可重複抽到同一張，張數會累計')], res.count)
    } catch (e) { fail(e) }
  }

  // ---- 集卡冊 ----
  async function collection() {
    if (!api.settings.loggedIn) { login.hidden = false; return }
    const cfg = await api.config()
    const owned = new Map((await api.collection()).cards.map((c) => [c.cardId, c.count]))
    const grid = h('div', { class: 'cgrid' })
    const cell = (id: CardId, n: number) => {
      const cat = categoryOf(id)
      const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' })
      const t = thumbUrl(ASSET_BASE, manifest, id)
      if (t) img.src = t
      const b = h('button', { class: cat, 'data-card-id': id }, img, h('span', { class: 'no' }, id))
      if (n > 1) b.append(h('span', { class: 'n' }, `×${n}`))
      b.onclick = () => view(id, '我的收藏', [h('div', { class: 'actions' }, (() => { const x = h('button', { class: 'link' }, '返回集卡冊'); x.onclick = () => void collection(); return x })())], n)
      return b
    }
    let have = 0
    for (let i = 1; i <= 374; i++) {
      const id = pad(i)
      const n = owned.get(id) ?? 0
      if (n > 0) { have++; grid.append(cell(id, n)) }
      else if (cfg.unlockedAll) grid.append(cell(id, 0))
      else grid.append(h('div', { class: `slot${i > 366 ? ' pastor' : ''}` }, id))
    }
    const limited = [...owned.keys()].filter((id) => Number(id) > 374).sort()
    for (const id of limited) grid.append(cell(id, owned.get(id) ?? 1))
    show(
      h('div', { class: 'tag' }, 'GRACE COLLECTION'), h('h2', {}, '集卡冊'),
      h('p', {}, cfg.unlockedAll ? '活動結束，374 張全部解鎖。限定卡只有領過的人擁有。' : `已擁有 ${have} / 374　·　限定卡 ${limited.length} 張`),
      h('p', { class: 'legend' }, '空格只顯示編號；367–374 是牧師卡；375 起的限定卡領到才會出現。'), grid,
    )
    modal.className = ''
  }
  $('#album').onclick = () => void collection()

  // ---- 天父的信 ----
  async function letterDraw() {
    try {
      const { cardId } = await api.letter()
      const again = h('button', { class: 'main' }, '再抽一封')
      again.onclick = () => { modal.close(); setTimeout(() => void letterDraw(), 0) }
      play(cardId, '天父的信', [again, h('div', { class: 'note' }, '不限次數，不留紀錄')])
    } catch (e) {
      if (e instanceof ApiError && e.code === 'empty-collection') message('天父的信', e.message)
      else fail(e)
    }
  }
  $('#letter').onclick = async () => {
    if (mode === 'daily' && !api.settings.loggedIn && (await api.config()).phase !== 'after') { login.hidden = false; return }
    mode = mode === 'letter' ? 'daily' : 'letter'
    await refresh()
  }

  // ---- 一日限定卡 ----
  async function eventDialog() {
    if (!api.settings.loggedIn) { pendingEvent = true; login.hidden = false; return }
    try {
      const info = await api.eventInfo(DEMO_EVENT.token)
      const ends = fmt(Date.parse(info.endsAt))
      if (info.state === 'not-started') return message('活動尚未開始', `${info.title}\n領取時間是 ${fmt(Date.parse(DEMO_EVENT.startAt))} 到 ${ends}。`)
      if (info.state === 'expired') return message('已超過領取時間', `${info.title}\n領取時間已在 ${ends} 結束，不補發。`)
      const go = h('button', { class: 'main' }, '領取限定卡')
      go.onclick = async () => {
        try {
          const res = await api.eventClaim(DEMO_EVENT.token)
          modal.close(); setTimeout(() => { view(res.cardId, res.status === 'already' ? '一日限定卡（已領過）' : '一日限定卡！', [toAlbum()]); void refresh() }, 0)
        } catch (e) { fail(e) }
      }
      show(h('div', { class: 'tag' }, 'EVENT'), h('h2', {}, info.title), h('p', { class: 'msg' }, `領取期限：${ends}（聚會結束後 1 小時）`), go)
      modal.className = ''
    } catch (e) { fail(e) }
  }

  // ---- 登入（模擬）----
  $('#login-btn').onclick = async () => { await api.login(); await refresh() }

  // ---- 控制面板 ----
  const simInput = $<HTMLInputElement>('#sim-input')
  const syncPanel = () => {
    simInput.value = fmt(api.now).replace(' ', 'T')
    $<HTMLSelectElement>('#roll').value = String(api.settings.periodRoll)
    $<HTMLSelectElement>('#force').value = api.settings.forcePastor ?? ''
  }
  const setNow = async (ms: number) => { api.setNow(ms); syncPanel(); await refresh() }
  const jumps: Array<[string, string]> = [
    ['開跑日 1/1', '2027-01-01T09:00'], ['第一個牧師日 1/31', '2027-01-31T09:00'],
    ['大年初一 2/6 11:00（限定卡開放）', '2027-02-06T11:00'], ['大年初一 2/6 14:00（已逾時）', '2027-02-06T14:00'],
    ['期間限定 3/5', '2027-03-05T09:00'], ['最後牧師日 12/31', '2027-12-31T09:00'], ['活動結束 2028/1/1', '2028-01-01T09:00'],
  ]
  $('#quick').replaceChildren(...jumps.map(([label, iso]) => { const b = h('button', {}, label); b.onclick = () => void setNow(Date.parse(`${iso}:00+08:00`)); return b }))
  const force = $<HTMLSelectElement>('#force')
  force.replaceChildren(h('option', { value: '' }, '隨機（正式規則）'), ...[367, 368, 369, 370, 371, 372, 373, 374].map((n) => h('option', { value: pad(n) }, `${pad(n)} ${cards.get(pad(n))?.title ?? ''}`)))
  force.onchange = () => api.setForcePastor(force.value || null)
  $<HTMLSelectElement>('#roll').onchange = (e) => api.setPeriodRoll(Number((e.target as HTMLSelectElement).value))
  $('#sim-apply').onclick = () => { const ms = Date.parse(`${simInput.value}:00+08:00`); if (!Number.isNaN(ms)) void setNow(ms) }
  $('#sim-plus').onclick = () => void setNow(api.now + 24 * 3600_000)
  $('#scan').onclick = () => { panel.hidden = true; void eventDialog() }
  $('#logout').onclick = async () => { await api.logout(); await refresh() }
  $('#reset').onclick = async () => { api.reset(); syncPanel(); await refresh() }
  $('#panel-btn').onclick = () => { syncPanel(); panel.hidden = !panel.hidden }
  $('#panel-close').onclick = () => { panel.hidden = true }

  // ---- 卡背轉盤 ----
  const deck = createDeck({
    rail, counter: $('#deck-counter'), reduced, isBusy: () => busy, onActivate: () => draw.click(),
    onMove: (slot) => sound.tone(430 + (slot % 4) * 36),
  })
  { const c = $('#deck-counter'); c.style.visibility = 'hidden'; c.removeAttribute('aria-live') }
  $('#prev').onclick = () => deck.move(-1)
  $('#next').onclick = () => deck.move(1)
  addEventListener('resize', () => drawSky($('canvas.stars')))

  syncPanel()
  await refresh()
  // 供自動化測試使用
  ;(window as unknown as Record<string, unknown>).__demo = { api, refresh, getArt: (id: CardId) => getCardArt(manifest, id) }
}

void boot()
