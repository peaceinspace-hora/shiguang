/** 讀取 WebP 檔頭：尺寸、是否含透明、是否為動畫。只解析必要欄位，不解碼影像。 */
export interface WebpInfo { width: number; height: number; alpha: boolean; animated: boolean; format: 'lossy' | 'lossless' | 'extended' }

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.slice(o, o + n))
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0
const u24 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16)

export function parseWebp(b: Uint8Array): WebpInfo {
  if (b.length < 20 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') throw new Error('不是 WebP 檔（缺少 RIFF/WEBP 標頭）')
  let off = 12
  let width = 0, height = 0, alpha = false, animated = false
  let format: WebpInfo['format'] = 'lossy'
  let sawImage = false
  while (off + 8 <= b.length) {
    const id = ascii(b, off, 4)
    const size = u32(b, off + 4)
    const d = off + 8
    if (id === 'VP8X') {
      const flags = b[d]!
      alpha ||= (flags & 0x10) !== 0
      animated ||= (flags & 0x02) !== 0
      width = u24(b, d + 4) + 1
      height = u24(b, d + 7) + 1
      format = 'extended'
    } else if (id === 'ALPH') {
      alpha = true
    } else if (id === 'ANIM' || id === 'ANMF') {
      animated = true
    } else if (id === 'VP8 ' && !sawImage) {
      if (b[d + 3] !== 0x9d || b[d + 4] !== 0x01 || b[d + 5] !== 0x2a) throw new Error('VP8 起始碼錯誤')
      if (format !== 'extended') { width = (b[d + 6]! | (b[d + 7]! << 8)) & 0x3fff; height = (b[d + 8]! | (b[d + 9]! << 8)) & 0x3fff }
      sawImage = true
    } else if (id === 'VP8L' && !sawImage) {
      if (b[d] !== 0x2f) throw new Error('VP8L 簽章錯誤')
      const bits = u32(b, d + 1)
      if (format !== 'extended') { width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1; format = 'lossless' }
      alpha ||= ((bits >>> 28) & 1) === 1
      sawImage = true
    }
    off = d + size + (size & 1)
  }
  if (!width || !height) throw new Error('找不到影像尺寸')
  return { width, height, alpha, animated, format }
}
