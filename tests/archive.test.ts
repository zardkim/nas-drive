import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { archiveKind, ENTRIES, listArchive } from '../src/main/archive.ts'
import { zip } from './files.ts'

/** 받은 요청을 세며 파일의 일부를 준다 */
function source(b: Buffer) {
  const asked: [number, number][] = []
  const read = async (start: number, length: number) => { asked.push([start, length]); return b.subarray(start, start + length) }
  const open = async (end: number) => (async function* () { for (let i = 0; i <= end; i += 1000) yield b.subarray(i, Math.min(i + 1000, end + 1)) })()
  return { read, open, asked }
}
const list = (name: string, b: Buffer) => { const s = source(b); return listArchive(name, b.length, s.read, s.open) }
const names = (r: { entries: { path: string; isDir: boolean }[] }) => r.entries.map((e) => `${e.path}${e.isDir ? '/' : ''}`)

/** ustar 머리말 하나 */
function header(name: string, size: number, type = '0', extra: (h: Buffer) => void = () => {}): Buffer {
  const h = Buffer.alloc(512)
  h.write(name, 0, 100, 'utf8')
  h.write('0000644\0', 100)
  h.write(`${size.toString(8).padStart(11, '0')}\0`, 124)
  h.write(`${Math.floor(Date.UTC(2026, 0, 2) / 1000).toString(8).padStart(11, '0')}\0`, 136)
  h.write(type, 156)
  h.write('ustar\x0000', 257, 'latin1')
  extra(h)
  h.write('        ', 148)
  let sum = 0
  for (const x of h) sum += x
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1')
  return h
}
const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc((512 - (b.length % 512)) % 512)])
function tar(files: [string, Buffer | null][]): Buffer {
  const out: Buffer[] = []
  for (const [n, body] of files) {
    if (Buffer.byteLength(n) > 100) {
      const long = Buffer.from(`${n}\0`)
      out.push(header('././@LongLink', long.length, 'L'), pad(long))
    }
    out.push(header(n.slice(0, 100), body?.length ?? 0, body ? '0' : '5'))
    if (body) out.push(pad(body))
  }
  return Buffer.concat([...out, Buffer.alloc(1024)])
}

test('압축 파일 종류', () => {
  assert.equal(archiveKind('사진.ZIP'), 'zip')
  assert.equal(archiveKind('백업.tar.gz'), 'tgz')
  assert.equal(archiveKind('백업.tgz'), 'tgz')
  assert.equal(archiveKind('로그.gz'), 'gz')
  assert.equal(archiveKind('자료.7z'), 'other')
  assert.equal(archiveKind('자료.egg'), 'other')
  assert.equal(archiveKind('문서.docx'), undefined)
})

test('zip: 끝에 있는 목록만 읽고, 한국어 Windows에서 만든 이름(CP949)도 읽는다', async () => {
  const big = Buffer.alloc(3 << 20, 7)
  const b = zip({ '여행/': '', '여행/사진.jpg': big, '메모.txt': '안녕' })
  const s = source(b)
  const r = await listArchive('여행.zip', b.length, s.read, s.open)
  assert.equal(r.format, 'ZIP')
  assert.deepEqual(names(r), ['여행/', '여행/사진.jpg', '메모.txt'])
  assert.equal(r.entries[1]!.size, big.length)
  assert.ok(r.entries[1]!.packed < big.length)
  // 큰 파일의 내용은 받지 않는다
  assert.ok(s.asked.reduce((n, [, l]) => n + l, 0) < 100_000)
  // '가나.txt'를 CP949로 적은 이름
  const cp = zip({ '가나.txt': 'x' }, { encode: () => Buffer.from([0xb0, 0xa1, 0xb3, 0xaa, 0x2e, 0x74, 0x78, 0x74]) })
  assert.deepEqual(names(await list('옛날.zip', cp)), ['가나.txt'])
  assert.equal((await list('잠김.zip', zip({ '비밀.txt': 'x' }, { locked: true }))).entries[0]!.locked, true)
  await assert.rejects(list('깨짐.zip', Buffer.from('PK\x03\x04 망가진 파일')), /압축 파일을 읽지 못했습니다/)
})

test('tar, tar.gz, gz: 머리말만 읽고, 긴 이름과 빈 파일도 읽는다', async () => {
  const long = `${'깊은폴더/'.repeat(12)}끝.txt`
  const t = tar([['자료/', null], ['자료/큰 파일.bin', Buffer.alloc(5 << 20)], [long, Buffer.from('a')], ['빈.txt', Buffer.alloc(0)]])
  const s = source(t)
  const r = await listArchive('자료.tar', t.length, s.read, s.open)
  assert.deepEqual(names(r), ['자료/', '자료/큰 파일.bin', long, '빈.txt'])
  assert.equal(r.entries[1]!.size, 5 << 20)
  assert.equal(r.entries[1]!.mtime, Date.UTC(2026, 0, 2))
  // 큰 파일은 건너뛰고 다음 머리말로 간다
  assert.ok(s.asked.reduce((n, [, l]) => n + l, 0) < 3 << 20)
  const g = await list('자료.tar.gz', gzipSync(t))
  assert.equal(g.format, 'TAR.GZ')
  assert.deepEqual(names(g), names(r))
  const one = await list('기록.log.gz', gzipSync(Buffer.alloc(12_345)))
  assert.deepEqual([one.entries[0]!.path, one.entries[0]!.size], ['기록.log', 12_345])
  await assert.rejects(list('깨짐.tar.gz', Buffer.from('gz가 아님')), /압축 파일을 읽지 못했습니다/)
  assert.ok((await list('자료.7z', Buffer.from('7z'))).note)
})

test(`항목이 ${ENTRIES}개보다 많으면 앞의 것만 보여 준다`, async () => {
  const files: Record<string, string> = {}
  for (let i = 0; i < ENTRIES + 5; i++) files[`${i}.txt`] = ''
  const r = await list('많음.zip', zip(files))
  assert.equal(r.entries.length, ENTRIES)
  assert.equal(r.more, true)
})
