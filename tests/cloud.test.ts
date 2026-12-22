import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test, type TestContext } from 'node:test'
import { Connections, listAll, type Crypto } from '../src/main/connections.ts'
import { Store } from '../src/main/store.ts'
import { relayJob } from '../src/main/transfer.ts'
import { login } from '../src/nas/oauth.ts'
import { ONEDRIVE, OneDriveProvider } from '../src/nas/onedrive.ts'
import type { CloudInput } from '../src/shared/api.ts'
import { startGraph, type MockGraph } from './mock-graph.ts'
import { startMock } from './mock-dsm.ts'

const crypto: Crypto = { encrypt: async (s) => Buffer.from(s).reverse().toString('base64'), decrypt: async (s) => Buffer.from(s, 'base64').reverse().toString() }
const page = { title: 'NAS Drive', ok: '로그인했습니다', fail: '로그인하지 못했습니다' }
/** 브라우저 대신 주소를 따라간다. 가짜 로그인 페이지가 바로 돌아오는 주소로 보낸다 */
const browser = async (url: string) => void (await fetch(url)).text()
const ctx = () => ({ signal: new AbortController().signal, progress: () => {} })

async function graph(t: TestContext, o: Parameters<typeof startGraph>[0] = {}) {
  const g = await startGraph(o)
  t.after(() => g.stop())
  return g
}
async function manager(t: TestContext, g: MockGraph, file?: string) {
  const path = file ?? join(await mkdtemp(join(tmpdir(), 'nas-drive-cloud-')), 'config.json')
  if (!file) t.after(() => rm(join(path, '..'), { recursive: true, force: true }))
  const store = new Store(path)
  await store.load()
  const c = new Connections(store, crypto, 'test', () => {})
  c.cloudTest = g.origin
  t.after(() => c.closeAll())
  return { c, store, path }
}
const input = (g: MockGraph, o: Partial<CloudInput> = {}): CloudInput => ({ kind: 'onedrive', name: '', clientId: g.clientId, login: true, ...o })
/** 로그인 없이 바로 쓰는 OneDrive */
async function drive(g: MockGraph, chunk?: number) {
  const auth = { authorize: `${g.origin}/authorize`, token: `${g.origin}/token`, scope: ONEDRIVE.scope, clientId: g.clientId }
  const tokens = await login(auth, browser, page, new AbortController().signal)
  const saved: string[] = []
  const d = new OneDriveProvider({ api: `${g.origin}/v1.0`, auth, refresh: tokens.refresh, tokens, saveRefresh: (r) => saved.push(r), ...(chunk ? { chunk } : {}) })
  await d.connect()
  return { d, saved }
}
const src = (data: Buffer, mtime?: number) => ({ size: data.length, ...(mtime ? { mtime } : {}), open: () => Readable.from([data]) })

test('OneDrive: 브라우저로 로그인하고, 다시 켜면 저장한 토큰으로 연결하고, 바뀐 토큰을 저장한다', async (t) => {
  const g = await graph(t)
  const { c, path } = await manager(t, g)
  const r = await c.cloud(input(g), browser, page, new AbortController().signal)
  assert.ok(r.ok, JSON.stringify(r))
  const v = c.views()[0]!
  assert.deepEqual([v.cloud, v.name, v.account, v.status, v.host], ['onedrive', 'OneDrive', 'me@outlook.com', 'connected', ''])
  assert.equal(g.seen.logins, 1)
  const saved = JSON.parse(await readFile(path, 'utf8')) as { connections: { secret: string; clientId: string }[] }
  assert.equal(saved.connections[0]!.clientId, g.clientId)
  assert.ok(!/refresh/.test(JSON.stringify(saved)), '토큰을 암호화하지 않고 저장했다')

  // 다시 켜면 브라우저 없이 연결된다
  const again = await manager(t, g, path)
  await again.c.startAll()
  assert.equal(again.c.views()[0]!.status, 'connected')
  assert.equal(g.seen.logins, 1)
  await writeFile(join(g.root, '메모.txt'), '안녕')
  assert.deepEqual((await again.c.listAll(r.id, '/')).map((i) => i.name), ['메모.txt'])

  // 토큰이 만료되면 새로 받고, Microsoft처럼 바뀐 refresh 토큰을 저장한다. 옛 토큰은 더 쓸 수 없다
  g.expire()
  assert.equal((await again.c.listAll(r.id, '/')).length, 1)
  await new Promise((ok) => setTimeout(ok, 50))
  const third = await manager(t, g, path)
  await third.c.startAll()
  assert.equal(third.c.views()[0]!.status, 'connected', third.c.views()[0]!.error)

  // 내보내기에는 넣지 않는다
  assert.deepEqual(await third.c.exportList(true), [])
})

test('OneDrive 로그인: 틀린 클라이언트 ID, 거절, 취소, 같은 계정은 알려 주고 추가하지 않는다', async (t) => {
  const g = await graph(t)
  const { c } = await manager(t, g)
  const bad = await c.cloud(input(g, { clientId: 'wrong-client-id' }), browser, page, new AbortController().signal)
  assert.ok(!bad.ok && /로그인하지 못했습니다/.test(bad.message))
  g.deny(true)
  const no = await c.cloud(input(g), browser, page, new AbortController().signal)
  assert.ok(!no.ok && /허락하지 않았습니다/.test(no.message))
  g.deny(false)
  const stop = new AbortController()
  const waiting = c.cloud(input(g), async () => { stop.abort() }, page, stop.signal)
  const canceled = await waiting
  assert.ok(!canceled.ok && /취소/.test(canceled.message))
  assert.deepEqual(c.views(), [])

  const ok = await c.cloud(input(g, { name: '내 원드라이브' }), browser, page, new AbortController().signal)
  assert.ok(ok.ok)
  const twice = await c.cloud(input(g), browser, page, new AbortController().signal)
  assert.ok(!twice.ok && /이미 추가한 계정/.test(twice.message))
  // 이름과 색만 바꿀 때는 로그인하지 않는다
  const before = g.seen.logins
  assert.ok((await c.cloud(input(g, { id: ok.id, name: '원드라이브', color: 3, login: false }), browser, page, new AbortController().signal)).ok)
  assert.equal(g.seen.logins, before)
  assert.deepEqual([c.views()[0]!.name, c.views()[0]!.color, c.views().length], ['원드라이브', 3, 1])
})

test('OneDrive 파일: 많은 목록, 새 폴더, 이름 변경, 나눠 올리기와 날짜, 일부 받기, 복사와 옮기기, 삭제', async (t) => {
  const g = await graph(t, { page: 100 })
  const { d } = await drive(g, 320 * 1024)
  await mkdir(join(g.root, '많음'))
  for (let i = 0; i < 250; i++) await writeFile(join(g.root, '많음', `${i}.txt`), '')
  assert.equal((await listAll(d, '/많음')).length, 250)

  await d.mkdir('/', '여행')
  await assert.rejects(d.mkdir('/', '여행'), /이미 있습니다/)
  await d.mkdir('/여행', '1일 차 #1')
  assert.deepEqual((await d.list('/여행')).items.map((i) => [i.path, i.isDir]), [['/여행/1일 차 #1', true]])

  // 작은 파일은 한 번에, 큰 파일은 나눠 올린다. 수정한 날짜를 지킨다. 나눠 올릴 때는 토큰을 보내지 않는다
  const when = Date.parse('2024-05-01T12:00:00Z')
  await d.upload('/여행', '작은.txt', src(Buffer.from('작은 파일'), when), 'error')
  const big = Buffer.alloc((5 << 20) + 1234, 7)
  let last = 0
  await d.upload('/', '큰.bin', src(big, when), 'error', { onProgress: (n) => { last = n } })
  assert.equal(last, big.length)
  assert.ok((await readFile(join(g.root, '큰.bin'))).equals(big))
  assert.ok(g.seen.chunks.length > 1 && g.seen.chunks.slice(0, -1).every((n) => n === 320 * 1024))
  assert.equal(g.seen.tokenOnUpload, 0)
  for (const p of ['/큰.bin', '/여행/작은.txt']) assert.equal((await d.stat(p)).mtime, when)
  await assert.rejects(d.upload('/', '큰.bin', src(big), 'error'), /이미 있습니다/)
  await d.upload('/', '큰.bin', src(Buffer.from('x')), 'skip')
  assert.equal((await stat(join(g.root, '큰.bin'))).size, big.length)
  await d.upload('/', '큰.bin', src(Buffer.from('new content')), 'overwrite')
  assert.equal(await readFile(join(g.root, '큰.bin'), 'utf8'), 'new content')
  await d.upload('/', '빈 파일', src(Buffer.alloc(0)), 'error')
  assert.equal((await d.stat('/빈 파일')).size, 0)

  // 일부만 받기 (영상 재생과 미리보기)
  const part = await d.download('/큰.bin', {}, { start: 2, end: 4 })
  let got = ''
  for await (const c of part.body) got += c
  assert.deepEqual([got, part.partial, part.range], ['w c', true, 'bytes 2-4/11'])

  await d.rename('/여행/작은.txt', '메모.txt')
  await assert.rejects(d.rename('/큰.bin', '빈 파일'), /이미 있습니다/)
  await d.rename('/큰.bin', '큰.BIN') // 대소문자만 바꾼다
  assert.ok((await d.list('/')).items.some((i) => i.name === '큰.BIN'))

  // 같은 OneDrive 안에서 복사하고 옮긴다. 같은 이름의 폴더는 합친다
  await d.copyMove(['/여행'], '/많음', false, 'error')
  assert.equal(await readFile(join(g.root, '많음', '여행', '메모.txt'), 'utf8'), '작은 파일')
  await assert.rejects(d.copyMove(['/여행'], '/많음', false, 'error'), /이미 있습니다/)
  await d.copyMove(['/여행'], '/많음', false, 'skip')
  await writeFile(join(g.root, '여행', '둘째.txt'), '2')
  await writeFile(join(g.root, '여행', '메모.txt'), '바뀐 메모')
  await d.copyMove(['/여행'], '/많음', true, 'overwrite')
  assert.equal(await readFile(join(g.root, '많음', '여행', '메모.txt'), 'utf8'), '바뀐 메모')
  assert.equal(await readFile(join(g.root, '많음', '여행', '둘째.txt'), 'utf8'), '2')
  await assert.rejects(stat(join(g.root, '여행')))

  await d.remove(['/많음', '/빈 파일'])
  assert.deepEqual((await d.list('/')).items.map((i) => i.name), ['큰.BIN'])
  await assert.rejects(d.stat('/없음'), /찾을 수 없습니다/)
})

test('NAS와 OneDrive 사이: 맨 위 폴더에 복사하고, OneDrive에서 NAS로 옮긴다', async (t) => {
  const g = await graph(t)
  const m = await startMock()
  t.after(() => m.stop())
  const { c } = await manager(t, g)
  const first = await c.connect({ name: '집', protocol: 'https', useOtp: false, host: m.host, port: m.port, account: m.account, password: m.password, save: true, remember: false })
  assert.ok(!first.ok && first.reason === 'certificate')
  const nas = await c.connect({ name: '집', protocol: 'https', useOtp: false, host: m.host, port: m.port, account: m.account, password: m.password, save: true, remember: false, approve: first.certificate.fingerprint })
  const od = await c.cloud(input(g), browser, page, new AbortController().signal)
  assert.ok(nas.ok && od.ok)
  await mkdir(join(m.root, 'test', '앨범'))
  await writeFile(join(m.root, 'test', '앨범', '사진.jpg'), 'JPG')
  const when = new Date('2023-03-03T03:03:03Z')
  await utimes(join(m.root, 'test', '앨범', '사진.jpg'), when, when)
  const items = (await c.listAll(nas.id, '/test')).filter((i) => i.name === '앨범')
  await relayJob(() => c.provider(nas.id), items, () => c.provider(od.id), '/', 'error')(ctx())
  assert.equal(await readFile(join(g.root, '앨범', '사진.jpg'), 'utf8'), 'JPG')
  assert.equal((await c.provider(od.id).stat('/앨범/사진.jpg')).mtime, when.getTime())

  const back = (await c.listAll(od.id, '/')).filter((i) => i.name === '앨범')
  await relayJob(() => c.provider(od.id), back, () => c.provider(nas.id), '/test', 'keep', true)(ctx())
  assert.equal(await readFile(join(m.root, 'test', '앨범 (2)', '사진.jpg'), 'utf8'), 'JPG')
  assert.deepEqual(await c.listAll(od.id, '/'), [])
})
