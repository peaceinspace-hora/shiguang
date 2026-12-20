import { dayFromOffset, dayOffset, isPastorId, type SeasonConfig } from './season'
import { hashSeed } from './rng'
import { isValidCardId } from './validate'

/**
 * 進度碼（備份／還原）。內容只有「第幾天領到哪一張」，不含任何個資。
 * 格式：SG1-<活動代號>-<位移36進位>.<卡號>~…-<檢查碼>
 * 例：SG1-2027-0.123~1.045~2.P03-3f9a1c2b
 */
const CHECK = (body: string): string => hashSeed(`sg1|${body}`).toString(16).padStart(8, '0')

export function encodeProgress(claims: Record<string, string>, s: SeasonConfig): string {
  const parts: string[] = []
  for (const d of Object.keys(claims).sort()) {
    const off = dayOffset(s, d)
    if (off < 0) continue
    parts.push(`${off.toString(36)}.${claims[d]}`)
  }
  const body = `${s.id}-${parts.join('~')}`
  return `SG1-${body}-${CHECK(body)}`
}

export type DecodeResult = { ok: true; claims: Record<string, string> } | { ok: false; error: string }

export function decodeProgress(code: string, s: SeasonConfig): DecodeResult {
  const t = code.replace(/\s+/g, '')
  const m = /^SG1-(.+)-([0-9a-f]{8})$/.exec(t)
  if (!m) return { ok: false, error: '進度碼格式不對，請確認有完整複製。' }
  const body = m[1]!
  if (CHECK(body) !== m[2]) return { ok: false, error: '進度碼不完整或被改過（檢查碼不符），請重新複製。' }
  const i = body.indexOf('-')
  const season = body.slice(0, i), data = body.slice(i + 1)
  if (season !== s.id) return { ok: false, error: `這個進度碼屬於「${season}」活動，與目前的活動不同。` }
  const claims: Record<string, string> = {}
  if (data) {
    for (const part of data.split('~')) {
      const [o, id] = part.split('.')
      const off = parseInt(o ?? '', 36)
      if (!Number.isInteger(off) || off < 0 || off > 3650 || !id || !(isValidCardId(id) || isPastorId(id))) return { ok: false, error: '進度碼內容有誤，無法還原。' }
      claims[dayFromOffset(s, off)] = id
    }
  }
  return { ok: true, claims }
}
