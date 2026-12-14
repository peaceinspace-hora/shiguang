/** 星空背景（舊 Demo 的 sky()）。 */
export function drawSky(c: HTMLCanvasElement) {
  const g = c.getContext('2d')
  if (!g) return
  const w = innerWidth, h = innerHeight
  c.width = w * 2; c.height = h * 2
  g.scale(2, 2)
  for (let i = 0; i < (w * h) / 1350; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = Math.random()
    g.fillStyle = `rgba(255,225,171,${r * 0.8})`
    g.beginPath(); g.arc(x, y, r * 0.95, 0, 7); g.fill()
    if (r > 0.977) { g.fillRect(x - 4, y, 8, 0.55); g.fillRect(x, y - 6, 0.55, 12) }
  }
}
