/** 金銀箔顆粒遮罩（Epic 用）。由舊 Demo 的 gilding() 移植；第一次需要時才產生，之後重用。 */
let url: string | null = null

export function getGrainUrl(): string | null {
  if (url !== null) return url || null
  try {
    const w = 640
    const map = document.createElement('canvas')
    map.width = map.height = w
    const ctx = map.getContext('2d')
    if (!ctx) { url = ''; return null }
    const v = new Float32Array(w * w + 2)
    for (const size of [64, 27, 14, 8, 4, 2, 1]) {
      const stride = Math.ceil(w / size) + 2
      const grid = Float32Array.from({ length: stride * stride }, () => Math.random() - 0.5)
      for (let y = 0; y < w; y++) {
        for (let x = 0; x < w; x++) {
          const u = (x + y * 0.25) / size, t = y / size
          const k = Math.floor(t) * stride + (Math.floor(u) % (stride - 1)), a = u % 1, b = t % 1
          v[x + w * y]! += ((1 - a) * grid[k]! + a * grid[k + 1]!) * (1 - b) + ((1 - a) * grid[k + stride]! + a * grid[k + stride + 1]!) * b
        }
      }
    }
    const px = ctx.createImageData(w, w)
    for (let i = 0; i < w * w; i++) {
      const f = Math.min(1, Math.abs(v[i]! * 0.47 + (v[i]! - v[i + 1]!) * 0.52)), p = 4 * i
      px.data[p] = 255; px.data[p + 1] = 205 + 50 * f; px.data[p + 2] = 130 + 125 * f; px.data[p + 3] = Math.pow(f, 1.45) * 404
    }
    ctx.putImageData(px, 0, 0)
    url = map.toDataURL()
    map.width = map.height = 0
  } catch { url = '' }
  return url || null
}
