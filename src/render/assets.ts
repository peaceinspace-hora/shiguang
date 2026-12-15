import { artUrl, type ArtManifest, type CardArt } from './manifest'

const cache = new Map<string, Promise<ArtManifest | null>>()

/** 載入並快取 manifest；失敗（404、壞 JSON、版本不符）一律回傳 null，網站走缺圖替代。 */
export function loadManifest(assetBase: string, file = 'manifest.json'): Promise<ArtManifest | null> {
  const key = assetBase + file
  let p = cache.get(key)
  if (!p) {
    p = fetch(`${assetBase.endsWith('/') ? assetBase : assetBase + '/'}${file}`, { cache: 'no-cache' })
      .then((r) => (r.ok ? (r.json() as Promise<ArtManifest>) : null))
      .then((m) => (m && m.manifestVersion === 1 && m.style === 'classic' && m.cards ? m : null))
      .catch(() => null)
    cache.set(key, p)
  }
  return p
}
export function clearManifestCache(): void { cache.clear() }

export function getCardArt(m: ArtManifest | null | undefined, cardId: string): CardArt | undefined {
  return m?.cards?.[cardId]
}

export function urlFor(base: string, art: CardArt, src: string): string {
  return artUrl(base, src, art.assetVersion)
}

export function thumbUrl(base: string, m: ArtManifest | null | undefined, cardId: string): string | null {
  const art = getCardArt(m, cardId)
  return art ? urlFor(base, art, art.thumb.src) : null
}

export function backUrl(base: string, m: ArtManifest | null | undefined): string | null {
  const b = m?.shared?.back?.src
  if (!b) return null
  const m1 = /\/v(\d+)\//.exec(b)
  return artUrl(base, b, m1 ? Number(m1[1]) : 1)
}

/** 載入圖片；成功 resolve true，失敗 resolve false（不丟例外）。 */
export function loadImage(img: HTMLImageElement, url: string, onError?: () => void): Promise<boolean> {
  img.decoding = 'async'
  img.alt = ''
  img.draggable = false
  img.src = url
  return (img.decode ? img.decode() : new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('load')) }))
    .then(() => true, () => { onError?.(); return false })
}

/** 釋放圖片：中止載入並解除引用。 */
export function releaseImage(img: HTMLImageElement): void {
  img.removeAttribute('src')
  img.removeAttribute('srcset')
  img.onload = img.onerror = null
}

/**
 * 給 CSS 自訂屬性（--sg-back）用的絕對網址。
 * 自訂屬性裡的相對 url() 會以「使用 var() 的樣式表」為基準解析；正式版樣式表在 /assets/ 底下，
 * 相對路徑 ./art/… 會變成 /assets/art/…（找不到）。轉成絕對網址就不受影響。
 */
export function cssUrl(u: string): string {
  const abs = typeof document !== 'undefined' ? new URL(u, document.baseURI).href : u
  return `url("${abs}")`
}
