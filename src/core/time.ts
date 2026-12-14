/** 每日以 Asia/Taipei 午夜換日。台灣無日光節約，固定 UTC+8，用算術即可（可測、不依賴瀏覽器時區資料）。 */

const OFFSET_MS = 8 * 3600_000
const DAY_MS = 24 * 3600_000

/** 毫秒時間戳 → 台北日期 "YYYY-MM-DD"。 */
export function taipeiDay(ms: number): string {
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 10)
}

/** 下一個台北午夜（00:00）的毫秒時間戳。 */
export function nextTaipeiMidnight(ms: number): number {
  return Math.floor((ms + OFFSET_MS) / DAY_MS) * DAY_MS + DAY_MS - OFFSET_MS
}

export type Clock = () => number
export const systemClock: Clock = () => Date.now()
