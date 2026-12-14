import type { MotionContext, MotionController } from '../types'
import { storm288 } from './storm288'

export type CustomMotionFactory = (ctx: MotionContext) => MotionController | null

/** 客製動畫模組登錄表。名稱需與 src/render/manifest.ts 的 CUSTOM_MOTION_MODULES 一致（有測試把關）。 */
const registry: Record<string, CustomMotionFactory> = {
  'storm-288': storm288,
}

export function customMotion(name: string): CustomMotionFactory | undefined { return registry[name] }
export const customMotionNames = (): string[] => Object.keys(registry)
