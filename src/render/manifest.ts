/**
 * 美術 manifest（02_ART/manifest-vNN.json）的型別與查詢。
 * 瀏覽器與 Node 共用，不可引用 DOM 或 node: 模組。規格見 docs/render-contract-v01.md。
 */
import type { CardId, Rarity } from '../core/types'

export const CANVAS = {
  base: [1176, 1440], thumb: [360, 441], back: [1256, 2000], video: [1056, 1296],
} as const

/** 單檔大小上限（KB）。v01.1：依實際紙雕金繪紋理量測後放寬。 */
export const BUDGET_KB = {
  base: 500, thumb: 80, relief: 350, extra: 250, back: 450, poster: 150, mp4: 2000, webm: 1600,
} as const
/** 單卡所有檔案總量上限（KB）。 */
export const CARD_TOTAL_KB = { default: 1200, Legendary: 3000 } as const

export type ArtStatus = 'placeholder' | 'draft' | 'ready'
export type Depth = 'mid' | 'near'
export type Preset = 'sway' | 'bob' | 'drift' | 'pulse' | 'rotate' | 'flow' | 'twinkle'
export const PRESETS: readonly Preset[] = ['sway', 'bob', 'drift', 'pulse', 'rotate', 'flow', 'twinkle']

export interface FileRef { src: string }
export interface ReliefLayer { id: Depth; depth: Depth; src?: string; clip?: Array<[number, number]> }
export interface ExtraLayer { id: string; src: string; blend?: 'normal' | 'screen' | 'add' | 'multiply'; depth?: 'base' | Depth }
export interface LayerMotion {
  target: string; preset: Preset; amplitude?: number; periodSec?: number; phase?: number; pivot?: [number, number]
}
export type Motion =
  | { kind: 'none' }
  | { kind: 'layers'; extras?: ExtraLayer[]; layers: LayerMotion[] }
  | { kind: 'video'; mp4: string; webm?: string; poster: string; durationSec?: number; keepRelief?: boolean }
  | { kind: 'custom'; module: string; brief?: string; extras?: ExtraLayer[] }

export interface CardArt {
  assetVersion: number
  status: ArtStatus
  base: FileRef
  thumb: FileRef
  relief?: ReliefLayer[]
  motion?: Motion
  sceneSnapshot?: { title?: string; scene?: string; motion?: string }
  production?: { attempts?: number; notes?: string }
}

export interface ArtManifest {
  manifestVersion: 1
  style: 'classic'
  generatedAt: string
  contentSource?: string
  canvas: { base: readonly [number, number]; thumb: readonly [number, number]; back: readonly [number, number]; video?: readonly [number, number] }
  shared: { back: FileRef }
  cards: Record<CardId, CardArt>
}

/** 各稀有度「完整」所需圖層（`check:art --strict` 與文件第 3.3 節一致）。 */
export const COMPLETENESS: Record<Rarity, { reliefMid: boolean; reliefNear: boolean; motion: boolean }> = {
  Common: { reliefMid: false, reliefNear: false, motion: false },
  Rare: { reliefMid: true, reliefNear: false, motion: false },
  Epic: { reliefMid: true, reliefNear: true, motion: false },
  Legendary: { reliefMid: true, reliefNear: true, motion: true },
}

/** 已實作的客製動畫模組名稱（純資料，供 check:art 使用）。 */
export const CUSTOM_MOTION_MODULES: readonly string[] = ['storm-288']

/** 以 manifest 所在資料夾為基底解析 src，加上 ?v= 破壞快取。 */
export function artUrl(base: string, src: string, version: number): string {
  const b = base.endsWith('/') ? base : base + '/'
  return `${b}${src}?v=${version}`
}

/** 取得 motion 內所有會用到的 src（含 extras、影片、poster）。 */
export function motionSources(m: Motion | undefined): string[] {
  if (!m || m.kind === 'none') return []
  if (m.kind === 'video') return [m.mp4, ...(m.webm ? [m.webm] : []), m.poster]
  return (m.extras ?? []).map((e) => e.src)
}

/** 該卡的所有檔案（相對 src）。 */
export function allSources(c: CardArt): string[] {
  return [
    c.base.src, c.thumb.src,
    ...(c.relief ?? []).flatMap((r) => (r.src ? [r.src] : [])),
    ...motionSources(c.motion),
  ]
}
