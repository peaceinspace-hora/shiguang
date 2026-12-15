import type { LayerMotion, Preset } from '../manifest'
import type { MotionContext, MotionController } from './types'

export interface PresetSpec { keyframes: Keyframe[]; easing: string; transformOrigin: string }

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))

/** 把預設動作換成 Web Animations 的 keyframes（純函式，可單元測試）。循環首尾相接，不倒帶。 */
export function presetKeyframes(l: LayerMotion): PresetSpec {
  const amp = clamp(l.amplitude ?? 0.5, 0, 1)
  const [px, py] = l.pivot ?? [0.5, 0.5]
  const transformOrigin = `${px * 100}% ${py * 100}%`
  const preset: Preset = l.preset
  switch (preset) {
    case 'sway': {
      const a = 6 * amp
      return { transformOrigin, easing: 'ease-in-out', keyframes: [{ rotate: `${-a}deg` }, { rotate: `${a}deg` }, { rotate: `${-a}deg` }] }
    }
    case 'bob': {
      const d = 2.5 * amp
      return { transformOrigin, easing: 'ease-in-out', keyframes: [{ translate: `0 ${-d}%` }, { translate: `0 ${d}%` }, { translate: `0 ${-d}%` }] }
    }
    case 'drift': {
      const d = 3 * amp
      return { transformOrigin, easing: 'ease-in-out', keyframes: [{ translate: `${-d}% 0` }, { translate: `${d}% 0` }, { translate: `${-d}% 0` }] }
    }
    case 'pulse': {
      const s = 1 + 0.04 * amp, o = 1 - 0.3 * amp
      return { transformOrigin, easing: 'ease-in-out', keyframes: [{ scale: '1', opacity: o }, { scale: String(s), opacity: 1 }, { scale: '1', opacity: o }] }
    }
    case 'rotate':
      return { transformOrigin, easing: 'linear', keyframes: [{ rotate: '0deg' }, { rotate: '360deg' }] }
    case 'flow':
      // 圖層框為 222%（兩個圖塊並排），位移 -50% 剛好是一個圖塊，首尾無縫
      return { transformOrigin, easing: 'linear', keyframes: [{ translate: '0 0' }, { translate: '-50% 0' }] }
    case 'twinkle': {
      const lo = clamp(1 - amp, 0.15, 1)
      return { transformOrigin, easing: 'ease-in-out', keyframes: [{ opacity: lo }, { opacity: 1 }, { opacity: lo }] }
    }
  }
}

/** `layers` 動畫：用 Web Animations 驅動圖層，可暫停、可完全取消。 */
export function startLayerMotion(ctx: MotionContext): MotionController | null {
  const m = ctx.motion
  if (m.kind !== 'layers' || ctx.reduced || typeof Element.prototype.animate !== 'function') return null
  const anims: Animation[] = []
  const clean: Array<() => void> = []
  for (const l of m.layers) {
    const el = ctx.layers.get(l.target)
    if (!el) continue // 缺圖層：略過該項，不影響其他
    const spec = presetKeyframes(l)
    const duration = clamp(l.periodSec ?? 6, 1, 60) * 1000
    el.style.transformOrigin = spec.transformOrigin
    el.style.willChange = 'transform, opacity'
    const play = (node: HTMLElement, frames: Keyframe[], easing = spec.easing, ms = duration) => {
      anims.push(node.animate(frames, {duration: ms, iterations: Infinity, easing, delay: -clamp(l.phase ?? 0, 0, 1) * ms}))
    }
    if (l.target === 'extra:bolt' && Number(ctx.cardId) === 30) {
      // Two different discharges in 29 seconds. No repeated strobe.
      play(el, [0,.093,.1,.115,.16,.62,.63,.65,.74,1].map((offset,i)=>({offset,opacity:[0,0,.87,.36,0,0,.62,.23,0,0][i] ?? 0})), 'linear', 29000)
    } else if (l.target === 'extra:rain' && Number(ctx.cardId) === 28) {
      const old = el.style.cssText
      Object.assign(el.style,{width:'100%',height:'200%',left:'0',top:'-100%',backgroundRepeat:'repeat-y',backgroundSize:'100% 50%'})
      play(el,[{translate:'0 0'},{translate:'0 50%'}],'linear')
      clean.push(()=>{el.style.cssText=old})
    } else if (l.target.startsWith('extra:wings-') && Number(ctx.cardId) === 32) {
      const split = 100*(l.pivot?.[0] ?? .5)
      const right = el.cloneNode(true) as HTMLElement
      el.after(right)
      el.style.clipPath = 'inset(0 '+(100-split)+'% 0 0)'
      right.style.clipPath = 'inset(0 0 0 '+split+'%)'
      for (const [node,dir] of [[el,-1],[right,1]] as const)
        play(node,[0,1,0].map(t=>({rotate:(dir*(t*8-3))+'deg',scale:(1-.06*t)+' 1'})))
      clean.push(()=>{el.style.clipPath='';right.remove()})
    } else if (['extra:sparks','extra:heat','extra:incense','extra:motes','extra:smoke'].includes(l.target)) {
      play(el,[{translate:'0 3%',opacity:0},{translate:'0 0',opacity:1,offset:.4},{translate:'1% -6%',opacity:0}],'linear')
    } else play(el,spec.keyframes)
  }
  if (!anims.length) return null
  return {
    pause: () => anims.forEach((a) => a.pause()),
    resume: () => anims.forEach((a) => a.play()),
    destroy: () => {
      anims.forEach((a) => a.cancel())
      clean.splice(0).forEach(f=>f())
      anims.length = 0
      for (const l of m.layers) {
        const el = ctx.layers.get(l.target)
        if (el) { el.style.willChange = ''; el.style.transformOrigin = '' }
      }
    },
  }
}
