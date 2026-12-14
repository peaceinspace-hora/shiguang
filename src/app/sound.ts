/** 簡單的音效（Web Audio 振盪器）。預設開啟，按鈕可靜音；瀏覽器要求使用者操作後才會發聲。 */
export function createSound(button: HTMLButtonElement) {
  let muted = false
  let ctx: AudioContext | undefined
  const draw = () => {
    button.innerHTML = `<svg viewBox="0 0 24 24"><path d="M3 9h4l6-5v16l-6-5H3zM16 9${muted ? 'l6 6m0-6-6 6' : 'q3 3 0 6M19 6q6 6 0 12'}"/></svg>`
    button.title = muted ? '開啟音效' : '關閉音效'
    button.setAttribute('aria-pressed', String(muted))
  }
  function tone(freq = 520, delay = 0) {
    const AC = window.AudioContext
    if (muted || !AC) return
    try {
      ctx ??= new AC()
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + delay
      o.frequency.value = freq
      g.gain.setValueAtTime(0.055, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3)
      o.connect(g).connect(ctx.destination)
      o.start(t); o.stop(t + 1.4)
    } catch { /* 沒有音訊裝置也不影響使用 */ }
  }
  button.onclick = () => { muted = !muted; draw(); tone() }
  draw()
  return { tone, get muted() { return muted } }
}
export type Sound = ReturnType<typeof createSound>
