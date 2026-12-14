import fs from 'node:fs'
import path from 'node:path'
import type { Card, CardsFile } from '../src/core/types'

export const ROOT = path.resolve(import.meta.dirname, '..')
export function sampleFile(): CardsFile {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'content/cards-v01.json'), 'utf8')) as CardsFile
}
export function makeCard(over: Partial<Card> = {}): Card {
  return {
    cardId: '001', title: '測試卡', rarity: 'Common', reference: '創世記 1:1', version: 'CUV',
    verse: '起初，神創造天地。', sourceUrl: '', line: '一切從這裡開始。', scene: '天地被創造',
    motion: '', status: 'draft', reviewNotes: '', ...over,
  }
}
export const file = (...cards: Card[]): CardsFile => ({ schemaVersion: 1, cards })
export const T = (iso: string) => Date.parse(iso)
