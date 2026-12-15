import { findSimplified, parseReference } from './bible'
import {
  BIBLE_VERSION, CARD_FIELDS, RARITIES, STATUSES, TOTAL_CARDS,
  type Card, type Issue, type Severity,
} from './types'

export interface ValidateOptions {
  /** true：必須剛好 366 張、001–366 全到齊（定稿檢查）。預設 false，可只含部分卡。 */
  complete?: boolean
}

export interface ValidationResult {
  ok: boolean
  errors: Issue[]
  warnings: Issue[]
  issues: Issue[]
  stats: { total: number; byRarity: Record<string, number>; byStatus: Record<string, number> }
}

const ID_RE = /^\d{3}$/
const isStr = (v: unknown): v is string => typeof v === 'string'
const blank = (v: unknown) => !isStr(v) || v.trim() === ''

/** 卡號是否為合法的 "001"–"366" 三位數字串。 */
export function isValidCardId(id: unknown): id is string {
  if (!isStr(id) || !ID_RE.test(id)) return false
  const n = Number(id)
  return n >= 1 && n <= TOTAL_CARDS
}

export function allCardIds(): string[] {
  return Array.from({ length: TOTAL_CARDS }, (_, i) => String(i + 1).padStart(3, '0'))
}

/**
 * 驗證 cards 內容檔（schemaVersion 1）。
 * 規則：卡號範圍與唯一、稀有度、狀態、必填文字、出處格式與書卷章數、版本固定 CUV、
 * 不得混入簡體字、approved 需有來源網址、Legendary 需有場景動作說明。
 * 本函式不修改輸入、不改審稿狀態。
 */
export function validateCardsFile(data: unknown, options: ValidateOptions = {}): ValidationResult {
  const issues: Issue[] = []
  const add = (severity: Severity, code: string, message: string, cardId?: string, field?: string) =>
    issues.push({ severity, code, message, ...(cardId !== undefined ? { cardId } : {}), ...(field ? { field } : {}) })
  const err = (code: string, message: string, cardId?: string, field?: string) => add('error', code, message, cardId, field)
  const warn = (code: string, message: string, cardId?: string, field?: string) => add('warning', code, message, cardId, field)

  const byRarity: Record<string, number> = {}
  const byStatus: Record<string, number> = {}
  let cards: unknown[] = []

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    err('FILE_SHAPE', '根層必須是物件 { schemaVersion, cards }')
  } else {
    const root = data as Record<string, unknown>
    if (root.schemaVersion !== 1) err('SCHEMA_VERSION', `schemaVersion 必須是 1，實際為 ${JSON.stringify(root.schemaVersion)}`)
    if (!Array.isArray(root.cards)) err('CARDS_ARRAY', 'cards 必須是陣列')
    else cards = root.cards
  }

  const seenId = new Map<string, number>()
  const seenLegacy = new Map<number, string>()
  const seenRef = new Map<string, string>()

  cards.forEach((raw, index) => {
    const where = `cards[${index}]`
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      err('CARD_SHAPE', `${where} 必須是物件`)
      return
    }
    const c = raw as Record<string, unknown>
    const id = isStr(c.cardId) ? c.cardId : undefined
    const label = id ?? where

    // --- cardId ---
    if (!isStr(c.cardId)) err('ID_TYPE', `${where}.cardId 必須是三位數字字串（如 "023"），不可是數字`, undefined, 'cardId')
    else if (!ID_RE.test(c.cardId)) err('ID_FORMAT', `卡號「${c.cardId}」必須是三位數字字串（001–366）`, label, 'cardId')
    else if (!isValidCardId(c.cardId)) err('ID_RANGE', `卡號「${c.cardId}」超出 001–${TOTAL_CARDS}`, label, 'cardId')
    if (id && ID_RE.test(id)) {
      if (seenId.has(id)) err('ID_DUP', `卡號 ${id} 重複（cards[${seenId.get(id)}] 與 cards[${index}]）`, label, 'cardId')
      else seenId.set(id, index)
    }

    // --- 欄位集合 ---
    for (const key of Object.keys(c)) {
      if (!(CARD_FIELDS as readonly string[]).includes(key)) warn('UNKNOWN_FIELD', `未知欄位「${key}」`, label, key)
    }
    for (const key of ['title', 'rarity', 'reference', 'version', 'verse', 'sourceUrl', 'line', 'scene', 'motion', 'status', 'reviewNotes'] as const) {
      if (!(key in c)) err('FIELD_MISSING', `缺少欄位「${key}」`, label, key)
      else if (!isStr(c[key])) err('FIELD_TYPE', `欄位「${key}」必須是字串`, label, key)
    }

    // --- 稀有度 / 狀態 / 版本 ---
    const rarity = isStr(c.rarity) ? c.rarity : ''
    const status = isStr(c.status) ? c.status : ''
    if (isStr(c.rarity)) {
      if (!(RARITIES as readonly string[]).includes(rarity)) err('RARITY', `稀有度「${rarity}」必須是 ${RARITIES.join('、')} 之一（區分大小寫）`, label, 'rarity')
      else byRarity[rarity] = (byRarity[rarity] ?? 0) + 1
    }
    if (isStr(c.status)) {
      if (!(STATUSES as readonly string[]).includes(status)) err('STATUS', `狀態「${status}」必須是 ${STATUSES.join('、')} 之一`, label, 'status')
      else byStatus[status] = (byStatus[status] ?? 0) + 1
    }
    if (isStr(c.version) && c.version !== BIBLE_VERSION) err('VERSION', `第一期譯本固定為 ${BIBLE_VERSION}，實際為「${c.version}」`, label, 'version')

    // --- 必填文字 ---
    for (const key of ['title', 'reference', 'verse', 'line', 'scene'] as const) {
      if (isStr(c[key]) && blank(c[key])) err('TEXT_EMPTY', `「${key}」不可為空`, label, key)
    }

    // --- legacyIndex ---
    if ('legacyIndex' in c && c.legacyIndex !== undefined) {
      const li = c.legacyIndex
      if (typeof li !== 'number' || !Number.isInteger(li) || li < 0) err('LEGACY_INDEX', 'legacyIndex 必須是 0 以上的整數', label, 'legacyIndex')
      else if (seenLegacy.has(li)) err('LEGACY_DUP', `legacyIndex ${li} 與卡 ${seenLegacy.get(li)} 重複`, label, 'legacyIndex')
      else seenLegacy.set(li, label)
    }

    // --- 出處 ---
    if (isStr(c.reference) && !blank(c.reference)) {
      const r = parseReference(c.reference)
      if (!r.ok) err('REFERENCE', r.reason, label, 'reference')
      if (isStr(c.verse)) {
        const key = c.reference.trim()
        const prev = seenRef.get(key)
        if (prev && prev !== label) warn('REFERENCE_DUP', `出處「${key}」與卡 ${prev} 相同（每個卡號只收錄一張，請確認不是重複題材）`, label, 'reference')
        else seenRef.set(key, label)
      }
    }

    // --- 簡體字 ---
    for (const key of ['title', 'verse', 'line', 'scene', 'reference'] as const) {
      const v = c[key]
      if (isStr(v)) {
        const s = findSimplified(v)
        if (s.length) err('SIMPLIFIED', `「${key}」含簡體字「${s.join('')}」，本期固定繁體和合本`, label, key)
      }
    }

    // --- 長度（版面提醒）---
    if (isStr(c.title) && [...c.title].length > 12) warn('TITLE_LONG', `卡名超過 12 字（${[...c.title].length}），卡面可能折行`, label, 'title')
    if (isStr(c.line) && [...c.line].length > 40) warn('LINE_LONG', `白話句超過 40 字（${[...c.line].length}），卡面可能放不下`, label, 'line')
    if (isStr(c.verse) && [...c.verse].length > 120) warn('VERSE_LONG', `經文超過 120 字（${[...c.verse].length}），請確認是否需節錄`, label, 'verse')
    if (isStr(c.verse) && /\.{3}|…/.test(c.verse)) warn('VERSE_ELLIPSIS', '經文含省略號，CUV 引文應逐字', label, 'verse')

    // --- 來源網址 ---
    if (isStr(c.sourceUrl) && c.sourceUrl.trim() !== '') {
      let proto = ''
      try { proto = new URL(c.sourceUrl).protocol } catch { /* invalid */ }
      if (proto !== 'https:' && proto !== 'http:') err('SOURCE_URL', 'sourceUrl 必須是網址（https:// 或 http://）', label, 'sourceUrl')
      else if (proto === 'http:') warn('SOURCE_HTTP', 'sourceUrl 是 http，建議改用 https', label, 'sourceUrl')
    } else if (isStr(c.sourceUrl)) {
      if (status === 'approved') err('SOURCE_MISSING', '已核定（approved）的卡必須有 sourceUrl 來源網址', label, 'sourceUrl')
      else warn('SOURCE_EMPTY', 'sourceUrl 尚未填寫（核定前必須補上）', label, 'sourceUrl')
    }

    // --- Legendary 需有場景動作 ---
    if (rarity === 'Legendary' && isStr(c.motion) && blank(c.motion)) {
      if (status === 'approved') err('MOTION_REQUIRED', 'Legendary 必須說明場景本身的動作（motion）', label, 'motion')
      else warn('MOTION_EMPTY', 'Legendary 應有場景本身的動作說明（motion），核定前必須補上', label, 'motion')
    }

    // --- 核定狀態的額外要求 ---
    if (status === 'approved') {
      if (isStr(c.reviewNotes) && /暫稿|未核|待核|須核對/.test(c.reviewNotes)) {
        warn('APPROVED_NOTES', '已核定卻仍有「暫稿／須核對」備註，請審稿者確認', label, 'reviewNotes')
      }
    }
  })

  // --- 全套檢查 ---
  if (options.complete) {
    if (cards.length !== TOTAL_CARDS) err('TOTAL', `全套必須剛好 ${TOTAL_CARDS} 張，目前 ${cards.length} 張`)
    const missing = allCardIds().filter((id) => !seenId.has(id))
    if (missing.length) {
      err('MISSING_IDS', `缺少 ${missing.length} 個卡號：${missing.slice(0, 12).join('、')}${missing.length > 12 ? '…' : ''}`)
    }
  }

  const errors = issues.filter((i) => i.severity === 'error')
  const warnings = issues.filter((i) => i.severity === 'warning')
  return { ok: errors.length === 0, errors, warnings, issues, stats: { total: cards.length, byRarity, byStatus } }
}

/** 方便腳本與測試：把 Issue 排成一行文字。 */
export function formatIssue(i: Issue): string {
  const tag = i.severity === 'error' ? '✗' : '!'
  return `${tag} [${i.code}]${i.cardId ? ` ${i.cardId}` : ''}${i.field ? `.${i.field}` : ''} ${i.message}`
}

export type { Card }
