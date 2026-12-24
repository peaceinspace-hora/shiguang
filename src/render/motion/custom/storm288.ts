/**
 * 客製動畫 storm-288「平靜風浪」。由舊 Demo 的 waterScene()（經典金繪版）移植。
 * 以 canvas 程式繪製夜空、光環、海浪、船身起伏與衣袍飄動；人物、船、桅杆輪廓取自 base 圖。
 *
 * ⚠ 這個模組與【暫代圖】綁定：下面的 SRC 與多邊形座標是舊 Demo 精靈圖（627×627）的座標。
 *   正式美術交付後（分層的 relief / extra），Legendary 建議改用 manifest 的 `layers` 預設動作；
 *   若仍要用 canvas，需依新圖層重寫本模組。
 *
 * 生命週期：pause 停止繪製但保留畫面；resume 繼續；destroy 取消 rAF、移除並清空所有 canvas。
 */
import type { MotionContext, MotionController } from '../types'

/** base 暫代圖是由 627×627 方格「滿版裁切」成 1176×1440：還原成方格的來源矩形。 */
const SRC = { sx: -132, sy: 0, sw: 1440, sh: 1440 }
const W = 810, H = 990
const { sin, cos, PI, pow, abs } = Math
const tau = 2 * PI

type Ctx = CanvasRenderingContext2D
type Pt = [number, number]

export function storm288(ctx: MotionContext): MotionController | null {
  if (ctx.art.assetVersion === 5) return paintedSea(ctx)
  const image = ctx.baseImage
  if (!image || !image.complete || !image.naturalWidth) return null
  const scene = ctx.windowEl.closest('.sg-scene') as HTMLElement | null
  const canvases: HTMLCanvasElement[] = []
  const offscreen: HTMLCanvasElement[] = []

  const layer = (target: HTMLElement, cls: string): Ctx => {
    const c = document.createElement('canvas')
    c.className = `sg-canvas ${cls}`; c.width = W; c.height = H; c.setAttribute('aria-hidden', 'true')
    target.prepend(c); canvases.push(c)
    const p = c.getContext('2d') as Ctx
    p.scale(1.5, 1.5); p.translate(-43, -10)
    return p
  }
  const sky = layer(ctx.windowEl, 'sg-sky')
  const boat = layer(ctx.depthEl, 'sg-vessel')
  const ocean = layer(ctx.depthEl, 'sg-breakers')

  let seed = 888
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  function polygon(p: Ctx, points: Pt[], color: string | CanvasGradient, stroke?: boolean) {
    p.beginPath(); p.moveTo(...points[0]!)
    for (let k = 1; k < points.length; k++) p.lineTo(...points[k]!)
    p.closePath(); p.fillStyle = color; p.fill()
    if (stroke) { p.strokeStyle = color; p.lineWidth = 0.85; p.stroke() }
  }
  function dot(p: Ctx, x: number, y: number, r: number, color: string | CanvasGradient) {
    p.beginPath(); p.arc(x, y, Math.max(0, r), 0, tau); p.fillStyle = color; p.fill()
  }
  const off = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; offscreen.push(c); return c }

  // 夜空與雲
  const heavens = off(W, H)
  const skyPen = heavens.getContext('2d') as Ctx
  skyPen.scale(1.5, 1.5); skyPen.translate(-43, -10)
  const gradient = skyPen.createRadialGradient(307, 130, 35, 307, 155, 390)
  gradient.addColorStop(0, '#edb052'); gradient.addColorStop(0.34, '#243b57'); gradient.addColorStop(0.72, '#071633'); gradient.addColorStop(1, '#031326')
  skyPen.fillStyle = gradient; skyPen.fillRect(43, 10, 540, 660)
  for (let k = 0; k < 700; k++) dot(skyPen, rnd() * 600, rnd() * 480, rnd() * 1.5, `rgba(255,229,168,${rnd()})`)
  for (let k = 0; k < 55; k++) {
    const a = rnd() * tau, d = 175 + rnd() * 165, r = 10 + rnd() * 58, x = 313 + cos(a) * d, y = 205 + sin(a) * d
    if (y < 85 || y > 435) continue
    let last: Pt = [x - r, y]
    for (let j = 1; j <= 7; j++) {
      const next: Pt = [x - r + j * r * 0.33, y - sin(j * 0.53) * r * 0.58 - rnd() * 10]
      polygon(skyPen, [last, next, [x + r * 0.2, y + r * 0.55]], ['#132847', '#203756', '#324a69', '#0c1d3a'][j % 4]!, true)
      last = next
    }
  }
  // 光環
  const halo = off(880, 880)
  const ring = halo.getContext('2d') as Ctx
  ring.translate(440, 440)
  for (let k = 0; k < 104; k++) { ring.rotate(tau / 104); const l = 126 + rnd() * 225; polygon(ring, [[-1.2, 93], [1.3, 94], [0, l]], k % 2 ? '#f7bc54b3' : '#ffdd8bb0') }
  dot(ring, 0, 0, 103, '#fff0af'); dot(ring, 0, 0, 100, '#c47426')
  for (let k = 0; k < 64; k++) { ring.rotate(tau / 64); polygon(ring, [[0, 0], [-5.4, 97], [5.4, 97]], ['#f9cd75', '#f8ad45', '#ffea9c', '#e59329'][Math.floor(rnd() * 4)]!, true) }
  const glow = ring.createRadialGradient(0, 0, 18, 0, 0, 163)
  glow.addColorStop(0, '#fffcdc'); glow.addColorStop(0.5, '#ffec9c77'); glow.addColorStop(1, '#ffb23b00')
  dot(ring, 0, 0, 165, glow)

  const people = new Path2D('M75 486 L109 420 L130 363 L174 304 L205 231 L218 216 L231 212 L216 202 L192 201 L189 190 L212 189 L222 177 L199 181 L178 177 L196 165 L218 163 L245 141 L224 145 L205 152 L182 141 L205 139 L217 127 L240 119 L251 103 L273 95 L291 60 L305 58 L318 67 L329 67 L337 77 L337 87 L349 98 L347 113 L343 118 L351 126 L350 136 L345 146 L353 157 L349 173 L369 164 L384 165 L394 161 L410 165 L429 149 L447 142 L463 128 L482 120 L494 103 L504 99 L500 87 L493 64 L487 58 Q491 50 499 60 L506 71 L515 24 Q516 17 522 20 L522 35 L520 55 L531 18 Q534 12 538 18 L531 56 L541 25 Q545 20 547 26 L540 62 L549 40 Q554 35 555 44 L545 79 L541 96 L536 102 L519 121 L526 156 L531 192 L518 245 L505 248 L494 257 L480 258 L472 282 L438 287 L441 303 L431 318 L446 396 L319 450 L115 506 Z')
  const hull = new Path2D('M-20 511 L74 488 L87 465 L100 460 L110 458 L124 454 L152 462 L234 445 L316 418 L410 396 L505 370 L516 331 L563 311 L571 313 L595 327 L588 366 L599 390 L635 450 L600 550 L545 616 L0 620 Z')
  const mast = new Path2D('M-6 347 L53 2 L79 0 L17 345 Z M45 145 L52 145 L88 287 L79 289 Z')
  function photo(p: Ctx, shape: Path2D) {
    p.save(); p.clip(shape)
    p.drawImage(image as HTMLImageElement, SRC.sx, SRC.sy, SRC.sw, SRC.sh, 0, 0, 627, 627)
    p.restore()
  }

  // 披風：沿衣擺的皺褶以不同速度擺動
  function mantle(p: Ctx, t: number, wind: number) {
    const cols = 16, fold = [0, 0.09, 0.22, 0.33, 0.47, 0.57, 0.73, 0.82, 1]
    const base = ['#fff7dc', '#eab563', '#fff3d1', '#bd7827', '#ffe2a6', '#fff9e7', '#b68754', '#fff3cc']
    let prev: Array<{ p: Pt; z: number }> | undefined
    for (let i = 0; i <= cols; i++) {
      const u = i / cols, phase = t * 4.25 - 7 * u, amp = wind * pow(u, 1.02) * 1.36
      const row: Array<{ p: Pt; z: number }> = []
      for (let j = 0; j < fold.length; j++) {
        const v = fold[j]!, f = phase + 2.6 * v
        const x = 246 - 298 * u - 70 * v * (1 - u) + amp * 10 * sin(f - 1)
        let y = 206 + v * 252 + u * (26 - 33 * v) + amp * (39 * sin(f) + 18 * sin(phase * 0.63 - 1.2 * v) + 8 * cos(2 * f)) + 13 * sin(4 * u + v * 2)
        y += u * 11 * sin(j * 7.1 + u * 6 + t * 0.9) + 14 * cos(j * 3.14) * u
        const z = 18 * cos(j * PI) * (0.6 + u) + amp * 27 * cos(f)
        row.push({ p: [x, y], z })
      }
      if (prev) {
        for (let j = 0; j < 8; j++) {
          const a = prev[j]!, b = prev[j + 1]!, c = row[j]!, d = row[j + 1]!
          polygon(p, [a.p, b.p, d.p, c.p], base[j]!, true)
          const shading = Math.min(0.39, abs(c.z - a.z) * 0.026)
          polygon(p, [a.p, b.p, d.p, c.p], `${a.z < c.z ? 'rgba(118,62,11,' : 'rgba(255,255,231,'}${shading})`)
          polygon(p, [a.p, b.p, d.p], j % 2 ? '#fffbde38' : '#9a570d23')
          if (j === 0 || j === 3 || j === 7) polygon(p, [a.p, c.p, [c.p[0], c.p[1] + 3], [a.p[0], a.p[1] + 3]], '#f6ca62', true)
        }
      }
      prev = row
    }
  }

  // 海浪：每個浪頭各自翻捲
  const palette = [['#102e4b', '#1a446c', '#326487', '#7097b1', '#b2cbd8'], ['#03162f', '#0b335c', '#155581', '#68a2c8', '#c9e1ee'], ['#041426', '#07284b', '#12517c', '#4f8fb5', '#d2e7ef']]
  function swell(p: Ctx, t: number, id: number, level: number, wind: number) {
    const colors = palette[id]!, span = [191, 263, 210][id]!, speed = [41, 66, 89][id]!, dir = id === 0 ? -1 : 1
    const run = (t * speed) % span, ampl = [39, 62, 43][id]! * wind
    p.save()
    if (dir < 0) { p.translate(626, 0); p.scale(-1, 1) }
    p.fillStyle = colors[0]!; p.fillRect(0, level + 40, 650, 320)
    const crests: Array<{ x: number; y: number; h: number; reach: number }> = []
    for (let k = -3; k < 5; k++) {
      const x = span * k + run + 37 * id, y = level + 11 * sin(x * 0.021 + t) - 8 * cos(x * 0.009 - t)
      const h = ampl * (1 + 0.31 * cos(0.018 * x - t * 0.55)), reach = 0.22 * span + sin(t * 2.8 + x * 0.015) * 12
      crests.push({ x, y, h, reach })
    }
    for (let band = 0; band < 5; band++) {
      const offset = [0, -7, -14, -22, -29][band]!, drop = [0, 8, 15, 23, 39][band]!
      p.beginPath()
      for (let k = 0; k < crests.length; k++) {
        const { x, y, h, reach } = crests[k]!, b = x + offset, topy = y - h + drop
        if (!k) p.moveTo(b, topy)
        else p.bezierCurveTo(b - 0.72 * span, y + 31 + drop, b - 0.45 * span, topy, b, topy)
        p.quadraticCurveTo(b + reach, topy - 2, b + reach + 16, topy + h * 0.58)
        p.bezierCurveTo(b + reach - 25, topy + h * 0.22, b + reach - 28, y + drop + 9, b + reach + 13, y + drop + 16)
      }
      p.lineTo(1200, 760); p.lineTo(-900, 760); p.closePath(); p.fillStyle = colors[4 - band]!; p.fill()
    }
    for (const { x, y, h, reach } of crests) {
      for (let j = 0; j < 8; j++) {
        const a = x - 13 - j * 11, b = y - h + 19 + j * j * 0.85
        p.beginPath(); p.moveTo(a, b); p.quadraticCurveTo(a - 52, b + 17, a - 39, b + 106); p.quadraticCurveTo(a - 27, b + 21, a + 9, b + 3)
        p.fillStyle = colors[j % 3]!; p.fill()
      }
      for (let j = 0; j < 23; j++) {
        const f = j / 22, l = x + reach * f * 1.15 - 8, q = y - h + h * 0.48 * f ** 3
        const radius = (5.6 + 3.7 * sin(j * 46.17 + t * 4) + 1.7 * cos(j * 0.7)) * (1 - f * 0.62)
        dot(p, l, q, radius, j % 4 ? '#f5fafb' : colors[4]!)
      }
      for (let j = 1; j < 28; j++) {
        const a = (t * 1.26 + j * 0.3461 + id * 0.4) % 1, v = (0.5 + 0.5 * cos(j * 68)) * wind
        const X = x + reach * (0.4 + 0.7 * sin(j * 84)) + a * 43, Y = y - h - (17 + v * 120) * a + 115 * a * a
        dot(p, X, Y, (1 - a) * (1.6 + 3.2 * v), `rgba(242,251,255,${0.8 - a * 0.55})`)
      }
    }
    p.restore()
  }

  function frame(t: number) {
    sky.drawImage(heavens, 43, 10, 540, 660)
    for (let j = 0; j < 8; j++) {
      const x = [147, 472, 84, 526, 183, 119, 395, 511][j]!, y = [87, 72, 171, 237, 152, 207, 39, 140][j]!, r = 6 + 4 * sin(t * 2 + j * 5)
      polygon(sky, [[x, y - r * 1.6], [x + 1.3, y - 1], [x + r, y], [x + 1.3, y + 1], [x, y + r * 1.6], [x - 1.3, y + 1], [x - r, y], [x - 1.3, y - 1]], '#ffe9af')
    }
    const wind = 0.8 + 0.18 * sin(0.94 * t) + 0.11 * cos(1.65 * t)
    const roll = 0.055 * sin(2.02 * t) + 0.018 * sin(3.15 * t + 0.6), lift = 11 * sin(t * 2.02 - 0.93) + 4 * cos(t * 3.15)
    const place = (p: Ctx) => { p.translate(305 + 5 * sin(1.35 * t), 510 + lift); p.rotate(roll); p.translate(-311, -478) }
    sky.save(); place(sky); sky.drawImage(halo, -139, -329, 880, 880); sky.restore()
    swell(sky, t, 0, 380, wind)
    boat.clearRect(43, 10, 540, 660); boat.save(); place(boat)
    photo(boat, mast); polygon(boat, [[0, 473], [150, 376], [189, 480], [0, 535]], '#b88139'); mantle(boat, t, wind); photo(boat, people); photo(boat, hull)
    boat.restore()
    ocean.clearRect(43, 10, 540, 660); swell(ocean, t, 1, 565, wind); swell(ocean, t, 2, 633, wind)
  }

  scene?.classList.add('sg-seascape')
  frame(0)
  let clock = 0, last = 0, raf = 0, running = false, dead = false
  const loop = (ms: number) => {
    if (dead || !running) return
    if (!document.hidden && ms - last > 24) { clock += Math.min((ms - last) / 1000, 0.11); last = ms; frame(clock) }
    raf = requestAnimationFrame(loop)
  }
  const start = () => { if (dead || running) return; running = true; last = performance.now(); raf = requestAnimationFrame(loop) }
  const stop = () => { running = false; cancelAnimationFrame(raf) }
  start()
  return {
    pause: stop,
    resume: start,
    destroy() {
      dead = true; stop()
      for (const c of [...canvases, ...offscreen]) { c.width = c.height = 0 }
      canvases.splice(0).forEach((c) => c.remove()); offscreen.length = 0
      scene?.classList.remove('sg-seascape')
    },
  }
}

// v5 的人物、手、船舷和纜繩屬同一浮層。光冠和船共用相位。
function paintedSea(ctx: MotionContext): MotionController | null {
  if (ctx.reduced || typeof Element.prototype.animate !== 'function') return null
  const anims: Animation[] = []
  const bind = (key: string, origin: string, fn: (a:number, wind:number, t:number) => Keyframe) => {
    const el = ctx.layers.get(key)
    if (!el) return
    el.style.transformOrigin = origin
    const frames = Array.from({length:97}, (_,i)=>{
      const t = (i%96)/96
      const wind = .5+.5*cos(t*tau)
      return fn(t*tau,wind,t)
    })
    anims.push(el.animate(frames,{duration:12000,iterations:Infinity,easing:'linear'}))
  }
  const hull = (a:number,w:number) => ({
    rotate:sin(a*3)*(.1+.81*w)+'deg', translate:'0 '+cos(3*a)*(.13+.74*w)+'%'
  })
  bind('relief:mid','50% 71%',hull)
  bind('extra:crown','50% 71%',(a,w)=>({...hull(a,w),opacity:.98-.46*w}))
  bind('extra:stars','50% 25%',(a,w)=>({opacity:.95-.78*w,scale:String(1+.067*w)}))
  bind('relief:near','50% 94%',(a,w)=>({
    scale:'1 '+(.27+.79*w+.115*w*sin(4*a)), translate:(.21+1.84*w)*cos(4*a)+'% '+(1-w)*.36+'%'
  }))
  bind('extra:spray','50% 86%',(a,w,t)=>{
    const q = (t*4)%1
    return {translate:4*q+'% '+(2.3-20*q*(1-q))+'%',opacity:w*w*sin(q*PI)}
  })
  bind('extra:water','50% 92%',(a,w)=>({
    opacity:pow(1-w,2)*(.53+.22*sin(a*4)),scale:(1+.12*cos(a*2))+' 1'
  }))
  // 僅髮尾和左側迎風袖緣受風。衣袖往手腕逐漸固定，船舷和手掌留在原圖。
  const body = ctx.layers.get('relief:mid')
  const image = body?.querySelector('img')
  const clear: Array<()=>void> = []
  if (body && image?.naturalWidth) {
    const previous = image.style.clipPath
    const alpha = body.style.getPropertyValue('--sg-alpha')
    body.style.setProperty('--sg-alpha','linear-gradient(transparent,transparent)')
    image.style.clipPath = 'polygon(0 0,100% 0,100% 100%,0 100%,0 62%,24.8% 62%,24.8% 33%,0 33%,0 32.4%,28.6% 32.4%,28.6% 16%,0 16%)'
    clear.push(()=>{image.style.clipPath=previous;body.style.setProperty('--sg-alpha',alpha)})
    for (const lock of [true,false]) {
      const edge = image.cloneNode(false) as HTMLImageElement
      Object.assign(edge.style, {
        position:'absolute',inset:'0',
        clipPath:lock?'inset(16% 71.1% 67.6% 18%)':'inset(33% 74.9% 34% 0)',
        transformOrigin:lock?'28.6% 25%':'24.8% 46%',
      })
      if (!lock) edge.style.maskImage='linear-gradient(black 62.4%,transparent 65.8%)'
      body.prepend(edge)
      clear.push(()=>edge.remove())
      anims.push(edge.animate(Array.from({length:97},(_,i)=>{
        const a=(i%96)*tau/96
        const w=.5+.5*cos(a)
        const d=lock?4.2*sin(6*a)+1.2*sin(11*a):1.35*sin(4*a+.7)+.4*sin(7*a)
        return {transform:'skewY('+(d*(.07+.93*w))+'deg)'}
      }),{duration:12000,iterations:Infinity,easing:'linear'}))
    }
  }
  return {
    pause:()=>anims.forEach(a=>a.pause()),resume:()=>anims.forEach(a=>a.play()),
    destroy:()=>{for(const a of anims)a.cancel();anims.length=0;clear.splice(0).forEach(f=>f())},
  }
}
