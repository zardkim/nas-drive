import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import { parseAst } from 'rolldown/parseAst'
import { SynologyError } from '../src/nas/synology.ts'
import { MESSAGES, UI } from '../src/shared/en.ts'
import { pickLang, setLang, t, tr } from '../src/shared/i18n.ts'

const KO = /[가-힣]/
const src = join(import.meta.dirname, '..', 'src')
type Node = { type: string; [k: string]: any }
const list = (dir: string) => readdirSync(join(src, dir)).filter((f) => /\.tsx?$/.test(f)).map((f) => join(dir, f))
/** 화면에 나올 수 있는 한글을 모두 모은다. ui는 t()로 감싼 것, raw는 감싸지 않은 것 */
function strings(file: string): { ui: string[]; raw: string[] } {
  const out = { ui: [] as string[], raw: [] as string[] }
  const text = (n: Node): string | undefined => n.type === 'Literal' && typeof n.value === 'string' ? n.value
    : n.type === 'TemplateLiteral' ? n.quasis.map((q: Node, i: number) => q.value.cooked + (i < n.expressions.length ? `{${i}}` : '')).join('') : n.type === 'JSXText' ? n.value.trim() : undefined
  const walk = (n: Node): void => {
    if (n.type.startsWith('TS') && !/TSAs|TSNonNull|TSSatisfies/.test(n.type)) return
    let skip: unknown
    if (n.type === 'CallExpression' && n.callee.name === 't' && n.arguments[0]?.type === 'Literal') {
      skip = n.arguments[0]
      out.ui.push(n.arguments[0].value)
    } else {
      const s = text(n)
      if (s && KO.test(s)) out.raw.push(s)
    }
    for (const v of Object.values(n).flat()) if (v && v !== skip && typeof v === 'object' && typeof (v as Node).type === 'string') walk(v as Node)
  }
  walk(parseAst(readFileSync(join(src, file), 'utf8'), { lang: file.endsWith('x') ? 'tsx' : 'ts' }) as unknown as Node)
  return out
}
afterEach(() => setLang('ko'))

test('화면의 모든 말에 영어가 있고, 남는 번역이 없다', () => {
  const ui = new Set<string>()
  const messages = new Set<string>()
  for (const f of list('renderer')) { const s = strings(f); s.ui.forEach((x) => ui.add(x)); s.raw.forEach((x) => ui.add(x)) }
  for (const f of ['main/main.ts', 'shared/themes.ts']) { const s = strings(f); s.ui.forEach((x) => ui.add(x)); s.raw.forEach((x) => (f.endsWith('themes.ts') ? ui : messages).add(x)) }
  for (const f of [...list('main').filter((x) => !x.endsWith('main.ts')), ...list('nas'), 'shared/address.ts']) for (const x of [...strings(f).raw, ...strings(f).ui]) messages.add(x)
  ui.delete('한국어')
  if (process.env.LIST) console.log(JSON.stringify({ ui: [...ui].filter((x) => !(x in UI)), messages: [...messages].filter((x) => !(x in MESSAGES)) }, null, 1))
  assert.deepEqual([...ui].filter((x) => !(x in UI)), [])
  assert.deepEqual([...messages].filter((x) => !(x in MESSAGES)), [])
  assert.deepEqual([...Object.keys(UI).filter((x) => !ui.has(x)), ...Object.keys(MESSAGES).filter((x) => !messages.has(x))], [])
  for (const [k, v] of Object.entries({ ...UI, ...MESSAGES })) {
    assert.ok(!KO.test(v), v)
    for (const form of v.split('|')) assert.deepEqual([...new Set(form.match(/\{\d\}/g))].sort(), [...new Set(k.match(/\{\d\}/g))].sort(), `${k} → ${v}`)
  }
})

test('말을 고르고 채운다', () => {
  assert.equal(t('{0}개 선택', 3), '3개 선택')
  setLang('en')
  assert.deepEqual([t('{0}개 선택', 1), t('{0}개 선택', 3)], ['1 selected', '3 selected'])
  assert.deepEqual([t('{0}개 항목{1}', '1', ''), t('{0}개 항목{1}', '1,000', '')], ['1 item', '1,000 items'])
  assert.deepEqual([pickLang('auto', 'ko-KR'), pickLang('auto', 'en-US'), pickLang('ko', 'en-US'), pickLang('auto', 'ja')], ['ko', 'en', 'ko', 'en'])
})

test('이미 만들어진 오류 메시지도 영어로 바꾼다', () => {
  const e = new SynologyError('SYNO.FileStation.CopyMove', 1000, [414]).message
  assert.equal(tr(e), e)
  setLang('en')
  for (const m of [e, new SynologyError('SYNO.API.Auth', 400).message, new SynologyError('x', 99999).message, 'DSM이 아닌 곳에서 응답했습니다. 주소와 포트를 확인하세요 (text/html)', '버전: Auth 7, List 없음\n주소로 요청, 일부만: 정상 (HTTP 206, 종류 없음, 크기 3, 첨부 표시 있음)\n본문으로 요청: 실패 (오류 119)']) assert.ok(!KO.test(tr(m)), tr(m))
  assert.equal(tr('사진.jpg'), '사진.jpg')
})
