import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { docPreview } from '../src/main/docs.ts'
import { fixKorean, parseInfo } from '../src/main/media.ts'
import { docx, ole, xlsx, zip } from './files.ts'

const jpg = readFileSync(join(import.meta.dirname, 'e2e', 'fixtures', '사진.jpg'))
const see = (name: string, b: Buffer) => docPreview(name, b.length, async (s, n) => b.subarray(s, s + n))

test('Word, PowerPoint, 한글(hwpx), OpenDocument의 앞부분', async () => {
  assert.deepEqual(await see('a.DOCX', docx('첫 줄 &lt;1&gt;', '둘째')), { text: '첫 줄 <1>\n둘째' })
  const slide = (s: string) => `<p:sld><a:p><a:r><a:t>${s}</a:t></a:r><a:br/><a:r><a:t>끝</a:t></a:r></a:p></p:sld>`
  const p = await see('a.pptx', zip({ 'ppt/slides/slide10.xml': slide('열'), 'ppt/slides/slide2.xml': slide('둘'), 'docProps/thumbnail.jpeg': jpg }))
  assert.equal(p.text, '둘\n끝\n\n열\n끝')
  assert.match(p.image!, /^data:image\/jpeg;base64,/)
  assert.equal((await see('a.hwpx', zip({ 'Preview/PrvText.txt': '한글 본문' }))).text, '한글 본문')
  assert.equal((await see('a.hwpx', zip({ 'Contents/section0.xml': '<hp:p><hp:run><hp:t>본문</hp:t></hp:run></hp:p>' }))).text, '본문')
  assert.equal((await see('a.odt', zip({ 'content.xml': '<text:h>제목</text:h><text:p/><text:p text:style-name="a">가<text:s/>나</text:p>' }))).text, '제목\n가 나')
  assert.deepEqual((await see('a.ods', zip({ 'content.xml': '<table:table table:name="a"><table:table-row><table:table-cell><text:p>가</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"/><table:table-cell><text:p>나</text:p></table:table-cell><table:table-cell table:number-columns-repeated="16000"/></table:table-row></table:table>' }))).rows, [['가', '', '', '나']])
})

test('Excel: 첫 시트, 빈 칸, 날짜 서식', async () => {
  assert.deepEqual((await see('a.xlsx', xlsx())).rows, [['항목', '', '날짜', '', ''], ['', '', '', '', ''], ['숙소 & 식사', '0.3', '2026-05-01', '2026-05-01 12:00', 'TRUE']])
})

test('한글(hwp)과 예전 문서', async () => {
  const text = Buffer.from('한글 문서의 본문입니다\r\n둘째 줄', 'utf16le')
  const r = await see('a.hwp', ole({ FileHeader: Buffer.alloc(256), PrvText: text, PrvImage: jpg }))
  assert.equal(r.text, '한글 문서의 본문입니다\n둘째 줄')
  assert.equal(Buffer.from(r.image!.split(',')[1]!, 'base64').equals(jpg), true)
  assert.match((await see('a.doc', ole({ WordDocument: text }))).note!, /미리보기가 없습니다/)
  assert.match((await see('a.docx', ole({ EncryptedPackage: text }))).note!, /암호로 잠긴/)
})

test('손상된 문서에 멈추거나 메모리를 쓰지 않는다', async () => {
  assert.ok((await see('a.docx', Buffer.alloc(0))).note)
  assert.ok((await see('a.docx', Buffer.from('글자만 있는 파일'))).note)
  await assert.rejects(see('a.docx', docx('가').subarray(0, 60)), /문서를 읽지 못했습니다/)
  await assert.rejects(see('a.docx', zip({ 'word/document.xml': Buffer.alloc(60 << 20) })), /문서를 읽지 못했습니다/)
  const loop = ole({ PrvText: Buffer.alloc(5000, 65) })
  loop.writeUInt32LE(1, 512 + 4) // 자기 자신으로 이어지는 칸
  assert.ok(await see('a.hwp', loop))
  for (let i = 0; i < 300; i++) {
    for (const [n, make] of [['a.hwp', () => ole({ PrvText: Buffer.alloc(300, 65) })], ['a.xlsx', xlsx]] as const) {
      const b = Buffer.from(make())
      for (let k = 0; k < 6; k++) b[8 + ((i * 7919 + k * 104729) % (b.length - 8))] = (i * 31 + k * 17) & 255
      await see(n, b).catch((e: Error) => assert.match(e.message, /문서를 읽지 못했습니다/, e.stack))
    }
  }
})

test('큰 문서는 필요한 부분만 읽는다', async () => {
  const b = zip({ 'word/media/a.bin': randomBytes(4 << 20), 'word/document.xml': '<w:p><w:t>글</w:t></w:p>' })
  let read = 0
  assert.equal((await docPreview('a.docx', b.length, async (s, n) => { read += n; return b.subarray(s, s + n) })).text, '글')
  assert.ok(read < 200_000, String(read))
})

test('영상과 음악의 정보', () => {
  const out = `Input #0, matroska,webm, from 'http://x':
  Metadata:
    title           : 여행
    ENCODER         : x
  Duration: 01:02:03.50, start: 0.000000, bitrate: 12345 kb/s
  Chapters:
    Chapter #0:0: start 0.000000, end 1.000000
      Metadata:
        title           : 1장
  Stream #0:0(eng): Video: hevc (Main 10) (hvc1 / 0x31637668), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 3840x2160 [SAR 1:1 DAR 16:9], 23.98 fps, 23.98 tbr
  Stream #0:1(kor): Audio: eac3, 48000 Hz, 5.1(side), fltp, 640 kb/s (default)
      Metadata:
        title           : 해설
  Stream #0:2: Audio: aac (LC), 48000 Hz, stereo, fltp, 128 kb/s`
  assert.deepEqual(parseInfo(out), {
    duration: 3723.5, container: 'matroska,webm', bitrate: 12345, cover: false, tags: { title: '여행' },
    video: { codec: 'hevc', profile: 'Main 10', width: 3840, height: 2160, fps: 23.98, bits: 10, hdr: 'HDR10' },
    audio: { codec: 'eac3', rate: 48000, channels: '5.1(side)', bitrate: 640, count: 2 },
  })
  const song = parseInfo(`Input #0, ogg, from 'x':\n  Duration: 00:03:00.00, start: 0.0, bitrate: 192 kb/s\n  Stream #0:0: Audio: vorbis, 44100 Hz, stereo, fltp, 192 kb/s\n      Metadata:\n        TITLE           : 노래\n        ARTIST          : 가수\n  Stream #0:1: Video: mjpeg (Baseline), yuvj420p(pc), 500x500, 90k tbr (attached pic)\n      Metadata:\n        title           : Cover`)!
  assert.deepEqual([song.tags, song.cover, song.video], [{ title: '노래', artist: '가수' }, true, undefined])
  assert.equal(parseInfo('Connection refused'), undefined)
})

test('EUC-KR로 적힌 옛 태그를 바로잡고 다른 글자는 그대로 둔다', () => {
  assert.equal(fixKorean('\xb0\xa1\xb3\xaa\xb4\xd9 1'), '가나다 1')
  for (const s of ['Björk', 'Café', 'Beyoncé', '가나다', 'ABC', 'Motörhead – Live']) assert.equal(fixKorean(s), s)
})
