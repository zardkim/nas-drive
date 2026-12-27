import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { test, type TestContext } from 'node:test'
import { CertificateError, inspectCertificate } from '../src/nas/http.ts'
import { SynologyError, SynologyProvider, type Credentials } from '../src/nas/synology.ts'
import type { UploadSource } from '../src/nas/types.ts'
import { startMock, type MockOptions } from './mock-dsm.ts'

const src = (b: Buffer, mtime?: number): UploadSource => ({ size: b.length, mtime, open: () => Readable.from(b.length ? [b] : []) })
const code = (n: number) => (e: unknown) => e instanceof SynologyError && e.code === n

async function setup(t: TestContext, o: MockOptions = {}, cred: Partial<Credentials> = {}) {
  const mock = await startMock(o)
  const { fingerprint, trusted } = await inspectCertificate(mock)
  assert.equal(trusted, false)
  const make = (c: Partial<Credentials> = {}) => {
    const p = new SynologyProvider({ host: mock.host, port: mock.port, fingerprint }, { account: mock.account, password: mock.password, ...cred, ...c })
    t.after(() => p.close())
    return p
  }
  t.after(() => mock.stop())
  return { mock, make, nas: make() }
}

test('승인하지 않은 인증서에는 요청을 보내지 않는다', async (t) => {
  const { mock } = await setup(t)
  const cred = { account: mock.account, password: mock.password }
  const other = new SynologyProvider({ host: mock.host, port: mock.port, fingerprint: 'AA:BB' }, cred)
  await assert.rejects(other.connect(), CertificateError)
  const none = new SynologyProvider({ host: mock.host, port: mock.port }, cred)
  await assert.rejects(none.connect(), /self-signed/)
  assert.equal(mock.seen.requests, 0)
})

test('비밀번호는 주소에 들어가지 않고, 틀리면 이유를 알려 준다', async (t) => {
  const { mock, make, nas } = await setup(t)
  await nas.connect()
  assert.ok(mock.seen.urls.every((u) => !/passwd|account/.test(u)))
  await assert.rejects(make({ password: 'x' }).connect(), code(400))
})

test('OTP로 로그인하면 다음부터 기기 값으로 OTP를 생략한다', async (t) => {
  const { make } = await setup(t, { otp: '123456' }, { deviceName: 'test' })
  await assert.rejects(make().connect(), code(403))
  await assert.rejects(make({ otp: '000000' }).connect(), code(404))
  const first = make({ otp: '123456' })
  await first.connect()
  assert.ok(first.deviceId)
  await make({ deviceId: first.deviceId }).connect()
})

test('파일 작업: 올리기, 목록, 이름 변경, 복사, 이동, 내려받기, 삭제', async (t) => {
  const { nas } = await setup(t)
  await nas.connect()
  assert.deepEqual((await nas.list('/')).items.map((i) => i.path), ['/photo', '/test'])
  await nas.mkdir('/test', '한글 폴더')
  const dir = '/test/한글 폴더'
  const data = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251))
  const mtime = Date.UTC(2026, 0, 2, 3, 4, 5)
  const seen: number[] = []
  // NFD로 준 이름은 NFC로 저장된다
  await nas.upload(dir, '견적 & "최종".bin'.normalize('NFD'), src(data, mtime), 'error', { onProgress: (n) => seen.push(n) })
  assert.equal(seen.at(-1), data.length)
  const [f] = (await nas.list(dir)).items
  assert.deepEqual(f, { path: `${dir}/견적 & "최종".bin`, name: '견적 & "최종".bin', isDir: false, size: data.length, mtime })
  await nas.rename(f!.path, 'a.bin')
  await nas.mkdir(dir, 'sub')
  await nas.copyMove([`${dir}/a.bin`], `${dir}/sub`, false, 'error')
  await assert.rejects(nas.copyMove([`${dir}/a.bin`], `${dir}/sub`, false, 'error'), code(1003))
  await nas.copyMove([`${dir}/a.bin`], `${dir}/sub`, true, 'overwrite')
  await assert.rejects(nas.stat(`${dir}/a.bin`), code(408))
  const d = await nas.download(`${dir}/sub/a.bin`)
  assert.equal(d.size, data.length)
  assert.ok((await buffer(d.body)).equals(data))
  const part = await nas.download(`${dir}/sub/a.bin`, {}, { start: 100, end: 199 })
  assert.equal(part.partial, true)
  assert.ok((await buffer(part.body)).equals(data.subarray(100, 200)))
  await nas.remove([dir])
  assert.equal((await nas.list('/test')).total, 0)
})

test('같은 이름: 오류, 건너뛰기, 덮어쓰기', async (t) => {
  const { mock, nas } = await setup(t)
  await nas.connect()
  const file = join(mock.root, 'test', 'x.txt')
  await nas.upload('/test', 'x.txt', src(Buffer.from('1')), 'error')
  await assert.rejects(nas.upload('/test', 'x.txt', src(Buffer.from('2')), 'error'), code(1805))
  await nas.upload('/test', 'x.txt', src(Buffer.from('2')), 'skip')
  assert.equal(await readFile(file, 'utf8'), '1')
  await nas.upload('/test', 'x.txt', src(Buffer.from('3')), 'overwrite')
  assert.equal(await readFile(file, 'utf8'), '3')
  await nas.upload('/test', 'empty.txt', src(Buffer.alloc(0)), 'error')
  assert.equal((await nas.stat('/test/empty.txt')).size, 0)
})

test('알린 크기와 다른 파일은 올리지 않는다', async (t) => {
  const { nas } = await setup(t)
  await nas.connect()
  for (const size of [3, 7]) {
    await assert.rejects(nas.upload('/test', 'bad.bin', { size, open: () => Readable.from([Buffer.from('12345')]) }, 'error'), /크기가 바뀌었습니다/)
  }
  assert.equal((await nas.list('/test')).total, 0)
})

test('세션이 끝나면 한 번만 다시 로그인하고 하던 일을 마친다', async (t) => {
  const { mock, nas } = await setup(t)
  await nas.connect()
  mock.expireSessions()
  await Promise.all([nas.list('/'), nas.list('/test'), nas.upload('/test', 'a.txt', src(Buffer.from('hi')), 'error')])
  assert.equal(mock.seen.logins, 2)
  assert.equal((await nas.stat('/test/a.txt')).size, 2)
})

test('취소하면 NAS의 작업도 멈춘다', async (t) => {
  const { mock, nas } = await setup(t, { slowTask: true })
  await nas.connect()
  await writeFile(join(mock.root, 'test', 'a'), 'x')
  await assert.rejects(nas.remove(['/test/a'], { signal: AbortSignal.timeout(300) }))
  assert.equal(mock.seen.stops, 1)
})

test('경로로 해석될 이름은 보내지 않는다', async (t) => {
  const { nas } = await setup(t)
  await nas.connect()
  for (const n of ['', '..', 'a/b', 'a\nb']) await assert.rejects(nas.mkdir('/test', n), code(419))
})

test('나눠 불러오기', async (t) => {
  const { mock, nas } = await setup(t)
  await nas.connect()
  await Promise.all(Array.from({ length: 25 }, (_, i) => writeFile(join(mock.root, 'test', String(i).padStart(2, '0')), '')))
  const p = await nas.list('/test', { offset: 20, limit: 10 })
  assert.equal(p.total, 25)
  assert.deepEqual(p.items.map((i) => i.name), ['20', '21', '22', '23', '24'])
})

test('쉬던 연결을 NAS가 닫았어도 다음 요청과 업로드가 된다', async (t) => {
  // 서버는 다른 프로세스여야 한다: 여기를 멈춘 동안 서버가 연결을 닫는 상황을 만든다
  const child = spawn(process.execPath, [join(import.meta.dirname, 'mock-dsm.ts'), '0', '2000'], { stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(async () => {
    child.kill()
    await once(child, 'exit')
  })
  const port = Number(/ready (\d+)/.exec(String((await once(child.stdout, 'data'))[0]))![1])
  const target = { host: '127.0.0.1', port }
  const { fingerprint } = await inspectCertificate(target)
  const nas = new SynologyProvider({ ...target, fingerprint }, { account: 'tester', password: 'p&ss 한글+1', otp: '123456' })
  const freeze = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000)
  await nas.connect()
  freeze()
  await nas.list('/')
  freeze()
  const big = Buffer.alloc(4 << 20)
  await nas.upload('/test', 'a.bin', src(big), 'error')
  assert.equal((await nas.stat('/test/a.bin')).size, big.length)
  await nas.close()
})

test('공유 폴더가 있는 볼륨의 남은 공간을 읽는다. 맨 위는 볼륨이 여럿일 수 있어 묻지 않는다', async (t) => {
  const { nas, mock } = await setup(t)
  await nas.connect()
  const share = (await nas.list('/')).items[0]!.path
  assert.deepEqual(await nas.space(`${share}/아무 폴더`), { total: 4e12, free: 1e12 })
  assert.equal(await nas.space('/없는 공유'), undefined)
  const before = mock.seen.requests
  assert.equal(await nas.space('/'), undefined)
  assert.equal(mock.seen.requests, before)
})
