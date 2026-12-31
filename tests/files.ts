// 시험용 문서를 만든다
import { crc32, deflateRawSync } from 'node:zlib'

/** encode: 이름을 UTF-8이 아닌 다른 글자로 적는다 (UTF-8 표시를 끈다). 폴더는 이름 끝에 '/'를 붙인다 */
export function zip(files: Record<string, string | Buffer>, opt: { encode?: (name: string) => Buffer; locked?: boolean } = {}): Buffer {
  const o = opt
  const out: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const [name, body] of Object.entries(files)) {
    const [n, raw] = [o.encode ? o.encode(name) : Buffer.from(name), Buffer.from(body)]
    const data = deflateRawSync(raw)
    const h = Buffer.alloc(30)
    h.writeUInt32LE(0x04034b50)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50)
    for (const [b, o] of [[h, 0], [c, 2]] as const) {
      b.writeUInt16LE(20, 4 + o)
      b.writeUInt16LE((opt.encode ? 0 : 0x800) | (opt.locked ? 1 : 0), 6 + o)
      b.writeUInt16LE(8, 8 + o)
      b.writeUInt32LE(crc32(raw), 14 + o)
      b.writeUInt32LE(data.length, 18 + o)
      b.writeUInt32LE(raw.length, 22 + o)
      b.writeUInt16LE(n.length, 26 + o)
    }
    c.writeUInt32LE(at, 42)
    out.push(h, n, data)
    list.push(c, n)
    at += 30 + n.length + data.length
  }
  const dir = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...out, dir, end])
}

/** OLE 복합 문서 (hwp, doc). 4096바이트보다 작은 것은 작은 칸에 따로 모은다 */
export function ole(streams: Record<string, Buffer>): Buffer {
  const END = 0xfffffffe
  const pad = (b: Buffer, n: number) => Buffer.concat([b, Buffer.alloc((n - (b.length % n)) % n)])
  const fat: number[] = [0xfffffffd]
  const sectors: Buffer[] = [Buffer.alloc(512)]
  const put = (b: Buffer) => {
    const start = fat.length
    const n = Math.ceil(b.length / 512)
    for (let i = 0; i < n; i++) fat.push(i === n - 1 ? END : start + i + 1)
    sectors.push(pad(b, 512))
    return n ? start : END
  }
  const miniFat: number[] = []
  const minis: Buffer[] = []
  const entry = (name: string, type: number, start: number, size: number) => {
    const e = Buffer.alloc(128)
    e.write(name, 0, 'utf16le')
    e.writeUInt16LE(name.length * 2 + 2, 64)
    e[66] = type
    e.writeUInt32LE(start, 116)
    e.writeUInt32LE(size, 120)
    return e
  }
  const entries = Object.entries(streams).map(([name, b]) => {
    if (b.length >= 4096) return entry(name, 2, put(b), b.length)
    const start = miniFat.length
    const n = Math.ceil(b.length / 64)
    for (let i = 0; i < n; i++) miniFat.push(i === n - 1 ? END : start + i + 1)
    minis.push(pad(b, 64))
    return entry(name, 2, start, b.length)
  })
  const numbers = (l: number[]) => { const b = Buffer.alloc(l.length * 4); l.forEach((n, i) => b.writeUInt32LE(n, i * 4)); return b }
  const mini = Buffer.concat(minis)
  const root = put(mini)
  const miniAt = put(numbers(miniFat))
  const dirAt = put(Buffer.concat([entry('Root Entry', 5, root, mini.length), ...entries]))
  numbers([...fat, ...Array<number>(128 - fat.length).fill(0xffffffff)]).copy(sectors[0]!)
  const h = Buffer.alloc(512, 0xff)
  h.fill(0, 0, 76)
  h.writeUInt32BE(0xd0cf11e0, 0)
  h.writeUInt32BE(0xa1b11ae1, 4)
  h.writeUInt16LE(9, 30)
  h.writeUInt16LE(6, 32)
  h.writeUInt32LE(1, 44)
  h.writeUInt32LE(dirAt, 48)
  h.writeUInt32LE(4096, 56)
  h.writeUInt32LE(miniAt, 60)
  h.writeUInt32LE(END, 68)
  h.writeUInt32LE(0, 76)
  return Buffer.concat([h, ...sectors])
}

const xml = (s: string) => `<?xml version="1.0" encoding="UTF-8"?>${s}`
export const docx = (...p: string[]) => zip({ 'word/document.xml': xml(`<w:document><w:body>${p.map((x) => `<w:p w:rsid="1"><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${x}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`) })
export const xlsx = () => zip({
  'xl/workbook.xml': xml('<workbook><sheets><sheet name="예산" sheetId="3" r:id="rId7"/><sheet name="둘째" sheetId="1" r:id="rId1"/></sheets></workbook>'),
  'xl/_rels/workbook.xml.rels': xml('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Target="worksheets/sheet9.xml" Id="rId7"/></Relationships>'),
  'xl/sharedStrings.xml': xml('<sst><si><t>항목</t></si><si><r><t>숙소 </t></r><r><t>&amp; 식사</t></r><rPh sb="0" eb="1"><t>읽는법</t></rPh></si></sst>'),
  'xl/styles.xml': xml('<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy&quot;년&quot; m"/><numFmt numFmtId="165" formatCode="#,##0&quot;day&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>'),
  'xl/worksheets/sheet1.xml': xml('<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>'),
  'xl/worksheets/sheet9.xml': xml('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>날짜</t></is></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="3"><f>1+2</f><v>0.30000000000000004</v></c><c r="C3" s="1"><v>46143</v></c><c r="D3" s="2"><v>46143.5</v></c><c r="E3" t="b"><v>1</v></c><c r="F3" s="1"/></row></sheetData></worksheet>'),
})
