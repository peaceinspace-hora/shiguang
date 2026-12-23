/** 和合本（CUV）66 卷書名與章數，用來檢查 reference 欄位。書名為繁體。 */

export const BOOKS: ReadonlyArray<readonly [name: string, chapters: number]> = [
  ['創世記', 50], ['出埃及記', 40], ['利未記', 27], ['民數記', 36], ['申命記', 34],
  ['約書亞記', 24], ['士師記', 21], ['路得記', 4], ['撒母耳記上', 31], ['撒母耳記下', 24],
  ['列王紀上', 22], ['列王紀下', 25], ['歷代志上', 29], ['歷代志下', 36], ['以斯拉記', 10],
  ['尼希米記', 13], ['以斯帖記', 10], ['約伯記', 42], ['詩篇', 150], ['箴言', 31],
  ['傳道書', 12], ['雅歌', 8], ['以賽亞書', 66], ['耶利米書', 52], ['耶利米哀歌', 5],
  ['以西結書', 48], ['但以理書', 12], ['何西阿書', 14], ['約珥書', 3], ['阿摩司書', 9],
  ['俄巴底亞書', 1], ['約拿書', 4], ['彌迦書', 7], ['那鴻書', 3], ['哈巴谷書', 3],
  ['西番雅書', 3], ['哈該書', 2], ['撒迦利亞書', 14], ['瑪拉基書', 4],
  ['馬太福音', 28], ['馬可福音', 16], ['路加福音', 24], ['約翰福音', 21], ['使徒行傳', 28],
  ['羅馬書', 16], ['哥林多前書', 16], ['哥林多後書', 13], ['加拉太書', 6], ['以弗所書', 6],
  ['腓立比書', 4], ['歌羅西書', 4], ['帖撒羅尼迦前書', 5], ['帖撒羅尼迦後書', 3],
  ['提摩太前書', 6], ['提摩太後書', 4], ['提多書', 3], ['腓利門書', 1], ['希伯來書', 13],
  ['雅各書', 5], ['彼得前書', 5], ['彼得後書', 3], ['約翰一書', 5], ['約翰二書', 1],
  ['約翰三書', 1], ['猶大書', 1], ['啟示錄', 22],
]

const CHAPTERS = new Map(BOOKS)

export interface ParsedReference {
  book: string
  chapter: number
  /** 第一個區段的起訖節（含）；半節標記不影響範圍。 */
  verseStart: number
  verseEnd: number
  /** 跨章範圍的結束章；同章為 chapter。 */
  chapterEnd: number
}

export type ReferenceResult = { ok: true; ref: ParsedReference } | { ok: false; reason: string }

const HALF = '[上中下ab]'
// 書名 章:節[半節][-[章:]節[半節]]，後面可接「、節」或「、章:節」
const MAIN = new RegExp(
  `^([^\\d\\s:：]+)\\s*(\\d+):(\\d+)(?:\\s*(${HALF}))?(?:\\s*[-–—~～]\\s*(?:(\\d+):)?(\\d+)(?:\\s*(${HALF}))?)?((?:\\s*[、,，;；]\\s*(?:\\d+:)?\\d+(?:\\s*${HALF})?(?:\\s*[-–—~～]\\s*(?:\\d+:)?\\d+(?:\\s*${HALF})?)?)*)(?:\\s*[（(]節錄[）)])?$`,
)

/**
 * 解析「書卷 章:節」格式，例如：
 *   詩篇 23:1 ／ 以斯帖記 4:14b ／ 以斯帖記 4:14 下 ／ 馬可福音 4:39 下（節錄） ／ 約翰福音 3:16-17 ／ 馬可福音 4:35-41 ／ 詩篇 23:1、4
 * 檢查書名存在、章數不超過該卷。節數上限不檢查（需逐章節數表，交由教會審稿者核對）。
 */
export function parseReference(input: string): ReferenceResult {
  const text = input.trim().replace(/\s+/g, ' ')
  if (!text) return { ok: false, reason: '出處為空' }
  const m = MAIN.exec(text)
  if (!m) return { ok: false, reason: `格式不符，應為「書卷 章:節」，例如「詩篇 23:1」，實際為「${input}」` }
  const [, book = '', c1s = '', v1s = '', , c2s, v2s] = m
  const max = CHAPTERS.get(book)
  if (max === undefined) {
    return { ok: false, reason: `找不到書卷「${book}」，請使用和合本繁體書名（如「撒母耳記上」「約翰一書」）` }
  }
  const chapter = Number(c1s)
  const verseStart = Number(v1s)
  const chapterEnd = c2s ? Number(c2s) : chapter
  const verseEnd = v2s ? Number(v2s) : verseStart
  if (chapter < 1 || chapter > max) return { ok: false, reason: `${book}只有 ${max} 章，不存在第 ${chapter} 章` }
  if (chapterEnd < chapter || chapterEnd > max) return { ok: false, reason: `章範圍不合理：${chapter}–${chapterEnd}（${book}共 ${max} 章）` }
  if (verseStart < 1 || verseEnd < 1) return { ok: false, reason: '節數必須從 1 開始' }
  if (chapterEnd === chapter && verseEnd < verseStart) return { ok: false, reason: `節範圍顛倒：${verseStart}–${verseEnd}` }
  return { ok: true, ref: { book, chapter, verseStart, verseEnd, chapterEnd } }
}

/** 常見簡體專用字（繁體不會出現）。用來抓出誤用簡體的經文或文案。 */
const SIMPLIFIED_ONLY =
  '们这来说经华为无个时从东门问见头长开关国对过还进动会让体点实现发别样应当总边书买卖爱气难听观产业乐汉马鸟鱼车页风飞龙众儿与么乡习层岁师单战灵约亚圣罗该义归给术须声绝惊杀远运连选镇钟铁银锁错闲阳阴阵际陆颜顾题饭饮馆验骄骑鸡鸿麦齐龄样荣尔欢画见觉实宝谁谢讲误调谈请论证识话该语读诸诺负贤贫贵费贺资赏赐赶趋轻载轮转辈边运达迟还这远适选遗邻释'
const SIMPLIFIED = new Set([...SIMPLIFIED_ONLY])

/** 回傳文字中的簡體專用字（去重）。 */
export function findSimplified(text: string): string[] {
  const out = new Set<string>()
  for (const ch of text) if (SIMPLIFIED.has(ch)) out.add(ch)
  return [...out]
}
