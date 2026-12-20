// 문서에서 정보 창에 보여 줄 앞부분만 꺼낸다. 화면 모양은 그리지 않고 글자와 표, 파일에 든 작은 그림만 쓴다.
import { inflateRaw } from 'node:zlib'
import { promisify } from 'node:util'
import type { DocPreview } from '../shared/api.ts'

/** 파일의 start부터 length만큼 읽는다 */
export type ReadPart = (start: number, length: number) => Promise<Buffer>
const inflate = promisify(inflateRaw)
const MAX = 24 << 20
const TEXT = 4000
const [ROWS, COLS] = [40, 12]
const BAD = '문서를 읽지 못했습니다'

export async function docPreview(name: string, size: number, read: ReadPart): Promise<DocPreview> {
  try {
    return await open(name, size, read)
  } catch (e) {
    // 손상된 파일은 파일 밖을 읽으려다 실패한다. 네트워크 오류는 그대로 알린다
    throw e instanceof RangeError ? new Error(BAD) : e
  }
}
async function open(name: string, size: number, read: ReadPart): Promise<DocPreview> {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (!size) return { note: '빈 파일입니다' }
  const head = await read(0, Math.min(size, 8))
  if (head.readUInt32BE(0) === 0xd0cf11e0) {
    if (size > MAX) return { note: '파일이 커서 미리보기를 만들지 않습니다' }
    const ole = new Ole(await read(0, size))
    if (ext === 'hwp') {
      const text = ole.stream('PrvText')?.toString('utf16le')
      return result({ text, image: picture(ole.stream('PrvImage')) })
    }
    return { note: ole.stream('EncryptedPackage') ? '암호로 잠긴 문서입니다' : '이 형식은 미리보기가 없습니다' }
  }
  if (head.toString('latin1', 0, 4) !== 'PK\x03\x04') return { note: '이 형식은 미리보기가 없습니다' }
  const zip = await Zip.open(size, read)
  if (ext === 'docx') return result({ text: paragraphs(await zip.text('word/document.xml'), 'w') })
  if (ext === 'xlsx') return sheet(zip)
  if (ext === 'pptx') {
    const slides = zip.names(/^ppt\/slides\/slide\d+\.xml$/).slice(0, 5)
    const texts = await Promise.all(slides.map((n) => zip.text(n)))
    return result({ text: texts.map((x) => paragraphs(x, 'a').trim()).filter(Boolean).join('\n\n'), image: picture(await zip.get('docProps/thumbnail.jpeg')) })
  }
  if (ext === 'hwpx') {
    let text = (await zip.get('Preview/PrvText.txt'))?.toString('utf8')
    if (!text?.trim()) text = paragraphs(await zip.text('Contents/section0.xml'), 'hp')
    return result({ text, image: picture(await zip.get('Preview/PrvImage.png')) })
  }
  if (/^od[tsp]$/.test(ext)) {
    const image = picture(await zip.get('Thumbnails/thumbnail.png'))
    const xml = await zip.text('content.xml')
    if (ext === 'ods') {
      const table = /<table:table [\s\S]*?<\/table:table>/.exec(xml)?.[0] ?? ''
      const rows = all(table, /<table:table-row\b[^>]*?(?<!\/)>([\s\S]*?)<\/table:table-row>/g).slice(0, ROWS).map((r) => {
        const cells: string[] = []
        for (const m of r.matchAll(/<table:(?:covered-)?table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:covered-)?table-cell>)/g)) {
          const n = Math.min(COLS, Number(/number-columns-repeated="(\d+)"/.exec(m[1]!)?.[1] ?? 1))
          cells.push(...Array<string>(n).fill(plain(m[2] ?? '')))
        }
        return cells
      })
      return result({ rows: trim(rows), image })
    }
    return result({ text: all(xml, /<text:(?:p|h)\b[^>]*?(?<!\/)>([\s\S]*?)<\/text:(?:p|h)>/g).map(plain).join('\n'), image })
  }
  return { note: '이 형식은 미리보기가 없습니다' }
}

function result(p: { text?: string | undefined; rows?: string[][]; image?: string | undefined }): DocPreview {
  const text = p.text?.replace(/\r\n?/g, '\n').replace(/\0/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, TEXT)
  if (!text && !p.rows?.length && !p.image) return { note: '보여 줄 내용이 없는 문서입니다' }
  return { ...(text ? { text } : {}), ...(p.rows?.length ? { rows: p.rows } : {}), ...(p.image ? { image: p.image } : {}) }
}

// ---- XML ----

const all = (s: string, r: RegExp) => [...s.matchAll(r)].map((m) => m[1]!)
const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const decode = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => {
  const c = h ? parseInt(h, 16) : d ? Number(d) : -1
  return c < 0 ? (NAMED[n] ?? m) : c <= 0x10ffff ? String.fromCodePoint(c) : ''
})
const plain = (xml: string) => decode(xml.replace(/<text:(?:tab|s)\b[^>]*\/>/g, ' ').replace(/<text:line-break\/>/g, '\n').replace(/<[^>]*>/g, ''))
/** docx(w), pptx(a), hwpx(hp)의 문단 */
function paragraphs(xml: string, ns: string): string {
  const piece = new RegExp(`<${ns}:t(?:\\s[^>]*)?>([^<]*)</${ns}:t>|<${ns}:(tab|br|cr)\\b[^>]*/>`, 'g')
  let out = ''
  // <w:tabs>는 글자가 아니라 탭의 위치 설정이다
  for (const p of xml.replace(/<w:tabs>[\s\S]*?<\/w:tabs>/g, '').split(`</${ns}:p>`)) {
    for (const m of p.matchAll(piece)) out += m[2] ? (m[2] === 'tab' ? '\t' : '\n') : decode(m[1]!)
    out += '\n'
    if (out.length > TEXT * 2) break
  }
  return out
}

// ---- Excel ----

const column = (ref: string) => [...(/^[A-Z]+/.exec(ref)?.[0] ?? 'A')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
function trim(rows: string[][]): string[][] {
  const width = Math.min(COLS, Math.max(0, ...rows.map((r) => r.findLastIndex((c) => c?.trim()) + 1)))
  const out = rows.map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').slice(0, 200)))
  while (out.length && out.at(-1)!.every((c) => !c.trim())) out.pop()
  return out
}
async function sheet(zip: Zip): Promise<DocPreview> {
  // 첫 시트의 파일 이름이 sheet1이 아닐 수 있어 목록에서 찾는다
  const id = /<sheet\b[^>]*?\br:id="([^"]+)"/.exec(await zip.text('xl/workbook.xml'))?.[1]
  const link = (await zip.text('xl/_rels/workbook.xml.rels')).match(/<Relationship\b[^>]*>/g)?.find((r) => r.includes(`Id="${id}"`))
  const target = /Target="([^"]+)"/.exec(link ?? '')?.[1]
  const at = target ? (target.startsWith('/') ? target.slice(1) : `xl/${target}`) : 'xl/worksheets/sheet1.xml'
  const [xml, strings, styles, book] = await Promise.all([zip.text(at), zip.text('xl/sharedStrings.xml'), zip.text('xl/styles.xml'), zip.text('xl/workbook.xml')])
  // 읽는 법(<rPh>)은 빼고 글자만 잇는다
  const words = (si: string) => all(si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''), /<t(?:\s[^>]*)?>([^<]*)<\/t>/g).map(decode).join('')
  const shared = all(strings, /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g).map(words)
  // 날짜는 숫자로 저장돼 있어 서식을 봐야 안다
  const custom = new Map([...styles.matchAll(/<numFmt\b[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)].map((m) => [Number(m[1]), decode(m[2]!)]))
  const formats = all(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] ?? '', /<xf\b[^>]*?numFmtId="(\d+)"/g).map(Number)
  const isDate = (f: number) => (f >= 14 && f <= 17) || f === 22 || /[yd]/i.test((custom.get(f) ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''))
  const from1904 = /date1904="(1|true)"/.test(book)
  const rows: string[][] = []
  for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const n = Number(/\br="(\d+)"/.exec(r[1]!)?.[1] ?? rows.length + 1) - 1
    if (n >= ROWS) break
    while (rows.length <= n) rows.push([])
    for (const c of (r[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = column(/\br="([A-Z]+)/.exec(c[1]!)?.[1] ?? '')
      const type = /\bt="(\w+)"/.exec(c[1]!)?.[1]
      const v = decode(/<v(?:\s[^>]*)?>([^<]*)<\/v>/.exec(c[2] ?? '')?.[1] ?? '')
      const style = formats[Number(/\bs="(\d+)"/.exec(c[1]!)?.[1] ?? -1)]
      if (col >= COLS) continue
      rows[n]![col] = type === 's' ? (shared[Number(v)] ?? '') : type === 'inlineStr' ? words(c[2] ?? '') : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : !type || type === 'n' ? (v && style !== undefined && isDate(style) ? day(Number(v) + (from1904 ? 1462 : 0)) : tidy(v)) : v
    }
  }
  return result({ rows: trim(rows) })
}
/** 1900-01-01이 1이고, 없는 날인 1900-02-29를 센다 */
const day = (n: number) => { const d = new Date(Math.round((n - (n < 60 ? 25568 : 25569)) * 864e5)); return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, n % 1 ? 16 : 10).replace('T', ' ') }
/** 0.30000000000000004 같은 꼬리를 없앤다 */
const tidy = (v: string) => (/\.\d{10,}|e/i.test(v) && Number.isFinite(Number(v)) ? String(Number(Number(v).toPrecision(12))) : v)

// ---- 그림 ----

function picture(b: Buffer | undefined): string | undefined {
  if (!b || b.length < 100 || b.length > 4 << 20) return
  const h = b.toString('latin1', 0, 4)
  const mime = h.startsWith('\x89PNG') ? 'png' : h.startsWith('\xff\xd8\xff') ? 'jpeg' : h.startsWith('GIF8') ? 'gif' : h.startsWith('BM') ? 'bmp' : undefined
  return mime && `data:image/${mime};base64,${b.toString('base64')}`
}

// ---- ZIP: 뒤쪽 목록을 읽고 필요한 것만 받는다 ----

class Zip {
  #read: ReadPart
  #files = new Map<string, { at: number; packed: number; size: number; method: number }>()
  private constructor(read: ReadPart) {
    this.#read = read
  }
  static async open(size: number, read: ReadPart): Promise<Zip> {
    // 작은 파일은 한 번에 받는 것이 빠르다
    const whole = size <= 2 << 20 ? await read(0, size) : undefined
    const part: ReadPart = whole ? async (s, n) => whole.subarray(s, s + n) : read
    const zip = new Zip(part)
    const start = Math.max(0, size - 66_000)
    const tail = await part(start, size - start)
    const end = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
    if (end < 0 || end + 20 > tail.length) throw new Error(BAD)
    const [length, offset] = [tail.readUInt32LE(end + 12), tail.readUInt32LE(end + 16)]
    if (length > MAX || offset + length > size) throw new Error(BAD)
    const list = await part(offset, length)
    for (let i = 0; i + 46 <= list.length && list.readUInt32LE(i) === 0x02014b50;) {
      const [n, x, c] = [list.readUInt16LE(i + 28), list.readUInt16LE(i + 30), list.readUInt16LE(i + 32)]
      zip.#files.set(list.toString('utf8', i + 46, i + 46 + n), { method: list.readUInt16LE(i + 10), packed: list.readUInt32LE(i + 20), size: list.readUInt32LE(i + 24), at: list.readUInt32LE(i + 42) })
      i += 46 + n + x + c
    }
    return zip
  }
  names(r: RegExp): string[] {
    const n = (s: string) => Number(/(\d+)\.xml$/.exec(s)?.[1])
    return [...this.#files.keys()].filter((f) => r.test(f)).sort((a, b) => n(a) - n(b))
  }
  async get(name: string): Promise<Buffer | undefined> {
    const f = this.#files.get(name)
    if (!f || f.packed > MAX) return
    const h = await this.#read(f.at, 30)
    if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) throw new Error(BAD)
    const data = await this.#read(f.at + 30 + h.readUInt16LE(26) + h.readUInt16LE(28), f.packed)
    if (f.method === 0) return data
    if (f.method !== 8) return
    // 아주 큰 시트도 앞부분은 보여 준다. 풀린 크기를 속인 파일에 메모리를 다 쓰지 않는다
    return inflate(data, { maxOutputLength: MAX * 2 }).catch(() => { throw new Error(BAD) })
  }
  async text(name: string): Promise<string> {
    return (await this.get(name))?.toString('utf8') ?? ''
  }
}

// ---- OLE 복합 문서 (hwp, 예전 Office) ----

class Ole {
  #b: Buffer
  #size: number
  #mini: number
  #fat: number[] = []
  #miniFat: number[] = []
  #root: Buffer = Buffer.alloc(0)
  #entries: { name: string; type: number; start: number; size: number }[] = []
  constructor(b: Buffer) {
    this.#b = b
    if (b.length < 512) throw new Error(BAD)
    this.#size = 1 << b.readUInt16LE(30)
    this.#mini = 1 << b.readUInt16LE(32)
    if (![512, 4096].includes(this.#size) || this.#mini !== 64) throw new Error(BAD)
    const table: number[] = []
    for (let i = 0; i < 109; i++) table.push(b.readUInt32LE(76 + i * 4))
    let next = b.readUInt32LE(68)
    for (let n = 0; next < 0xfffffffa && n < b.length / this.#size; n++) {
      const s = this.#numbers(this.#sector(next))
      next = s.pop() ?? 0xffffffff
      table.push(...s)
    }
    for (const s of table) if (s < 0xfffffffa) for (const n of this.#numbers(this.#sector(s))) this.#fat.push(n)
    const dir = this.#chain(b.readUInt32LE(48))
    for (let i = 0; i + 128 <= dir.length; i += 128) {
      const n = dir.readUInt16LE(i + 64)
      this.#entries.push({ name: dir.toString('utf16le', i, i + Math.max(0, Math.min(n, 64) - 2)), type: dir[i + 66]!, start: dir.readUInt32LE(i + 116), size: dir.readUInt32LE(i + 120) })
    }
    const root = this.#entries.find((e) => e.type === 5)
    if (root) this.#root = this.#chain(root.start)
    this.#miniFat = this.#numbers(this.#chain(b.readUInt32LE(60)))
  }
  #numbers(b: Buffer): number[] {
    return Array.from({ length: b.length >> 2 }, (_, i) => b.readUInt32LE(i * 4))
  }
  #sector(n: number): Buffer {
    return this.#b.subarray((n + 1) * this.#size, (n + 2) * this.#size)
  }
  #chain(start: number): Buffer {
    const out: Buffer[] = []
    // 고리처럼 이어진 손상된 파일에서 멈추지 않는 일을 막는다
    for (let s = start; s < 0xfffffffa && out.length <= this.#b.length / this.#size; s = this.#fat[s] ?? 0xffffffff) out.push(this.#sector(s))
    return Buffer.concat(out)
  }
  stream(name: string): Buffer | undefined {
    const e = this.#entries.find((x) => x.name === name && x.type === 2)
    if (!e) return
    if (e.size >= 4096) return this.#chain(e.start).subarray(0, e.size)
    const out: Buffer[] = []
    for (let s = e.start; s < 0xfffffffa && out.length <= 64; s = this.#miniFat[s] ?? 0xffffffff) out.push(this.#root.subarray(s * this.#mini, (s + 1) * this.#mini))
    return Buffer.concat(out).subarray(0, e.size)
  }
}
