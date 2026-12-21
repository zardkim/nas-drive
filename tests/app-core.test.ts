import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Connections, type Crypto } from '../src/main/connections.ts'
import { Jobs, type JobContext } from '../src/main/jobs.ts'
import { pack, read } from '../src/main/portable.ts'
import { Store } from '../src/main/store.ts'
import { downloadJob, freeName, localName, relayJob, uploadJob } from '../src/main/transfer.ts'
import type { ConnectionInput } from '../src/shared/api.ts'
import { startMock, type MockDsm, type MockOptions } from './mock-dsm.ts'

const crypto: Crypto = { encrypt: async (s) => Buffer.from(s).reverse().toString('base64'), decrypt: async (s) => Buffer.from(s, 'base64').reverse().toString() }
const ctx = (signal = new AbortController().signal): JobContext => ({ signal, progress: () => {} })
async function dir(t: TestContext) {
  const d = await mkdtemp(join(tmpdir(), 'nas-drive-test-'))
  t.after(() => rm(d, { recursive: true, force: true }))
  return d
}
async function mockFor(t: TestContext, o: MockOptions = {}) {
  const m = await startMock(o)
  t.after(() => m.stop())
  return m
}
const input = (m: MockDsm, o: Partial<ConnectionInput> = {}): ConnectionInput => ({ name: '집', protocol: 'https', useOtp: true, host: m.host, port: m.port, account: m.account, password: m.password, save: true, remember: true, ...o })
async function add(c: Connections, i: ConnectionInput): Promise<string> {
  const first = await c.connect(i)
  assert.ok(!first.ok && first.reason === 'certificate')
  const r = await c.connect({ ...i, approve: first.certificate.fingerprint })
  assert.ok(r.ok, JSON.stringify(r))
  return r.id
}
async function manager(t: TestContext, file?: string) {
  const path = file ?? join(await dir(t), 'config.json')
  const store = new Store(path)
  await store.load()
  const c = new Connections(store, crypto, 'test', () => {})
  t.after(() => c.closeAll())
  return { c, store, path }
}

test('인증서를 승인해야 연결하고, 다시 켜면 OTP 없이 연결된다', async (t) => {
  const m = await mockFor(t, { otp: '123456' })
  const { c, path } = await manager(t)
  const cert = await c.connect(input(m))
  assert.ok(!cert.ok && cert.reason === 'certificate')
  assert.equal(m.seen.requests, 0)
  const approve = cert.certificate.fingerprint
  const otp = await c.connect(input(m, { approve }))
  assert.ok(!otp.ok && otp.reason === 'otp')
  assert.deepEqual(c.views(), [])
  assert.ok((await c.connect(input(m, { approve, otp: '123456' }))).ok)
  const text = await readFile(path, 'utf8')
  assert.ok(!text.includes(m.password) && !text.includes('123456'))

  const again = await manager(t, path)
  await again.c.startAll()
  assert.equal(again.c.views()[0]!.status, 'connected')
})

test('내보낸 NAS를 다른 컴퓨터에서 가져오면 바로 연결되고, 두 번 가져와도 늘지 않는다', async (t) => {
  const [m, o] = [await mockFor(t), await mockFor(t, { otp: '123456' })]
  const { c } = await manager(t)
  await add(c, input(m, { useOtp: false }))
  await add(c, input(o, { otp: '123456' }))
  assert.ok((await c.exportList(false)).every((x) => !('password' in x) && !('secret' in x) && !('id' in x)))
  const list = await read(await pack(await c.exportList(true), '12345678')).open('12345678')

  const { c: other, path } = await manager(t)
  const logins = o.seen.logins
  assert.deepEqual(await other.importList(list), { added: 2, skipped: 0 })
  for (let i = 0; i < 200 && other.views()[0]!.status !== 'connected'; i++) await new Promise((ok) => setTimeout(ok, 20))
  // 기기를 기억한 값은 옮기지 않으므로 OTP를 쓰는 NAS는 한 번 물어본다
  assert.deepEqual(other.views().map((v) => v.status), ['connected', 'login'])
  assert.equal(o.seen.logins, logins)
  assert.ok(!(await readFile(path, 'utf8')).includes(m.password))
  assert.deepEqual(await other.importList(list), { added: 0, skipped: 2 })
})

test('http로 바꾸면 저장된 비밀번호를 암호화하지 않은 채로 보내지 않는다', async (t) => {
  const m = await mockFor(t)
  const { c } = await manager(t)
  const id = await add(c, input(m))
  const r = await c.connect(input(m, { id, protocol: 'http', password: undefined }))
  assert.ok(!r.ok && r.reason === 'login')
})

test('OTP를 매번 묻기로 하면 기기를 기억하지 않고, 다시 켰을 때 로그인을 시도하지 않는다', async (t) => {
  const m = await mockFor(t, { otp: '123456', plain: true })
  const { c, path } = await manager(t)
  assert.ok((await c.connect(input(m, { protocol: 'http', remember: false, otp: '123456' }))).ok)
  const again = await manager(t, path)
  const before = m.seen.requests
  await again.c.startAll()
  assert.equal(again.c.views()[0]!.status, 'login')
  assert.equal(m.seen.requests, before)
})

test('저장하지 않으면 다시 켰을 때 비밀번호를 묻는다', async (t) => {
  const m = await mockFor(t)
  const { c, path } = await manager(t)
  await add(c, input(m, { save: false }))
  assert.ok(!(await readFile(path, 'utf8')).includes('"secret"'))
  const again = await manager(t, path)
  await again.c.startAll()
  assert.equal(again.c.views()[0]!.status, 'login')
})

test('주소를 바꾸면 저장된 비밀번호를 새 주소로 보내지 않는다', async (t) => {
  const [a, b] = [await mockFor(t), await mockFor(t)]
  const { c } = await manager(t)
  const id = await add(c, input(a))
  const r = await c.connect(input(b, { id, password: undefined }))
  assert.ok(!r.ok && r.reason === 'login')
  assert.equal(b.seen.requests, 0)
})

test('인증서가 바뀌면 다시 승인받는다', async (t) => {
  const a = await startMock()
  const { c } = await manager(t)
  const id = await add(c, input(a))
  await a.stop()
  const b = await mockFor(t, { port: a.port })
  await assert.rejects(c.listAll(id, '/'))
  assert.equal(c.views()[0]!.status, 'offline')
  await c.reconnect(id)
  assert.equal(b.seen.requests, 0)
  const r = await c.connect(input(b, { id }))
  assert.ok(!r.ok && r.reason === 'certificate' && r.certificate.changed)
})

test('NAS 한 대가 꺼져도 다른 NAS의 목록과 전송은 계속된다', async (t) => {
  const a = await startMock()
  const b = await mockFor(t)
  const { c } = await manager(t)
  const [ia, ib] = [await add(c, input(a)), await add(c, input(b, { name: '사무실' }))]
  const src = await dir(t)
  await writeFile(join(src, 'x.bin'), Buffer.alloc(3 << 20, 1))
  await a.stop()
  const ended = new Map<string, string>()
  await new Promise<void>((ok) => {
    const jobs = new Jobs((f) => {
      if (f) ended.set(f.connection, f.status)
      if (ended.size === 2) ok()
    })
    for (const id of [ia, ib]) jobs.add('upload', id, 'x.bin', uploadJob(() => c.provider(id), '/test', [join(src, 'x.bin')], 'error'))
  })
  assert.deepEqual([ended.get(ia), ended.get(ib)], ['error', 'done'])
  await assert.rejects(c.listAll(ia, '/'))
  assert.deepEqual(c.views().map((v) => v.status), ['offline', 'connected'])
  assert.equal((await c.listAll(ib, '/test')).length, 1)
})

test('폴더 업로드와 다운로드: 구조 유지, 합치기, 둘 다 유지, 재시도', async (t) => {
  const m = await mockFor(t)
  const { c } = await manager(t)
  const id = await add(c, input(m))
  const nas = () => c.provider(id)
  const src = await dir(t)
  await mkdir(join(src, '여행', '1일차'), { recursive: true })
  await writeFile(join(src, '여행', 'a.txt'), 'A')
  await writeFile(join(src, '여행', '1일차', 'b.txt'), 'BB')
  await symlink(join(src, '여행'), join(src, '여행', 'loop'))
  const root = [join(src, '여행')]
  await uploadJob(nas, '/test', root, 'error')(ctx())
  assert.deepEqual((await readdir(join(m.root, 'test'), { recursive: true })).map((n) => n.replaceAll('\\', '/')).sort(), ['여행', '여행/1일차', '여행/1일차/b.txt', '여행/a.txt'])
  await assert.rejects(uploadJob(nas, '/test', root, 'error')(ctx()), /이미 있습니다/)
  await uploadJob(nas, '/test', root, 'keep')(ctx())
  assert.equal(await readFile(join(m.root, 'test', '여행 (2)', '1일차', 'b.txt'), 'utf8'), 'BB')

  const out = await dir(t)
  const items = (await c.listAll(id, '/test')).filter((i) => i.name === '여행')
  await downloadJob(nas, items, out, 'error')(ctx())
  assert.equal(await readFile(join(out, '여행', '1일차', 'b.txt'), 'utf8'), 'BB')
  await writeFile(join(out, '여행', 'a.txt'), '내 수정본')
  await assert.rejects(downloadJob(nas, items, out, 'error')(ctx()))
  await downloadJob(nas, items, out, 'skip')(ctx())
  assert.equal(await readFile(join(out, '여행', 'a.txt'), 'utf8'), '내 수정본')
  await downloadJob(nas, items, out, 'overwrite')(ctx())
  assert.equal(await readFile(join(out, '여행', 'a.txt'), 'utf8'), 'A')
  assert.ok((await readdir(out, { recursive: true })).every((n) => !n.endsWith('part')))

  // 중간에 실패한 뒤 다시 시도: 이미 올린 파일 때문에 멈추지 않는다
  await writeFile(join(src, 'ok.txt'), '1')
  const job = uploadJob(nas, '/test', [join(src, 'ok.txt'), join(src, 'late.txt')], 'error')
  await writeFile(join(src, 'late.txt'), '2')
  await writeFile(join(m.root, 'test', 'late.txt'), '먼저 있던 파일')
  await assert.rejects(job(ctx()))
  await rm(join(m.root, 'test', 'late.txt'))
  await job(ctx())
  assert.equal(await readFile(join(m.root, 'test', 'late.txt'), 'utf8'), '2')
})

test('NAS에서 NAS로: 구조와 날짜 유지, 같은 이름 처리, 옮기기, 바뀐 원본은 남김', async (t) => {
  const [a, b] = [await mockFor(t), await mockFor(t)]
  const { c } = await manager(t)
  const [ia, ib] = [await add(c, input(a)), await add(c, input(b, { name: '사무실' }))]
  const [from, to] = [() => c.provider(ia), () => c.provider(ib)]
  await mkdir(join(a.root, 'test', '여행', '1일차'), { recursive: true })
  await writeFile(join(a.root, 'test', '여행', 'a.txt'), 'A')
  await writeFile(join(a.root, 'test', '여행', '1일차', 'b.bin'), Buffer.alloc(3 << 20, 7))
  const items = async () => (await c.listAll(ia, '/test')).filter((i) => i.name === '여행')
  const tree = async (root: string) => (await readdir(root, { recursive: true })).map((n) => n.replaceAll('\\', '/')).sort()
  let last = 0
  await relayJob(from, await items(), to, '/test', 'error')({ signal: new AbortController().signal, progress: (d, n) => { last = d; assert.ok(d <= n) } })
  assert.equal(last, (3 << 20) + 1)
  assert.deepEqual(await tree(join(b.root, 'test')), ['여행', '여행/1일차', '여행/1일차/b.bin', '여행/a.txt'])
  assert.ok((await readFile(join(b.root, 'test', '여행', '1일차', 'b.bin'))).equals(Buffer.alloc(3 << 20, 7)))
  const [sa, sb] = [(await c.listAll(ia, '/test/여행')).find((i) => i.name === 'a.txt')!, (await c.listAll(ib, '/test/여행')).find((i) => i.name === 'a.txt')!]
  assert.equal(Math.round(sb.mtime / 1000), Math.round(sa.mtime / 1000))

  // 같은 이름: 오류, 건너뛰기(받지도 않는다), 둘 다 유지, 덮어쓰기
  await assert.rejects(relayJob(from, await items(), to, '/test', 'error')(ctx()), /이미 있습니다/)
  await writeFile(join(b.root, 'test', '여행', 'a.txt'), '상대 NAS의 수정본')
  const before = a.seen.urls.length
  await relayJob(from, await items(), to, '/test', 'skip')(ctx())
  assert.equal(await readFile(join(b.root, 'test', '여행', 'a.txt'), 'utf8'), '상대 NAS의 수정본')
  assert.ok(!a.seen.urls.slice(before).some((u) => /download/i.test(u)), '건너뛸 파일을 받았다')
  await relayJob(from, await items(), to, '/test', 'keep')(ctx())
  assert.equal(await readFile(join(b.root, 'test', '여행 (2)', 'a.txt'), 'utf8'), 'A')
  await relayJob(from, await items(), to, '/test', 'overwrite')(ctx())
  assert.equal(await readFile(join(b.root, 'test', '여행', 'a.txt'), 'utf8'), 'A')

  // 옮기기: 다 보낸 뒤 원본을 지운다. 건너뛴 파일은 원본도 남긴다
  await writeFile(join(a.root, 'test', 'm1.txt'), '1')
  await writeFile(join(a.root, 'test', 'm2.txt'), '2')
  await writeFile(join(b.root, 'test', 'm2.txt'), '상대에 먼저 있던 것')
  const two = (await c.listAll(ia, '/test')).filter((i) => i.name.startsWith('m'))
  await relayJob(from, two, to, '/test', 'skip', true)(ctx())
  assert.deepEqual((await readdir(join(a.root, 'test'))).filter((n) => n.startsWith('m')), ['m2.txt'])
  assert.equal(await readFile(join(b.root, 'test', 'm1.txt'), 'utf8'), '1')

  // 목록을 본 뒤 원본이 커지면 반쪽이나 다른 내용을 올리지 않고 실패한다
  await writeFile(join(a.root, 'test', 'grow.txt'), '짧음')
  const grow = (await c.listAll(ia, '/test')).filter((i) => i.name === 'grow.txt')
  await writeFile(join(a.root, 'test', 'grow.txt'), '그사이 길어진 내용')
  await assert.rejects(relayJob(from, grow, to, '/test', 'error')(ctx()))
  assert.ok(!(await readdir(join(b.root, 'test'))).includes('grow.txt'))
})

test('1만 개가 있는 폴더를 빠짐없이 불러온다', async (t) => {
  const m = await mockFor(t)
  const { c } = await manager(t)
  const id = await add(c, input(m))
  for (let i = 0; i < 10_000; i += 500) await Promise.all(Array.from({ length: 500 }, (_, k) => writeFile(join(m.root, 'photo', `${i + k}`), '')))
  assert.equal((await c.listAll(id, '/photo')).length, 10_000)
})

test('작업 목록: NAS마다 2개씩, 취소와 재시도', async () => {
  let running = 0, top = 0
  const jobs = new Jobs(() => {})
  const gates: (() => void)[] = []
  const run = ({ signal }: JobContext) => new Promise<void>((ok, no) => {
    top = Math.max(top, ++running)
    const end = (f: () => void) => () => { running--; f() }
    gates.push(end(ok))
    signal.addEventListener('abort', end(() => no(signal.reason)))
  })
  const ids = [1, 2, 3].map((n) => jobs.add('copy', 'a', `${n}`, run))
  assert.deepEqual(jobs.views().map((v) => v.status), ['running', 'running', 'queued'])
  jobs.cancel(ids[2]!)
  jobs.cancel(ids[0]!)
  await new Promise(setImmediate)
  assert.deepEqual(jobs.views().map((v) => v.status), ['canceled', 'running', 'canceled'])
  jobs.retry(ids[2]!)
  gates[1]!()
  gates[2]!()
  await new Promise(setImmediate)
  assert.deepEqual(jobs.views().map((v) => v.status), ['canceled', 'done', 'done'])
  assert.equal(top, 2)
})

test('이름 처리', () => {
  assert.equal(freeName('a.tar.gz', new Set(['a.tar.gz', 'a.tar (2).gz']), false), 'a.tar (3).gz')
  assert.equal(freeName('v1.0', new Set(['v1.0']), true), 'v1.0 (2)')
  assert.equal(localName('a:b?.txt', 'win32'), 'a_b_.txt')
  assert.equal(localName('..\\..\\x', 'win32'), '.._.._x')
  assert.equal(localName('con.txt', 'win32'), '_con.txt')
  assert.equal(localName('끝. ', 'win32'), '끝__')
  assert.equal(localName('..', 'darwin'), '_')
  assert.equal(localName('a:b', 'darwin'), 'a:b')
})

test('깨진 설정 파일은 지우지 않고 옆에 남긴다', async (t) => {
  const d = await dir(t)
  await writeFile(join(d, 'config.json'), '{깨짐')
  await manager(t, join(d, 'config.json'))
  assert.ok((await readdir(d)).some((n) => n.includes('broken')))
})

test('설정 파일이 깨지면 사본에서 되살리고, 지운 NAS는 사본에도 남지 않는다', async (t) => {
  const d = await dir(t)
  const file = join(d, 'config.json')
  const a = new Store(file)
  a.data.settings.compact = true
  a.data.connections = [{ id: 'a', name: '집', host: 'h', port: 1, account: 'x', save: true, remember: false, secret: '지울비밀' }, { id: 'b', name: '회사', host: 'h', port: 1, account: 'x', save: true, remember: false }]
  await a.save()
  a.data.connections.shift()
  await a.save()
  for (const n of await readdir(d)) assert.ok(!(await readFile(join(d, n), 'utf8')).includes('지울비밀'), n)
  await writeFile(file, '') // 전원이 나가 빈 파일이 된 경우
  const b = new Store(file)
  await b.load()
  assert.deepEqual([b.data.settings.compact, b.data.connections.map((c) => c.id)], [true, ['b']])
  // 종류가 다른 값과 이상한 항목은 버린다
  await writeFile(file, JSON.stringify({ settings: { favorites: null, compact: 'yes', view: 'tile', 없는것: 1 }, connections: [null, { id: '../x', host: 'h', account: 'x' }] }))
  const c = new Store(file)
  await c.load()
  assert.deepEqual([c.data.settings.favorites, c.data.settings.compact, c.data.settings.view, '없는것' in c.data.settings, c.data.connections], [[], false, 'tile', false, []])
})
