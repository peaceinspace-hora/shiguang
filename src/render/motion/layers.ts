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
    // 僅啟用於本批素材。所有額外動作一併由場景控制器暫停與清除。
    // v24。動作軸心共用原畫座標。波峰與噴濺分別控制。
    const v = ctx.art.assetVersion
    const heave = (turn: number, rise: number, advance: number) =>
      play(el, Array.from({length:25}, (_,i) => {
        const a = (i%24)*Math.PI/12
        return {rotate:turn*Math.sin(a)+'deg',translate:advance*Math.sin(a)+'% '+(-rise*Math.cos(a))+'%'}
      }), 'linear')
    if (ctx.cardId === '028' && v === 4) {
      if (l.target === 'relief:mid') { heave(1.15,.87,.58); continue }
      if (l.target === 'relief:near') {
        play(el,[-1,1,-.42,.58,-1].map(z=>({scale:'1 '+(1+z*.044), translate:-z*.56+'% 0'})))
        continue
      }
      if (l.target.startsWith('extra:rain-')) {
        play(el,[{translate:'5% -9%',opacity:0},{translate:'3% -5.4%',opacity:.89,offset:.2},
          {translate:'-3% 5.4%',opacity:.89,offset:.8},{translate:'-5% 9%',opacity:0}],'linear')
        continue
      }
    }
    if (ctx.cardId === '029' && v === 4 && l.target === 'extra:fire') {
      play(el,[.2,.8,.5,.96,.6,.75,.34,.9,.2].map(z=>({
        scale:(.94+z*.08)+' '+(.84+z*.21), rotate:(z*3-1.4)+'deg',opacity:.36+z*.59
      })))
      continue
    }
    if (ctx.cardId === '030' && v === 4) {
      if (l.target === 'extra:bolt') {
        play(el,[0,.12,.14,.157,.21,.68,.7,.77,1].map((offset,i)=>({
          offset, opacity:[0,0,.96,.53,0,0,.74,0,0][i] ?? 0
        })),'linear')
        continue
      }
      if (l.target === 'relief:mid') {
        // 兩根旗杆之間的旗面，保留兩側固定點和下方的帳頂。
        const img = el.querySelector('img')
        if (!img?.naturalWidth) continue
        const flag = img.cloneNode(false) as HTMLImageElement
        const prior = img.style.clipPath
        img.style.clipPath='polygon(0 0,2.8% 0,2.8% 60.5%,10% 60.5%,10% 0,100% 0,100% 100%,0 100%)'
        Object.assign(flag.style,{position:'absolute',inset:'0',clipPath:'inset(54% 89.9% 39.4% 2.7%)',transformOrigin:'6.35% 57.6%'})
        el.prepend(flag)
        const film = el.style.getPropertyValue('--sg-alpha')
        el.style.setProperty('--sg-alpha','linear-gradient(transparent,transparent)')
        clean.push(()=>{flag.remove();img.style.clipPath=prior;el.style.setProperty('--sg-alpha',film)})
        play(flag,[-1,.68,-.43,1,-.2,.56,-1].map(z=>({scale:'1 '+(1+z*.12),rotate:(z*1.9)+'deg'})))
        continue
      }
    }
    if (ctx.cardId === '031' && v === 4) {
      if (l.target === 'relief:mid') {
        play(el,[-1,1,-1].map(z=>({translate:z*1.56+'% '+(-z*1.31)+'%',rotate:-z*.74+'deg'})))
        continue
      }
      if (l.target === 'extra:mantle') {
        play(el,[-1,-.38,.75,1,.37,-.61,-1].map((z,i)=>({
          rotate:(z*9.5)+'deg',translate:(([-1,1,.6,-1,.24,.71,-1][i]??0)*1.5)+'% '+(z*3.7)+'%',scale:'1 '+(1-z*.046)
        })))
        continue
      }
      if (l.target === 'extra:trail') {
        play(el,[{translate:'-8% 4%',opacity:0},{translate:'0 0',opacity:1,offset:.42},{translate:'11% -5%',opacity:0}],'linear')
        continue
      }
    }
    if (ctx.cardId === '211' && v === 4) {
      if (l.target === 'relief:near') { heave(1.34,1.06,.48); continue }
      if (l.target === 'extra:wake') {
        play(el,[{scale:'.46 .38',opacity:0},{scale:'.83 .94',opacity:1,offset:.3},{scale:'1.39 1.84',opacity:0}],'linear')
        continue
      }
    }
    if (v === 4 && ((ctx.cardId === '211' && l.target === 'extra:surf') ||
        (ctx.cardId === '028' && l.target === 'extra:spray'))) {
      play(el, [0,.25,.5,.75,1].map(t=>({
        translate:4*t+'% '+(1.7-18*t*(1-t))+'%', opacity:Math.sin(t*Math.PI)**.65*(t===1?0:1)
      })), 'linear')
      continue
    }
    if (ctx.cardId === '212' && v === 3 && l.target === 'extra:cloud') {
      play(el,[0,1,0].map(t=>({translate:'0 '+(t*6-1)+'%',opacity:.44+.49*t,scale:1+t*.06+''})))
      continue
    }
    if (ctx.cardId === '213' && ctx.art.assetVersion === 3) {
      if (l.target === 'relief:mid' || l.target.startsWith('extra:gems-')) {
        // 城與珠光共用同一條垂直軌跡，閃爍只改變透明度。
        const city = m.layers.find(k => k.target === 'relief:mid')
        if (city) {
          const ms = (city.periodSec ?? 12) * 1000
          anims.push(el.animate(presetKeyframes(city).keyframes, {duration:ms, iterations:Infinity, easing:'ease-in-out'}))
        }
        if (l.target === 'relief:mid') continue
      } else if (l.target === 'relief:near') {
        play(el, [0,1,0].map(t => ({scale:(1+t*.047)+' 1',translate:'0 '+(-t*.48)+'%'})))
        continue
      } else if (l.target === 'extra:dust') {
        play(el, [{translate:'-1% 6%',opacity:0},{translate:'0 1%',opacity:.95,offset:.38},
          {translate:'1% -3%',opacity:.7,offset:.7},{translate:'1.6% -7%',opacity:0}],'linear')
        continue
      }
    }
    if (ctx.cardId === '016' && ctx.art.assetVersion === 4 && l.target === 'extra:embers') {
      play(el, [.25,.76,.54,1,.6,.83,.37,.71,.25].map(t =>
        ({opacity:t,scale:(.92+t*.1)+' '+(.90+t*.12),rotate:(t*3-1.8)+'deg'})))
      continue
    }
    if (ctx.cardId === '020' && ctx.art.assetVersion === 5) {
      if (l.target === 'relief:near') {
        const img = el.querySelector('img')
        if (!img?.naturalWidth) continue
        // 白鴿左右翼各有肩關節，投影縮短時與軀幹保留重疊。
        const prior = img.style.clipPath
        const wings = ([-1,1] as const).map(side => {
          const wing = img.cloneNode(false) as HTMLImageElement
          wing.style.position = 'absolute'
          wing.style.inset = '0'
          wing.style.clipPath = side < 0 ? 'polygon(0 0,53% 0,53% 11%,52.4% 13%,51.8% 14.5%,0 14.5%)'
            : 'polygon(56% 0,100% 0,100% 14.5%,56.6% 14.5%,56% 12%)'
          wing.style.transformOrigin = (side < 0 ? 613 : 663)/1176*100+'% 12.2%'
          el.prepend(wing)
          play(wing, [0,1,.35,0].map((v,i)=>({
            rotate:side*(v*8-2)+'deg', scale:(1-.055*v)+' '+(1-.078*v), offset:[0,.36,.66,1][i]!
          })), 'ease-in-out', duration/3)
          return wing
        })
        img.style.clipPath = 'polygon(52.5% 0,56.3% 0,56.3% 12%,57% 14.3%,100% 14.3%,100% 100%,0 100%,0 14.3%,51.4% 14.3%,52.5% 11%)'
        const film = el.style.getPropertyValue('--sg-alpha')
        el.style.setProperty('--sg-alpha','linear-gradient(transparent,transparent)')
        clean.push(()=>{wings.forEach(w=>w.remove());img.style.clipPath=prior;el.style.setProperty('--sg-alpha',film)})
      } else if (l.target === 'extra:water') {
        play(el,[{translate:'0 -1.2%',opacity:0},{translate:'0 0',opacity:.92,offset:.3},
          {translate:'0 3.4%',opacity:.98,offset:.73},{translate:'0 6.5%',opacity:0}],'linear')
        continue
      } else if (l.target === 'extra:ripples') {
        play(el,[{scale:'.91 .85',opacity:0},{scale:'1 1',opacity:1,offset:.38},
          {scale:'1.13 1.22',opacity:0}],'linear')
        continue
      }
    }
    if (ctx.cardId === '027' && ctx.art.assetVersion === 5 &&
        (l.target === 'extra:tongues' || l.target === 'extra:forefire')) {
      // 為每顆亮焰建立小型裁切視窗，避免整幅貼圖在同一個軸心晃動。
      // 依序為原始畫布的左、上、右、下以及發光根部 x、y。
      const boxes: [number, number, number, number, number, number][] = l.target === 'extra:forefire'
        ? [[51,735,179,953,119,939], [1024,763,1155,972,1091,958]]
        : [
          [39,317,126,469,82,458], [223,303,310,439,265,426], [390,290,475,433,435,418],
          [507,346,597,508,554,496], [638,290,731,435,690,422], [821,352,929,497,875,486],
          [983,341,1094,497,1037,485], [1110,374,1176,557,1158,546], [0,511,64,633,18,622],
          [164,461,300,650,225,637], [895,555,1020,717,960,706],
        ]
      const image = el.querySelector('img')
      if (!image || !image.naturalWidth) continue
      const original = image.style.visibility
      const glow = boxes.map(([x,y,x2,y2,px,py], i) => {
        const w = x2-x, h = y2-y
        const piece = document.createElement('span')
        Object.assign(piece.style, {
          position:'absolute', overflow:'hidden',
          left:x/1176*100+'%', top:y/1440*100+'%', width:w/1176*100+'%', height:h/1440*100+'%',
          transformOrigin:(px-x)/w*100+'% '+(py-y)/h*100+'%',
        })
        const crop = image.cloneNode(false) as HTMLImageElement
        Object.assign(crop.style, {
          position:'absolute', maxWidth:'none', maxHeight:'none', width:1176/w*100+'%', height:1440/h*100+'%',
          left:-x/w*100+'%', top:-y/h*100+'%',
        })
        piece.append(crop)
        el.append(piece)
        const ms = duration*(.84+(i%5)*.087)
        const phase = ((l.phase ?? 0)+i*.381966)%1
        const strength = clamp(l.amplitude ?? .7,0,1)
        const frames = [-1,.68,-.24,1,-1].map((v,j) => ({
          rotate:(v*(i%2 ? -1 : 1)*4.5)+'deg',
          scale:'1 '+(1+v*.09), opacity:1-strength*([.88,.19,.5,0,.88][j] ?? 0),
        }))
        anims.push(piece.animate(frames,{duration:ms,iterations:Infinity,easing:'ease-in-out',delay:-ms*phase}))
        return piece
      })
      image.style.visibility = 'hidden'
      clean.push(() => { glow.forEach(node=>node.remove()); image.style.visibility=original })
      continue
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
