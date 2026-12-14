import { startLayerMotion } from './layers'
import { startVideoMotion } from './video'
import { customMotion } from './custom'
import type { MotionContext, MotionController } from './types'

export type { MotionContext, MotionController } from './types'

/** 依 manifest 的 motion.kind 啟動動畫；沒有可用的動畫時回傳 null（卡片維持靜態）。 */
export function startMotion(ctx: MotionContext): MotionController | null {
  const m = ctx.motion
  try {
    switch (m.kind) {
      case 'layers': return startLayerMotion(ctx)
      case 'video': return startVideoMotion(ctx)
      case 'custom': return customMotion(m.module)?.(ctx) ?? null
      default: return null
    }
  } catch (e) {
    ctx.onError('motion', String((e as Error).message))
    return null
  }
}
