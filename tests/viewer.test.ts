import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { serveFile } from '../src/main/viewer.ts'
import { SynologyProvider } from '../src/nas/synology.ts'
import type { NasProvider } from '../src/nas/types.ts'
import { addressText, parseAddress } from '../src/shared/address.ts'
import { canOpenOutside, fileUrl, mimeOf, openKind } from '../src/shared/open.ts'
import { freeColor } from '../src/shared/themes.ts'
import { startMock } from './mock-dsm.ts'

test('주소: https는 443, 다른 포트는 주소에, http는 포트 칸', () => {
  assert.deepEqual(parseAddress('https', ' nas.example.com '), { host: 'nas.example.com', port: 443 })
  assert.deepEqual(parseAddress('https', 'nas.example.com', 5000), { host: 'nas.example.com', port: 443 })
  assert.deepEqual(parseAddress('https', '192.168.0.10:5001'), { host: '192.168.0.10', port: 5001 })
  assert.deepEqual(parseAddress('http', '192.168.0.10', 5000), { host: '192.168.0.10', port: 5000 })
  assert.deepEqual(parseAddress('http', 'nas:80', 5000), { host: 'nas', port: 80 })
  assert.deepEqual(parseAddress('https', '[fd00::1]:5001'), { host: 'fd00::1', port: 5001 })
  for (const bad of ['', 'a b', 'user@nas', 'nas/x', 'nas:0', 'nas:99999', 'nas?x']) assert.throws(() => parseAddress('https', bad), bad)
  for (const t of ['nas.example.com', '192.168.0.10:5001', '[fd00::1]:5001']) assert.equal(addressText({ protocol: 'https', ...parseAddress('https', t) }), t)
})

test('여는 방법: 실행될 수 있는 파일은 열지 않는다', () => {
  assert.deepEqual(['a.MP4', 'a.jpg', 'a.flac', 'a.pdf', 'a.txt', 'a.hwp'].map(openKind), ['video', 'image', 'audio', 'pdf', 'text', 'app'])
  for (const n of ['a.exe', 'a.lnk', 'a.msi', 'a', '.txt', 'a.docm', 'constructor', 'a.constructor']) assert.equal(openKind(n), undefined, n)
  for (const n of ['a.bat', 'a.js', 'a.html', 'a.svg', 'a.exe', 'a.ps1']) assert.equal(canOpenOutside(n), false, n)
  assert.equal(mimeOf('a.html'), 'text/plain; charset=utf-8')
  assert.equal(mimeOf('a.docx'), undefined)
})

test('색은 안 쓴 것부터 고른다', () => {
  assert.equal(freeColor([]), 0)
  assert.equal(freeColor([0, 1, 3]), 2)
  assert.equal(freeColor([0, 1, 2, 3, 4, 5, 6, 7, 0]), 1)
})

test('http NAS의 파일을 필요한 부분만 흘려보낸다', async (t) => {
  const m = await startMock({ plain: true })
  t.after(() => m.stop())
  const nas = new SynologyProvider({ protocol: 'http', host: m.host, port: m.port }, { account: m.account, password: m.password })
  t.after(() => nas.close())
  await nas.connect()
  const big = Buffer.alloc(30 << 20, 'abcdefghij')
  const path = '/test/한글 #1 100%.mp4'
  await writeFile(join(m.root, path), big)
  const use = <T>(_id: string, run: (n: NasProvider) => Promise<T>) => run(nas)
  const get = (p: string, range?: string) => serveFile(new Request(fileUrl('id', p, 1), { headers: range ? { range } : {} }), use)
  const part = await get(path, 'bytes=10-19')
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('content-range'), `bytes 10-19/${big.length}`)
  assert.equal(part.headers.get('content-type'), 'video/mp4')
  assert.equal(await part.text(), 'abcdefghij')
  // 다 받기 전에 닫으면 NAS와의 전송도 끝난다
  const whole = await get(path)
  assert.equal(whole.status, 200)
  const reader = whole.body!.getReader()
  await reader.read()
  assert.equal(m.seen.downloading, 1)
  await reader.cancel()
  for (let i = 0; m.seen.downloading && i < 200; i++) await new Promise((ok) => setTimeout(ok, 20))
  assert.equal(m.seen.downloading, 0)
  assert.equal((await get('/test/없음.mp4')).status, 502)
  assert.equal((await get('/test/a.exe')).status, 403)
})
