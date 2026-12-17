/**
 * 首頁的卡背轉盤（21 個選取位置）。由舊 Demo 的 rail 邏輯移植：拖動、慣性、滾輪、鍵盤、點選。
 * 21 只是「可選位置數」，與卡池大小無關；卡池由資料決定。
 */
export const DECK_SLOTS = 21
/** 扇形參數：step＝相鄰兩張相差幾度；reach＝左右各顯示幾張；d＝圓心在卡片下方幾倍卡高；shift＝整體上移的百分比（讓扇形在畫面中垂直置中）。 */
const fanShift = (step: number, reach: number, d: number) => {
  const th = ((reach - 1) * step * Math.PI) / 180
  const bottom = d * (1 - Math.cos(th)) + 0.5 * Math.cos(th) + 0.314 * Math.sin(th) // 邊緣那張卡的下緣（單位：卡高）
  const top = -0.5 - 0.07 // 正中央那張抬起後的上緣
  return -100 * ((top + bottom) / 2)
}
const FAN_DESKTOP = { step: 8.5, reach: 8.5, d: 1.0, shift: fanShift(8.5, 8.5, 1.0) }
const FAN_MOBILE = { step: 7.5, reach: 7, d: 0.9, shift: fanShift(7.5, 7, 0.9) }
const wrap = (n: number) => ((n % DECK_SLOTS) + DECK_SLOTS) % DECK_SLOTS

export interface DeckOptions {
  rail: HTMLElement
  counter: HTMLElement
  reduced: boolean
  isBusy(): boolean
  /** 點到正中央那張卡背 */
  onActivate(): void
  onMove?(slot: number): void
}
export interface Deck {
  /** 切換版型：false＝首頁的斜排轉盤；true＝半圓弧扇形（天父的信）。 */
  setFan(on: boolean): void
  move(by: number): void
  /** 目前正中央的位置（0–20） */
  selected(): number
  settle(): void
  destroy(): void
}

export function createDeck(o: DeckOptions): Deck {
  const { rail, counter, reduced } = o
  counter.innerHTML = '<b></b> <small>共 21 張</small>'
  const current = counter.firstElementChild as HTMLElement
  let target = 0, scrollPos = 0, raf = 0, shown = -1, wheelEnd = 0
  let fan = false
  let drag: { id: number; x: number; y: number; pos: number; width: number; time: number; v: number } | null = null
  let prevent = false
  const cleanups: Array<() => void> = []

  const packs = Array.from({ length: DECK_SLOTS }, (_, i) => {
    const b = document.createElement('button')
    b.className = 'pack'
    b.setAttribute('aria-label', '卡背')
    b.dataset.slot = String(i + 1) // 內部編號（不顯示給使用者）
    b.innerHTML = '<div class="back"></div>'
    ;(b as HTMLButtonElement & { off?: boolean; deckSlot?: number }).off = false
    b.onclick = (e) => {
      if (o.isBusy() || (prevent && e.detail)) return
      const step = wrap(i - wrap(Math.round(scrollPos)) + 10) - 10
      if (step) go(Math.round(scrollPos) + step)
      else o.onActivate()
    }
    rail.append(b)
    return b as HTMLButtonElement & { off: boolean; deckSlot?: number }
  })

  function render() {
    const mobile = innerWidth < 761
    const center = Math.round(scrollPos), selected = wrap(center)
    const F = mobile ? FAN_MOBILE : FAN_DESKTOP
    const reach = fan ? F.reach : mobile ? 7 : Math.min(10.5, Math.max(9, (innerWidth / innerHeight) * 5.4))
    if (shown !== selected) {
      if (shown >= 0) { packs[shown]!.classList.remove('chosen'); packs[shown]!.removeAttribute('aria-current') }
      current.textContent = `第 ${selected + 1} 張`
      packs[selected]!.classList.add('chosen'); packs[selected]!.setAttribute('aria-current', 'true')
      shown = selected
    }
    for (let i = 0; i < DECK_SLOTS; i++) {
      const b = packs[i]!
      const slot = wrap(i - selected + 10) - 10, n = slot + center - scrollPos, a = Math.abs(n)
      if (a >= reach) { if (!b.off) { b.style.visibility = 'hidden'; b.off = true } continue }
      if (b.off) { b.style.visibility = ''; b.off = false }
      const k = Math.exp(-n * n * 2.2)
      if (fan) {
        // 半圓弧扇形：每張卡繞著卡片下方的圓心旋轉；正中央那張最高、最上層，並略微抬起放大
        b.style.zIndex = String(300 - Math.round(a * 12)); b.deckSlot = undefined
        b.style.transformOrigin = `50% ${(50 + F.d * 100).toFixed(1)}%`
        b.style.transform = `translateY(${(F.shift - 7 * k).toFixed(2)}%) rotate(${(n * F.step).toFixed(2)}deg) scale(${(1 + 0.07 * k).toFixed(4)})`
        if (a > reach - 1) b.style.opacity = (reach - a).toFixed(3)
        else if (b.style.opacity) b.style.opacity = ''
        continue
      }
      if (slot !== b.deckSlot) { b.style.zIndex = String(20 + slot); b.deckSlot = slot }
      const x = n * (mobile ? 22 : 20) + 34 * Math.tanh(n * 1.35)
      const y = n * (mobile ? 3 : 7) + 0.64 * n * n - 6 * k
      const z = n * 4.9 + 13 * k
      const angle = (mobile ? 7 : 15) + n * 7.2 - 7 * k
      const rot = -23 + 14 * k + 2 * n
      b.style.transform = `translate3d(${x.toFixed(3)}%,${y.toFixed(3)}%,${z.toFixed(2)}px) rotateZ(${angle.toFixed(2)}deg) rotateY(${rot.toFixed(2)}deg) rotateX(${(10 - 7 * k + n * 2).toFixed(2)}deg) scale(${(1 + 0.085 * k + n * 0.016).toFixed(4)})`
      if (a > reach - 1) b.style.opacity = (reach - a).toFixed(3)
      else if (b.style.opacity) b.style.opacity = ''
    }
  }
  const stop = () => { cancelAnimationFrame(raf); raf = 0 }
  function go(next: number, ms?: number) {
    stop(); target = next
    const from = scrollPos, distance = next - from
    if (reduced || ms === 0 || Math.abs(distance) < 0.003) { scrollPos = next; render(); return }
    let start: number | undefined
    const duration = ms ?? Math.min(500, 270 + Math.abs(distance) * 55)
    const frame = (now: number) => {
      start ??= now
      const f = Math.min(1, (now - start) / duration)
      scrollPos = from + distance * (1 - (1 - f) ** 3)
      render(); raf = f === 1 ? 0 : requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
  }
  function move(by: number) {
    if (o.isBusy() || drag) return
    clearTimeout(wheelEnd)
    const next = (Math.abs(target - scrollPos) > 2 ? Math.round(scrollPos) : target) + by
    go(next); o.onMove?.(wrap(next))
  }

  const on = (t: EventTarget, type: string, fn: (e: never) => void, opt?: AddEventListenerOptions) => {
    t.addEventListener(type, fn as EventListener, opt); cleanups.push(() => t.removeEventListener(type, fn as EventListener, opt))
  }
  on(rail, 'pointerdown', (e: PointerEvent) => {
    if (o.isBusy() || e.button !== 0 || drag) return
    clearTimeout(wheelEnd); stop(); prevent = false
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, pos: scrollPos, width: Math.max(48, packs[shown < 0 ? 0 : shown]!.offsetWidth * 0.36), time: e.timeStamp, v: 0 }
  })
  on(window, 'pointermove', (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return
    const dx = e.clientX - drag.x + (e.clientY - drag.y) * 0.22
    if (!prevent && Math.abs(dx) < 6) return
    if (!prevent) { prevent = true; rail.setPointerCapture(e.pointerId) }
    const next = drag.pos - dx / drag.width
    const dt = Math.max(4, e.timeStamp - drag.time)
    drag.v = 0.5 * drag.v + (0.5 * (next - scrollPos)) / dt
    drag.time = e.timeStamp; scrollPos = next
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; render() })
  })
  const up = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return
    const carry = prevent && e.type === 'pointerup' && e.timeStamp - drag.time < 70 && !reduced ? Math.max(-1.15, Math.min(1.15, drag.v * 85)) : 0
    drag = null; go(Math.round(scrollPos + carry), 240)
  }
  on(window, 'pointerup', up); on(window, 'pointercancel', up)
  on(rail, 'wheel', (e: WheelEvent) => {
    if (o.isBusy() || drag || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return
    e.preventDefault(); stop(); scrollPos += e.deltaX * 0.009
    raf = requestAnimationFrame(() => { raf = 0; render() })
    clearTimeout(wheelEnd); wheelEnd = window.setTimeout(() => { if (!o.isBusy() && !drag) go(Math.round(scrollPos), 220) }, 110)
  }, { passive: false })
  on(window, 'keydown', (e: KeyboardEvent) => {
    if (document.querySelector('dialog[open]')) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(e.key === 'ArrowLeft' ? -1 : 1) }
  })
  on(window, 'resize', render)

  // 開場：卡背從左側滑入
  if (!reduced) { scrollPos = -3; render(); go(0, 900) } else render()

  function setFan(on: boolean) {
    if (fan === on) return
    fan = on
    if (!on) for (const b of packs) { b.style.transformOrigin = ''; b.style.transform = ''; b.deckSlot = undefined; b.style.opacity = '' }
    render()
  }

  return {
    setFan,
    move,
    selected: () => wrap(Math.round(scrollPos)),
    settle: () => go(Math.round(scrollPos), 0),
    destroy() { stop(); clearTimeout(wheelEnd); cleanups.splice(0).forEach((f) => f()); packs.forEach((p) => p.remove()) },
  }
}
