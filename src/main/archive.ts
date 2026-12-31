// 압축 파일을 풀지 않고 안에 든 파일의 목록만 읽는다.
// zip은 끝에 있는 목록만 받고, tar는 머리말만 건너뛰며 읽는다. tar.gz는 앞에서부터 풀면서 읽는다.
import { createGunzip } from 'node:zlib'
import { Readable } from 'node:stream'
import type { ArchiveEntry, ArchiveList } from '../shared/api.ts'
import { archiveKind } from '../shared/open.ts'
import type { ReadPart } from './docs.ts'
export { archiveKind }

/** 이보다 많으면 앞의 것만 보여 준다 */
export const ENTRIES = 10_000
/** 목록을 읽으려고 받을 수 있는 가장 큰 양 */
const BUDGET = 256 << 20
const BAD = '압축 파일을 읽지 못했습니다'

/** open: 처음부터 끝까지 이어서 받는다 (tar.gz) */
export async function listArchive(name: string, size: number, read: ReadPart, open: (end: number) => Promise<AsyncIterable<Buffer>>): Promise<ArchiveList> {
  const kind = archiveKind(name)
  if (!size) return { format: '', entries: [], more: false, note: '빈 파일입니다' }
  try {
    if (kind === 'zip') return await zip(size, read)
    if (kind === 'tar') return await tar('TAR', ranged(size, read))
    if (kind === 'tgz') return await tar('TAR.GZ', streamed(Readable.from(await open(Math.min(size, BUDGET) - 1)).pipe(createGunzip())))
    if (kind === 'gz') return await gz(name, size, read)
  } catch (e) {
    // 손상된 파일은 파일 밖을 읽으려다 실패한다. 네트워크 오류는 그대로 알린다
    if (e instanceof RangeError || (e as { code?: string }).code?.startsWith('Z_')) throw new Error(BAD)
    throw e
  }
  return { format: '', entries: [], more: false, note: '이 압축 형식은 안을 미리 볼 수 없습니다' }
}

/** 이름에 붙일 수 없는 것을 지운다. 바깥 폴더로 나가는 이름도 그대로 보여 주기만 한다 */
const clean = (p: string) => p.replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '').normalize('NFC')

// ---- zip ----

const utf8 = new TextDecoder('utf-8', { fatal: true })
const cp949 = new TextDecoder('euc-kr')
/** UTF-8 표시가 없는 이름은 Windows에서 만든 한국어 zip이면 CP949다 */
function zipName(b: Buffer, flagged: boolean): string {
  if (flagged) return b.toString('utf8')
  try {
    return utf8.decode(b)
  } catch {
    return cp949.decode(b)
  }
}
/** MS-DOS 날짜와 시각 (이 컴퓨터의 시간대) */
const dosTime = (d: number, t: number) => new Date(1980 + (d >> 9), ((d >> 5) & 15) - 1, d & 31, t >> 11, (t >> 5) & 63, (t & 31) * 2).getTime()

async function zip(size: number, read: ReadPart): Promise<ArchiveList> {
  const start = Math.max(0, size - 66_000 - 20)
  const tail = await read(start, size - start)
  const end = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0 || end + 22 > tail.length) throw new Error(BAD)
  let count = tail.readUInt16LE(end + 10)
  let length = tail.readUInt32LE(end + 12)
  let offset = tail.readUInt32LE(end + 16)
  // 4GB가 넘거나 항목이 많으면 zip64 끝 기록에 진짜 값이 있다
  if (end >= 20 && tail.readUInt32LE(end - 20) === 0x07064b50) {
    const at = Number(tail.readBigUInt64LE(end - 12))
    const z = await read(at, 56)
    if (z.readUInt32LE(0) !== 0x06064b50) throw new Error(BAD)
    count = Number(z.readBigUInt64LE(32))
    length = Number(z.readBigUInt64LE(40))
    offset = Number(z.readBigUInt64LE(48))
  }
  if (length > 64 << 20 || offset + length > size) throw new Error(BAD)
  const list = await read(offset, length)
  const entries: ArchiveEntry[] = []
  let i = 0
  while (i + 46 <= list.length && list.readUInt32LE(i) === 0x02014b50) {
    if (entries.length >= ENTRIES) return { format: 'ZIP', entries, more: true }
    const flags = list.readUInt16LE(i + 8)
    const [n, x, c] = [list.readUInt16LE(i + 28), list.readUInt16LE(i + 30), list.readUInt16LE(i + 32)]
    let packed = list.readUInt32LE(i + 20)
    let unpacked = list.readUInt32LE(i + 24)
    let name = zipName(list.subarray(i + 46, i + 46 + n), (flags & 0x800) !== 0)
    // 덧붙인 정보: zip64 크기와 UTF-8 이름
    for (let e = i + 46 + n; e + 4 <= i + 46 + n + x;) {
      const [id, len] = [list.readUInt16LE(e), list.readUInt16LE(e + 2)]
      const body = list.subarray(e + 4, e + 4 + len)
      if (id === 0x0001) {
        let k = 0
        if (unpacked === 0xffffffff && k + 8 <= body.length) { unpacked = Number(body.readBigUInt64LE(k)); k += 8 }
        if (packed === 0xffffffff && k + 8 <= body.length) packed = Number(body.readBigUInt64LE(k))
      } else if (id === 0x7075 && body.length > 5) name = body.subarray(5).toString('utf8')
      e += 4 + len
    }
    const path = clean(name)
    if (path) entries.push({ path: path.replace(/\/$/, ''), isDir: path.endsWith('/'), size: unpacked, packed, mtime: dosTime(list.readUInt16LE(i + 14), list.readUInt16LE(i + 12)), ...(flags & 1 ? { locked: true } : {}) })
    i += 46 + n + x + c
  }
  if (entries.length < Math.min(count, ENTRIES) && count !== 0xffff) throw new Error(BAD)
  return { format: 'ZIP', entries, more: false }
}

// ---- tar ----

/** 앞에서부터 차례로 읽는다. skip은 건너뛴다 */
type Source = { read(n: number): Promise<Buffer>; skip(n: number): Promise<void> }

/** 필요한 곳만 받는다. 작은 파일이 많은 tar는 한 번에 넉넉히 받아 요청 수를 줄인다 */
function ranged(size: number, read: ReadPart): Source {
  const WINDOW = 1 << 20
  let pos = 0
  let got = 0
  let buf: Buffer = Buffer.alloc(0)
  let at = 0
  return {
    async read(n) {
      if (pos + n > size) throw new RangeError(BAD)
      if (pos < at || pos + n > at + buf.length) {
        if ((got += WINDOW) > BUDGET) throw new Budget()
        at = pos
        buf = await read(pos, Math.min(size - pos, Math.max(n, WINDOW)))
      }
      const out = buf.subarray(pos - at, pos - at + n)
      pos += n
      return out
    },
    async skip(n) {
      pos += n
    },
  }
}
/** 이어서 받는 것을 풀면서 읽는다 */
function streamed(s: AsyncIterable<Buffer>): Source {
  const it = s[Symbol.asyncIterator]()
  let buf: Buffer = Buffer.alloc(0)
  let total = 0
  const fill = async (n: number) => {
    while (buf.length < n) {
      const r = await it.next()
      if (r.done) throw new RangeError(BAD)
      if ((total += r.value.length) > BUDGET * 4) throw new Budget()
      buf = buf.length ? Buffer.concat([buf, r.value]) : r.value
    }
  }
  return {
    async read(n) {
      await fill(n)
      const out = buf.subarray(0, n)
      buf = buf.subarray(n)
      return out
    },
    async skip(n) {
      while (n > 0) {
        if (!buf.length) await fill(1)
        const k = Math.min(n, buf.length)
        buf = buf.subarray(k)
        n -= k
      }
    },
  }
}
class Budget extends Error {}

const field = (b: Buffer, at: number, len: number) => {
  const s = b.subarray(at, at + len)
  const z = s.indexOf(0)
  return (z < 0 ? s : s.subarray(0, z)).toString('utf8')
}
function octal(b: Buffer, at: number, len: number): number {
  // 8GB가 넘는 크기는 맨 앞 비트를 켜고 이진수로 적는다
  if (b[at]! & 0x80) {
    let v = 0
    for (let i = at + 1; i < at + len; i++) v = v * 256 + b[i]!
    return v
  }
  return parseInt(field(b, at, len).trim() || '0', 8)
}

async function tar(format: string, src: Source): Promise<ArchiveList> {
  const entries: ArchiveEntry[] = []
  let longName = ''
  let pax: Record<string, string> = {}
  try {
    for (;;) {
      if (entries.length >= ENTRIES) return { format, entries, more: true }
      const h = await src.read(512)
      if (h.every((x) => x === 0)) break
      let sum = 0
      for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i]!
      if (sum !== octal(h, 148, 8)) throw new Error(BAD)
      const size = octal(h, 124, 12)
      const type = String.fromCharCode(h[156]!)
      const body = Math.ceil(size / 512) * 512
      if (type === 'L' || type === 'x' || type === 'g') {
        if (size > 1 << 20) throw new Error(BAD)
        const data = (await src.read(body)).subarray(0, size)
        if (type === 'L') longName = data.toString('utf8').replace(/\0+$/, '')
        else if (type === 'x') pax = paxFields(data)
        continue
      }
      const prefix = h.toString('latin1', 257, 262) === 'ustar' ? field(h, 345, 155) : ''
      const name = pax.path ?? (longName || (prefix ? `${prefix}/${field(h, 0, 100)}` : field(h, 0, 100)))
      const real = pax.size !== undefined ? Number(pax.size) : size
      const path = clean(name)
      if (path && path !== '.') entries.push({ path: path.replace(/\/$/, ''), isDir: type === '5' || path.endsWith('/'), size: type === '0' || type === '\0' || type === '7' ? real : 0, packed: real, mtime: (pax.mtime ? Number(pax.mtime) : octal(h, 136, 12)) * 1000 })
      longName = ''
      pax = {}
      await src.skip(Math.ceil(real / 512) * 512)
    }
  } catch (e) {
    if (e instanceof Budget) return { format, entries, more: true }
    throw e
  }
  return { format, entries, more: false }
}
/** PAX 머리말: "길이 이름=값\n"이 이어진다 */
function paxFields(b: Buffer): Record<string, string> {
  const out: Record<string, string> = {}
  let i = 0
  while (i < b.length) {
    const sp = b.indexOf(0x20, i)
    const len = Number(b.toString('latin1', i, sp))
    if (sp < 0 || !(len > 0)) break
    const line = b.subarray(sp + 1, i + len - 1).toString('utf8')
    const eq = line.indexOf('=')
    if (eq > 0) out[line.slice(0, eq)] = line.slice(eq + 1)
    i += len
  }
  return out
}

// ---- gz (파일 하나) ----

async function gz(name: string, size: number, read: ReadPart): Promise<ArchiveList> {
  const head = await read(0, 10)
  if (head[0] !== 0x1f || head[1] !== 0x8b || size < 18) throw new Error(BAD)
  // 풀린 크기는 끝의 4바이트에 4GB로 나눈 나머지로 적혀 있다
  const unpacked = (await read(size - 4, 4)).readUInt32LE(0)
  const mtime = head.readUInt32LE(4) * 1000
  return { format: 'GZIP', entries: [{ path: name.replace(/\.gz$/i, '').normalize('NFC'), isDir: false, size: unpacked, packed: size, mtime }], more: false }
}
