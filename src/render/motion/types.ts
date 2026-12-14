import type { CardArt, Motion } from '../manifest'

/** 所有動畫模組統一的控制介面。三個方法都必須可重複呼叫。 */
export interface MotionController {
  pause(): void
  resume(): void
  destroy(): void
}

export interface MotionContext {
  cardId: string
  art: CardArt
  motion: Motion
  reduced: boolean
  /** 圖層名稱 → 畫布框元素：'base'、'relief:mid'、'relief:near'、'extra:{id}' */
  layers: Map<string, HTMLElement>
  windowEl: HTMLElement
  depthEl: HTMLElement
  baseImage: HTMLImageElement | null
  resolve(src: string): string
  onError(role: string, src: string): void
}
