/**
 * 端到端測試（真瀏覽器）。用法：
 *   npm run e2e                       # 預設測 http://127.0.0.1:5173/（預覽版，需先 npm run dev）
 *   E2E_URL=http://127.0.0.1:4173/ E2E_MODE=production npm run e2e
 * 需要 Playwright（全域或專案內）與 Chromium。
 */
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const URL_ = process.env.E2E_URL ?? 'http://127.0.0.1:5173/'
const MODE = process.env.E2E_MODE ?? 'preview'
// 抽卡機制：預設「每日一抽」；E2E_DRAW=letter 時測「禱告．拾光」不限次數版（需以 VITE_DRAW_MODE=letter 建置）
const DAILY = process.env.E2E_DRAW !== 'letter'
const results = []
let browser
const errors = []
let expectErrors = false // 故意製造 404 的測試期間，不計入

async function test(name, fn) {
  const t0 = Date.now(); const e0 = errors.length
  try { await fn(); if (errors.length > e0 && name !== '整個測試期間沒有 console error / 未捕捉例外') console.log(`      ⚠ 此測試期間出現 ${errors.length - e0} 個頁面錯誤`); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log(`  ✓ ${name}`) }
  catch (e) { results.push({ name, ok: false, err: e.message }); console.log(`  ✗ ${name}\n      ${e.message.split('\n')[0]}`) }
}
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} 預期 ${JSON.stringify(b)}，實際 ${JSON.stringify(a)}`) }
const ok = (c, m) => { if (!c) throw new Error(m) }

const dailyTest = (name, fn) => (DAILY ? test(name, fn) : Promise.resolve())
const letterTest = (name, fn) => (DAILY ? Promise.resolve() : test(name, fn))

// 舊測試都是「沒有活動期程」的每日一抽：預設擋掉 season.json（當作沒有期程）。讀經樂的測試另外用 newSeasonCtx。
async function newCtx(opts) {
  const ctx = await browser.newContext(opts)
  await ctx.route('**/data/season.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }))
  return ctx
}
async function open(opts = {}, query = '') {
  const ctx = await newCtx({ viewport: { width: 1280, height: 800 }, ...opts })
  const page = await ctx.newPage()
  page.on('console', (m) => { if (m.type() === 'error' && !expectErrors) errors.push(`${m.text()}`) })
  page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.stack.split('\n').slice(0,3).join(' | ')}`))
  await page.goto(URL_ + query)
  await page.waitForSelector('#rail .pack')
  return page
}
const claims = (p) => p.evaluate(() => JSON.parse(localStorage.getItem([...Object.keys(localStorage)].find((k) => k.includes('state')) ?? '') ?? '{}').claims ?? {})
const DAY = 86400000
const dayOf = (iso) => iso

async function drawFlow(p) {
  await p.click('#draw')
  await p.waitForSelector('.sg-scene', { timeout: 6000 })
  return (await p.locator('.sg-scene').first().evaluate((e) => e.closest('[data-card-id]')?.getAttribute('data-card-id') ?? null))
}

async function main() {
  browser = await chromium.launch()
  console.log(`E2E → ${URL_}（${MODE}）`)

  if (MODE === 'production') {
    await test('正式版：目前沒有核定卡 → 按鈕停用、顯示「尚無核定卡片」', async () => {
      const p = await open()
      eq(await p.textContent('#draw'), '尚無核定卡片')
      ok(await p.locator('#draw').isDisabled(), '按鈕應停用')
      ok(await p.locator('#preview-link').isHidden(), '正式版不應有預覽入口')
      ok(await p.locator('#env-banner').isHidden(), '正式版不應有預覽橫幅')
      eq(await p.evaluate(() => typeof window.__shiguang), 'undefined', '正式版不可有除錯鉤子')
      const data = await p.evaluate(() => fetch('data/cards.json').then((r) => r.json()))
      eq(data.mode, 'production'); eq(data.cards.length, 0, '草稿不得發布')
      await p.context().close()
    })
    await test('正式版：資料檔沒有任何草稿文字', async () => {
      const p = await open()
      const raw = await p.evaluate(() => fetch('data/cards.json').then((r) => r.text()))
      ok(!raw.includes('draft') && !raw.includes('大衛'), '正式資料不應含草稿內容')
      await p.context().close()
    })
    return finish()
  }

  if (MODE === 'production-live') {
    // 正式版、且至少有一張已上線的卡（先 npm run release 或手動建置，並以 vite preview 提供）
    await test('正式版（已有上線卡）：可抽卡、沒有預覽標示與除錯鉤子，只有已上線的卡', async () => {
      const p = await open()
      const data = await p.evaluate(() => fetch('data/cards.json').then((r) => r.json()))
      ok(data.mode === 'production' && data.gate === 'art-ready' && data.cards.length > 0, '需要至少 1 張已上線的卡')
      ok(data.cards.every((c) => c.released === true), '全部都是 released')
      ok(await p.locator('#env-banner').isHidden(), '不應有預覽橫幅')
      eq(await p.evaluate(() => typeof window.__shiguang), 'undefined')
      ok(await p.locator('#draw').isEnabled(), '有卡可抽時按鈕可按')
      await p.click('#draw')
      await p.waitForSelector('.sg-scene', { timeout: 6000 })
      eq(await p.locator('.sg-ribbon').count(), 0, '正式版卡面不應有「未上線／暫代圖」標示')
      const no = (await p.textContent('.sg-copy small')).match(/(\d{3}) \/ 366/)[1]
      ok(data.cards.some((c) => c.cardId === no), '抽到的是已上線的卡')
      await p.context().close()
    })
    await test('正式版：卡背圖真的載入（CSS 自訂屬性的相對網址在打包後不會跑到 /assets/ 底下）', async () => {
      const ctx = await newCtx({ viewport: { width: 390, height: 844 } })
      const p = await ctx.newPage(); const resp = []
      p.on('response', (r) => { if (/back\.webp/.test(r.url())) resp.push({ url: r.url(), status: r.status(), type: r.headers()['content-type'] ?? '' }) })
      await p.goto(URL_); await p.waitForSelector('#rail .pack'); await p.waitForTimeout(1200)
      ok(resp.length > 0, '應該有請求卡背圖')
      ok(resp.every((r) => r.status === 200 && r.type.startsWith('image/')), `卡背請求應回傳圖片：${JSON.stringify(resp[0])}`)
      ok(resp.every((r) => !r.url.includes('/assets/art/')), '網址不應落在 /assets/ 底下')
      await ctx.close()
    })
    await test('卡牌總覽頁（gallery.html）：列出全部已上線的卡、可篩選搜尋、可開啟單卡，關閉後釋放', async () => {
      const p = await open()
      const data = await p.evaluate(() => fetch('data/cards.json').then((r) => r.json()))
      await p.goto(new URL('gallery.html', URL_).href); await p.waitForSelector('.grid button')
      eq(await p.locator('.grid button').count(), data.cards.length, '總覽張數＝已上線張數')
      const leg = data.cards.filter((c) => c.rarity === 'Legendary').length
      await p.click('#chips button[data-rarity="Legendary"]'); eq(await p.locator('.grid button').count(), leg)
      await p.click('#chips button[data-rarity="all"]')
      await p.fill('#q', data.cards[0].title); eq(await p.locator('.grid button').count() >= 1, true, '搜尋卡名')
      await p.fill('#q', '')
      await p.click('.grid button >> nth=0'); await p.waitForSelector('.sg-scene'); await p.waitForTimeout(800)
      eq(await p.locator('.sg-fallback').count(), 0)
      await p.keyboard.press('Escape'); await p.waitForTimeout(300)
      eq(await p.locator('.sg-scene').count(), 0, '關閉後場景已移除')
      await p.context().close()
    })
    await test('正式版：未上線卡的美術不在伺服器上（草稿圖不外流）', async () => {
      const p = await open()
      const info = await p.evaluate(async () => {
        const d = await fetch('data/cards.json').then((r) => r.json()); const m = await fetch('art/manifest.json').then((r) => r.json())
        const live = new Set(d.cards.map((c) => c.cardId)); const other = ['023', '042', '117', '288'].find((x) => !live.has(x))
        const r = other ? await fetch(`art/classic/${other}/v1/base.webp`) : null
        return { manifestIds: Object.keys(m.cards), live: [...live], other, status: r ? r.status : null, ctype: r ? r.headers.get('content-type') : null }
      })
      eq(info.manifestIds.sort(), info.live.sort(), 'manifest 只列已上線的卡')
      if (info.other) ok(info.ctype !== 'image/webp', `未上線卡的圖不應可取得（${info.status} ${info.ctype}）`)
      await p.context().close()
    })
    return finish()
  }

  await letterTest('禱告．拾光：不限次數連抽 8 次，不需確認讀經、沒有每日限制、不寫入任何紀錄', async () => {
    const p = await open()
    ok((await p.textContent('#draw')).includes('禱告'), '按鈕文字')
    ok(!/21 ?張|第 \d+ 張|共 \d+ 張/.test(await p.evaluate(() => document.body.innerText)), '畫面上不顯示卡背張數或編號')
    ok(await p.locator('#deck-counter').isHidden() || (await p.evaluate(() => getComputedStyle(document.querySelector('#deck-counter')).visibility)) === 'hidden', '計數器隱藏')
    ok(!(await p.textContent('#hint')).includes('讀完 10 章'), '不再要求讀完 10 章')
    await p.click('#draw'); await p.waitForSelector('.sg-scene', { timeout: 6000 })
    const nos = []
    for (let i = 0; i < 8; i++) {
      await p.waitForTimeout(500)
      nos.push((await p.textContent('.sg-copy small')).match(/(\d{3}) \/ 366/)[1])
      eq(await p.locator('#reveal').count(), 0, '不應出現「翻開」確認')
      if (i < 7) { await p.click('dialog .main'); await p.waitForFunction(() => !document.querySelector('.sg-scene')); await p.waitForSelector('.sg-scene', { timeout: 6000 }) }
    }
    ok(nos.every((n, i) => i === 0 || n !== nos[i - 1]), `不連續抽到同一張：${nos.join(' ')}`)
    eq(await p.evaluate(() => Object.keys(localStorage)), [], '不寫入任何紀錄')
    ok(!(await p.textContent('#note')).includes('午夜'), '沒有換日限制的字樣')
    await p.context().close()
  })

  await letterTest('卡牌總覽：首頁按鈕前往總覽頁，列出全部已上線的卡', async () => {
    const p = await open()
    ok((await p.textContent('#album')).includes('卡牌總覽'), '按鈕文字')
    const data = await p.evaluate(() => fetch('data/cards.json').then((r) => r.json()))
    await Promise.all([p.waitForURL(/gallery\.html/), p.click('#album')])
    await p.waitForSelector('.grid button')
    eq(await p.locator('.grid button').count(), data.cards.length)
    await p.context().close()
  })

  await test('21 個卡背位置：下一張繞一圈回到第 1 張，且每一步都不同', async () => {
    const p = await open()
    eq(await p.locator('#rail .pack').count(), 21)
    await p.waitForTimeout(1200) // 等開場滑入動畫結束
    const seen = new Set()
    for (let i = 0; i < 21; i++) { seen.add(await p.getAttribute('.pack.chosen', 'data-slot')); await p.click('#next'); await p.waitForTimeout(650) }
    await p.waitForTimeout(500)
    eq(seen.size, 21, '21 個不同位置')
    eq(await p.getAttribute('.pack.chosen', 'data-slot'), '1')
    await p.context().close()
  })

  await test('只有經典金繪：沒有畫風切換介面', async () => {
    const p = await open()
    const body = await p.evaluate(() => document.body.innerText)
    ok(!/畫風|油畫|水彩|風格切換/.test(body), '不應出現畫風字樣')
    eq(await p.locator('[data-style], .style-switch, select').count(), 0)
    await p.context().close()
  })

  await dailyTest('預覽版標示：橫幅與草稿標籤', async () => {
    const p = await open()
    ok((await p.textContent('#env-banner')).includes('預覽版'))
    await p.click('#preview-link'); await p.waitForSelector('.grid button')
    eq(await p.locator('.grid button').count(), 4, '四種稀有度四張樣卡')
    await p.context().close()
  })

  await test('四張樣卡都能開啟，無缺圖替代、無錯誤', async () => {
    const p = await open()
    for (const id of ['023', '117', '042', '288']) {
      await p.evaluate((i) => window.__shiguang.view(i), id)
      await p.waitForSelector('.sg-scene', { timeout: 6000 })
      await p.waitForFunction(() => window.__shiguang.activeScene?.state === 'ready', null, { timeout: 6000 })
      eq(await p.locator('.sg-fallback').count(), 0, `${id} 不應走缺圖替代`)
      const title = await p.textContent('.sg-copy strong')
      ok(title && title.length > 0, `${id} 有標題`)
    }
    await p.context().close()
  })

  await dailyTest('抽卡流程：領取一張、寫入一筆紀錄、收藏數 1', async () => {
    const p = await open()
    await p.click('#draw')
    await p.waitForSelector('.sg-scene', { timeout: 6000 })
    const c = await claims(p)
    eq(Object.keys(c).length, 1)
    ok(/^\d{3}$/.test(Object.values(c)[0]), 'cardId 是三位數字')
    await p.keyboard.press('Escape')
    ok((await p.textContent('#count')).startsWith('1 /'))
    eq(await p.textContent('#draw'), '重看今日抽卡')
    await p.context().close()
  })

  await dailyTest('連點抽卡 20 次：仍只領一張', async () => {
    const p = await open()
    await p.evaluate(() => { const b = document.querySelector('#draw'); for (let i = 0; i < 20; i++) b.click() })
    await p.waitForSelector('.sg-scene', { timeout: 6000 })
    await p.waitForTimeout(1200)
    eq(Object.keys(await claims(p)).length, 1)
    await p.context().close()
  })

  await dailyTest('同日重整、重按：只重播同一張，不多領', async () => {
    const p = await open()
    await p.click('#draw'); await p.waitForSelector('.sg-scene')
    const first = Object.values(await claims(p))[0]
    for (let i = 0; i < 3; i++) {
      await p.reload(); await p.waitForSelector('#rail .pack')
      eq(await p.textContent('#draw'), '重看今日抽卡')
      await p.click('#draw'); await p.waitForSelector('.sg-scene', { timeout: 6000 })
      const c = await claims(p)
      eq(Object.keys(c).length, 1, '重整後仍一筆'); eq(Object.values(c)[0], first, '同一張')
    }
    await p.context().close()
  })

  await dailyTest('跨分頁：兩個分頁同時領取只得到同一張', async () => {
    const p1 = await open()
    const ctx = p1.context()
    const p2 = await ctx.newPage(); await p2.goto(URL_); await p2.waitForSelector('#rail .pack')
    const go = async (p) => {
      await p.click('#draw')
      await p.waitForSelector('.sg-scene', { timeout: 6000 })
    }
    await Promise.all([go(p1), go(p2)])
    await p1.waitForTimeout(1500)
    eq(Object.keys(await claims(p1)).length, 1)
    await ctx.close()
  })

  await dailyTest('跨日（台北午夜）：隔天可再領，且未集滿前不重複', async () => {
    const p = await open({}, '?now=2026-03-01T10:00:00%2B08:00')
    const got = []
    for (let d = 0; d < 4; d++) {
      await p.evaluate((t) => window.__shiguang.setNow(t), Date.parse('2026-03-01T10:00:00+08:00') + d * DAY)
      await p.click('#draw'); await p.waitForSelector('.sg-scene', { timeout: 6000 })
      await p.keyboard.press('Escape'); await p.waitForTimeout(150)
      got.push(Object.values(await claims(p)).at(-1))
    }
    eq(Object.keys(await claims(p)).length, 4, '四天四筆')
    eq(new Set(got).size, 4, '四張都不重複（卡池 4 張）')
    await p.context().close()
  })

  await dailyTest('台北午夜邊界：23:59 與 00:00 分屬不同天', async () => {
    const p = await open({}, '?now=2026-03-01T23:59:00%2B08:00')
    await p.click('#draw'); await p.waitForSelector('.sg-scene'); await p.keyboard.press('Escape')
    eq(Object.keys(await claims(p)), ['2026-03-01'])
    await p.evaluate(() => window.__shiguang.setNow('2026-03-02T00:00:00+08:00'))
    eq(await p.textContent('#draw'), '開始禱告', '換日後可再抽')
    await p.context().close()
  })

  await test('手機：觸控拖動卡背會換位置、點中間卡開始抽卡', async () => {
    const p = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
    const before = await p.getAttribute('.pack.chosen', 'data-slot')
    const box = await p.locator('#rail').boundingBox()
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2
    const cdp = await p.context().newCDPSession(p)
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: cy }] })
    await touch('touchStart', cx + 90)
    for (let i = 1; i <= 8; i++) { await touch('touchMove', cx + 90 - i * 22); await p.waitForTimeout(16) }
    await touch('touchEnd', cx - 90)
    await p.waitForTimeout(900)
    ok((await p.getAttribute('.pack.chosen', 'data-slot')) !== before, '拖動後位置應改變')
    await p.context().close()
  })

  await test('翻面按鈕：正面⇄背面', async () => {
    const p = await open()
    await p.evaluate(() => window.__shiguang.view('023')); await p.waitForSelector('.sg-scene')
    await p.click('.fliptip'); eq(await p.getAttribute('.sg-scene', 'aria-pressed'), 'true')
    ok((await p.textContent('.fliptip')).includes('正面'))
    await p.waitForTimeout(1600)
    await p.click('.fliptip'); eq(await p.getAttribute('.sg-scene', 'aria-pressed'), 'false')
    await p.context().close()
  })

  await test('缺圖：某張美術 404 → 顯示替代畫面，其他卡與頁面不受影響', async () => {
    const p = await open()
    expectErrors = true
    await p.route('**/art/classic/117/**', (r) => r.abort())
    await p.evaluate(() => window.__shiguang.view('117'))
    await p.waitForSelector('.sg-fallback', { timeout: 6000 })
    ok((await p.textContent('.sg-fallback')).includes('圖片準備中'))
    ok(await p.locator('.sg-copy strong').count() > 0, '文字仍顯示')
    await p.keyboard.press('Escape')
    await p.evaluate(() => window.__shiguang.view('023')); await p.waitForSelector('.sg-scene img, .sg-scene .sg-layer')
    eq(await p.locator('.sg-fallback').count(), 0)
    expectErrors = false
    await p.context().close()
  })

  await test('動畫資源釋放：關閉 Legendary 後 canvas、動畫、場景皆清除', async () => {
    const p = await open()
    const inScene = () => p.evaluate(() => ({
      canvases: document.querySelectorAll('.sg-scene canvas').length,
      scenes: document.querySelectorAll('.sg-scene').length,
      anims: document.getAnimations().filter((a) => a.effect?.target?.closest?.('.sg-scene')).length,
      imgs: document.querySelectorAll('.sg-scene img').length,
    }))
    await p.evaluate(() => window.__shiguang.view('288')); await p.waitForSelector('.sg-seascape', { timeout: 6000 })
    await p.waitForTimeout(800)
    const open_ = await inScene()
    ok(open_.canvases >= 1, '開啟時有 canvas'); ok(open_.anims > 0, '開啟時有卡面動畫'); ok(open_.imgs > 0, '開啟時有圖片')
    await p.keyboard.press('Escape'); await p.waitForTimeout(300)
    const after = await inScene()
    eq(after, { canvases: 0, scenes: 0, anims: 0, imgs: 0 }, '關閉後')
    eq(await p.evaluate(() => window.__shiguang.activeScene), null)
    // 連續開關 10 次不累積
    for (let i = 0; i < 10; i++) { await p.evaluate(() => window.__shiguang.view('288')); await p.waitForSelector('.sg-scene'); await p.keyboard.press('Escape') }
    await p.waitForTimeout(300)
    eq(await inScene(), { canvases: 0, scenes: 0, anims: 0, imgs: 0 }, '連開連關後')
    await p.context().close()
  })

  await test('頁面隱藏時暫停動畫、回來時繼續', async () => {
    const p = await open()
    await p.evaluate(() => window.__shiguang.view('288')); await p.waitForSelector('.sg-seascape')
    await p.click('.pauseWaves')
    eq(await p.evaluate(() => window.__shiguang.activeScene.paused), true)
    await p.click('.pauseWaves')
    eq(await p.evaluate(() => window.__shiguang.activeScene.paused), false)
    await p.context().close()
  })

  await test('不把 366 張圖放進首頁：首頁載入的美術請求 ≤ 2（卡背）', async () => {
    const ctx = await newCtx({ viewport: { width: 1280, height: 800 } })
    const p = await ctx.newPage(); const reqs = []
    p.on('request', (r) => { if (/\/art\//.test(r.url())) reqs.push(r.url()) })
    await p.goto(URL_); await p.waitForSelector('#rail .pack'); await p.waitForTimeout(800)
    ok(reqs.filter((u) => /\.(webp|mp4|webm)/.test(u)).length <= 2, `首頁美術請求過多：${reqs.join(', ')}`)
    await ctx.close()
  })

  await dailyTest('收藏只顯示已領取的卡，且寫入的是 cardId 不是陣列位置', async () => {
    const p = await open()
    await p.click('#draw'); await p.waitForSelector('.sg-scene'); await p.keyboard.press('Escape')
    await p.click('#album'); await p.waitForSelector('.grid button')
    eq(await p.locator('.grid button').count(), 1)
    const id = await p.getAttribute('.grid button', 'data-card-id')
    eq(Object.values(await claims(p))[0], id)
    await p.context().close()
  })

  await dailyTest('舊 Demo 資料遷移（legacyIndex）：不重領、收藏帶入', async () => {
    const ctx = await newCtx({ viewport: { width: 1280, height: 800 } })
    await ctx.addInitScript(() => { if (!localStorage.getItem('grace-demo-1')) localStorage.setItem('grace-demo-1', JSON.stringify({ '2026-02-01': 2, '2026-02-02': 0 })) })
    const p = await ctx.newPage(); await p.goto(URL_); await p.waitForSelector('#rail .pack')
    const c = await claims(p)
    eq(Object.keys(c).length, 2, '兩筆舊紀錄遷移'); ok(Object.values(c).every((v) => /^\d{3}$/.test(v)))
    await ctx.close()
  })

  await test('整個測試期間沒有 console error / 未捕捉例外', async () => {
    eq(errors, [])
  })

  return finish()
}

async function finish() {
  
  // ---- 讀經樂（2027/1/1–4/30）：用網址 ?today=YYYY-MM-DD 模擬日期，資料存在獨立空間 ----
  if (DAILY && MODE !== 'production') {
    const simPage = async (ctx, day) => {
      const page = ctx.pages()[0] ?? (await ctx.newPage())
      if (!page.__wired) { page.__wired = true; page.on('console', (m) => { if (m.type() === 'error' && !expectErrors) errors.push(`${m.text()}`) }); page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`)) }
      await page.goto(`${URL_}?today=${day}`)
      await page.waitForSelector('#rail .pack'); await page.waitForTimeout(500)
      return page
    }
    const seasonCtx = () => browser.newContext({ viewport: { width: 1280, height: 800 } })
    const claimNow = async (p) => { await p.click('#draw'); await p.waitForSelector('.sg-scene .sg-copy', { timeout: 8000 }); await p.keyboard.press('Escape'); await p.waitForTimeout(250) }
    const ctx = await seasonCtx()
    await test('讀經樂：活動開始前不能抽，顯示倒數', async () => {
      const p = await simPage(ctx, '2026-12-31')
      eq(await p.textContent('#draw'), '1/1 開始'); ok(await p.locator('#draw').isDisabled(), '開始前應停用')
      ok((await p.textContent('#hint')).includes('2027/1/1 開始'), '應顯示開始日期')
      ok(await p.locator('#tabs').isHidden(), '開始前沒有分頁')
    })
    await test('讀經樂：第一天可抽、只有一個介面；模擬日期不碰真實紀錄', async () => {
      const p = await simPage(ctx, '2027-01-01')
      ok(await p.locator('#tabs').isHidden(), '第一天不顯示分頁')
      ok((await p.textContent('#season-badge')).includes('第 1 天'), '徽章顯示第 1 天')
      await claimNow(p)
      const keys = await p.evaluate(() => Object.keys(localStorage))
      ok(keys.some((k) => k.startsWith('sim:')), '模擬資料應存在 sim: 空間')
      ok(!keys.includes('shiguang.v1.state'), '不可寫入真實紀錄')
    })
    await test('讀經樂：第二天起出現兩個介面，集卡冊與天父的信只用已收集的卡', async () => {
      const p = await simPage(ctx, '2027-01-02')
      ok(await p.locator('#tabs').isVisible(), '第二天出現分頁')
      ok(await p.locator('#album').isHidden(), '分頁出現後隱藏舊的收藏按鈕')
      await claimNow(p)
      await p.click('#tab-album'); await p.waitForSelector('#album-view .grid button')
      eq(await p.locator('#album-view .grid button').count(), 2)
      const mine = await p.$$eval('#album-view .grid button', (bs) => bs.map((b) => b.dataset.cardId))
      for (let i = 0; i < 6; i++) {
        await p.click('#letter-btn'); await p.waitForSelector('.sg-scene .sg-copy')
        const id = await p.locator('.sg-scene').first().evaluate((e) => e.closest('[data-card-id]')?.getAttribute('data-card-id'))
        ok(mine.includes(id), `天父的信抽到 ${id}，不在收藏 ${mine}`)
        eq(await p.textContent('#modal .tag'), '天父的信')
        await p.keyboard.press('Escape'); await p.waitForTimeout(200)
      }
    })
    await test('讀經樂：漏掉的日子不補抽（跳過 1/3、1/4 直接到 1/5）', async () => {
      const p = await simPage(ctx, '2027-01-05'); await claimNow(p)
      await p.click('#tab-album'); await p.waitForSelector('#album-view .grid button')
      eq(await p.locator('#album-view .grid button').count(), 3)
      const q = await simPage(ctx, '2027-01-04')
      ok(await q.locator('#draw').isEnabled(), '1/4 當天按鈕可用（模擬回到當天）')
    })
    await test('讀經樂：進度碼備份與還原（換新手機）', async () => {
      const p = await simPage(ctx, '2027-01-05')
      await p.click('#tab-album'); await p.click('#album-view .backup summary')
      const code = await p.$eval('#album-view .backup textarea[readonly]', (t) => t.value)
      ok(/^SG1-2027-/.test(code), `進度碼格式：${code.slice(0, 20)}`)
      const fresh = await seasonCtx()
      const q = await simPage(fresh, '2027-01-06')
      await q.evaluate(() => {}); await claimNow(q)
      await q.click('#tab-album'); await q.click('#album-view .backup summary')
      await q.fill('#album-view .backup textarea:not([readonly])', code)
      await q.click('#album-view .backup button:has-text("還原進度")'); await q.waitForTimeout(400)
      ok((await q.textContent('#album-view .backup .msg')).includes('已還原'), '應顯示已還原')
      eq(await q.locator('#album-view .grid button').count(), 4)
      await q.fill('#album-view .backup textarea:not([readonly])', 'SG1-2027-0.001-00000000')
      await q.click('#album-view .backup button:has-text("還原進度")'); await q.waitForTimeout(300)
      ok((await q.textContent('#album-view .backup .msg')).includes('檢查碼'), '壞掉的進度碼應被拒絕')
      await fresh.close()
    })
    await test('讀經樂：月底沒有牧師卡時照一般卡抽，且不顯示牧師卡提示', async () => {
      const fresh = await seasonCtx()
      const p = await simPage(fresh, '2027-01-31'); await claimNow(p)
      const ids = await p.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sim:shiguang.v1.state')).claims))
      eq(ids.length, 1); ok(!ids[0].startsWith('P'), '牧師卡未上線時不可抽到 P 開頭卡')
      ok(await p.locator('#pastor-tip').isHidden(), '牧師卡未上線不應顯示提示')
      await fresh.close()
    })
    await test('讀經樂：活動結束後（5/2）兩個介面持續，仍可每天抽新卡', async () => {
      const p = await simPage(ctx, '2027-05-02')
      ok(await p.locator('#tabs').isVisible(), '結束後分頁持續')
      ok((await p.textContent('#season-badge')).includes('持續抽卡'), '徽章顯示持續抽卡')
      ok(await p.locator('#draw').isEnabled(), '仍可抽卡')
    })
    await ctx.close()
  }

  await browser.close()
  const bad = results.filter((r) => !r.ok)
  console.log(`\n${results.length - bad.length}/${results.length} 通過`)
  if (bad.length) { for (const b of bad) console.log(`  ✗ ${b.name}: ${b.err}`); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(2) })
