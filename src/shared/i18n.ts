// 화면의 말. 한국어 원문이 곧 열쇠이고, 다른 언어는 원문을 찾아 바꾼다. 번역이 빠지면 tests/i18n.test.ts가 알려 준다.
import { MESSAGES, UI } from './en.ts'

export type Lang = 'ko' | 'en'
let lang: Lang = 'ko'
export const setLang = (l: Lang): void => void (lang = l)
export const getLang = (): Lang => lang
/** 설정이 자동이면 컴퓨터의 언어를 따른다 */
export const pickLang = (set: 'auto' | Lang, system: string): Lang => (set === 'auto' ? (/^ko\b/i.test(system) ? 'ko' : 'en') : set)

const has = (d: Record<string, string>, k: string) => (Object.hasOwn(d, k) ? d[k] : undefined)
const fill = (s: string, args: unknown[]) => s.replace(/\{(\d)\}/g, (_, n: string) => String(args[Number(n)] ?? ''))
/** t('{0}개 선택', 3). 영어의 'one|many'는 첫 값이 1인지로 고른다 */
export function t(key: string, ...args: unknown[]): string {
  if (lang === 'ko') return fill(key, args)
  const [one, many] = (has(UI, key) ?? has(MESSAGES, key) ?? key).split('|')
  return fill(many === undefined || String(args[0]) === '1' ? one! : many, args)
}

let patterns: [RegExp, string][] | undefined
/** 이미 만들어진 한국어 메시지(오류 등)를 바꾼다. 모르는 말은 그대로 둔다 */
export function tr(text: string): string {
  if (lang === 'ko' || !/[가-힣]/.test(text)) return text
  if (text.includes('\n')) return text.split('\n').map(tr).join('\n')
  const exact = has(MESSAGES, text)
  if (exact !== undefined) return exact
  patterns ??= Object.keys(MESSAGES).filter((k) => k.includes('{0}')).sort((a, b) => b.length - a.length)
    .map((k) => [new RegExp(`^${k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.*)')}$`), k])
  for (const [r, k] of patterns) {
    const m = r.exec(text)
    if (m) return t(k, ...m.slice(1).map(tr))
  }
  // '권한이 없습니다: 읽기 전용입니다 (105)'처럼 이어 붙인 것
  return text.split(/(: | \(|\)|, | (?=없음))/).map((x) => has(MESSAGES, x) ?? x).join('')
}
