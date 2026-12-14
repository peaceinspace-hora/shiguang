import type { MotionContext, MotionController } from './types'

/** `video` 動畫：靜音、循環、行內播放。失敗就保留底下的 base（或 poster）。 */
export function startVideoMotion(ctx: MotionContext): MotionController | null {
  const m = ctx.motion
  if (m.kind !== 'video' || ctx.reduced) return null
  const v = document.createElement('video')
  v.className = 'sg-video'
  v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'
  v.setAttribute('aria-hidden', 'true'); v.setAttribute('muted', ''); v.setAttribute('playsinline', '')
  v.poster = ctx.resolve(m.poster)
  if (m.webm) { const s = document.createElement('source'); s.src = ctx.resolve(m.webm); s.type = 'video/webm; codecs="vp9"'; v.append(s) }
  const mp4 = document.createElement('source'); mp4.src = ctx.resolve(m.mp4); mp4.type = 'video/mp4'; v.append(mp4)
  let dead = false, wantPlay = true
  const fail = () => { if (!dead) { v.classList.remove('is-on'); ctx.onError('motion.video', m.mp4) } }
  v.addEventListener('error', fail, true)
  v.addEventListener('canplay', () => {
    if (dead) return
    v.classList.add('is-on')
    if (wantPlay) void v.play().catch(() => {})
  }, { once: true })
  ctx.windowEl.append(v)
  if (!m.keepRelief) ctx.depthEl.classList.add('sg-hide-relief')
  return {
    pause: () => { wantPlay = false; v.pause() },
    resume: () => { wantPlay = true; if (v.readyState >= 3) void v.play().catch(() => {}) },
    destroy: () => {
      dead = true
      v.pause(); v.removeAttribute('src'); v.querySelectorAll('source').forEach((s) => s.remove()); v.load(); v.remove()
      ctx.depthEl.classList.remove('sg-hide-relief')
    },
  }
}
