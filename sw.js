/* 拾光聖典 Service Worker：讓網站可安裝成手機 App，並在離線時仍能開啟首頁與看過的卡。
 * VERSION 的值會在建置時（scripts/prune-dist.ts）換成建置時間，讓新版部署後舊快取自動作廢。
 * 策略：
 *  - /assets/（檔名帶雜湊）與 /art/ 內的圖片（網址帶 ?v=版本）→ 快取優先（不會變）
 *  - 其餘（網頁、cards.json、art/manifest.json）→ 網路優先，離線才用快取
 *  - 圖片快取最多保留 600 張，超過就丟掉最舊的
 */
const VERSION = '20261220111233'
const SHELL = `shell-${VERSION}`
const ART = 'art-v1'
const MAX_ART = 600

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['./', './index.html', './gallery.html', './manifest.webmanifest'])).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== ART) await caches.delete(k)
    await self.clients.claim()
  })())
})

async function trim(cache) {
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - MAX_ART; i++) await cache.delete(keys[i])
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return
  const isAsset = /\/assets\//.test(url.pathname)
  const isArtFile = /\/art\/classic\//.test(url.pathname) && /\.(webp|mp4|webm)$/.test(url.pathname)
  if (isAsset || isArtFile) {
    e.respondWith((async () => {
      const cache = await caches.open(isArtFile ? ART : SHELL)
      const hit = await cache.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok && res.status === 200) { cache.put(req, res.clone()); if (isArtFile) trim(cache) }
      return res
    })())
    return
  }
  e.respondWith((async () => {
    try {
      const res = await fetch(req)
      if (res.ok) { const c = await caches.open(SHELL); c.put(req, res.clone()) }
      return res
    } catch (err) {
      const hit = (await caches.match(req)) || (req.mode === 'navigate' ? await caches.match('./index.html') : undefined)
      if (hit) return hit
      throw err
    }
  })())
})
