import fs from 'node:fs'
import path from 'node:path'
export const root = path.resolve(import.meta.dirname, '..')
export function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
export function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
export const hasFlag = (name: string) => process.argv.includes(name)
