import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pack, read, type Portable } from '../src/main/portable.ts'
import { discover, parse, query } from '../src/main/mdns.ts'
import { googleClient } from '../src/shared/cloud.ts'
import { space } from '../src/nas/types.ts'
import { date, isHidden, shownName, sorted } from '../src/renderer/format.ts'
import type { FileItem } from '../src/shared/api.ts'

const FP = Array(32).fill('AB').join(':')
const list: Portable[] = [
  { name: '집', protocol: 'https', host: 'fd00::1', port: 5001, account: 'me', save: true, useOtp: true, remember: true, color: 3, fingerprint: FP, password: '비밀 번호+1' },
  { name: '별장', protocol: 'http', host: '10.0.0.2', port: 5000, account: 'you', save: false, useOtp: false, remember: false },
]

test('암호 없이 내보내면 비밀번호와 승인한 인증서가 없다', async () => {
  const t = await pack(list)
  assert.ok(!t.includes('비밀') && !t.includes('AB:AB'))
  const f = read(t)
  assert.equal(f.locked, false)
  const { password: _p, fingerprint: _f, ...home } = list[0]!
  assert.deepEqual(await f.open(), [home, list[1]])
  // 손으로 넣은 비밀번호와 지문도 받지 않는다
  const forged = JSON.parse(t) as { connections: object[] }
  Object.assign(forged.connections[0]!, { password: 'x', fingerprint: FP })
  assert.deepEqual((await read(JSON.stringify(forged)).open())[0], home)
})

test('암호로 잠근 파일은 맞는 암호로만 열리고, 내용이 드러나지 않는다', async () => {
  const t = await pack(list, '파일 암호 1')
  assert.ok(!t.includes('fd00') && !t.includes('비밀'))
  const f = read(t)
  assert.ok(f.locked)
  await assert.rejects(f.open('다른 암호'), /암호가 맞지 않/)
  assert.deepEqual(await f.open('파일 암호 1'.normalize('NFD')), list)
  const broken = JSON.parse(t) as { locked: { data: string } }
  broken.locked.data = `AAAA${broken.locked.data.slice(4)}`
  await assert.rejects(read(JSON.stringify(broken)).open('파일 암호 1'), /손상/)
})

test('클라우드는 서비스와 앱 ID를 옮기고, 로그인 정보는 잠근 파일에만 넣는다', async () => {
  const cloud: Portable = { name: '내 Box', cloud: 'box', clientId: 'app-id', host: '', port: 0, account: 'me@example.com', save: true, remember: false, color: 2, refresh: 'refresh-token', clientSecret: 'client-secret' }
  const plain = await pack([cloud])
  assert.ok(!plain.includes('refresh-token') && !plain.includes('client-secret'))
  const { refresh: _r, clientSecret: _s, ...bare } = cloud
  assert.deepEqual(await read(plain).open(), [bare])
  assert.deepEqual(await read(await pack([cloud], '12345678')).open('12345678'), [cloud])
  for (const c of [{ cloud: 'icloud', clientId: 'x' }, { cloud: 'box' }]) {
    await assert.rejects(read(JSON.stringify({ app: 'nas-drive', format: 1, connections: [c] })).open())
  }
})

test('다른 파일이나 이상한 값은 받지 않는다', async () => {
  for (const t of ['', '[]', 'null', '{"app":"x"}', '{"app":"nas-drive","format":2}']) assert.throws(() => read(t), t)
  for (const c of [{}, { host: 'a/b', account: 'x', port: 1 }, { host: 'a', account: 'x', port: 99999 }, { host: 'a', port: 1 }, null]) {
    await assert.rejects(read(JSON.stringify({ app: 'nas-drive', format: 1, connections: [c] })).open())
  }
})

test('보기 옵션: 확장명, 숨김, 최근 날짜, 폴더 먼저', () => {
  const f = (name: string, isDir = false, mtime = 0): FileItem => ({ path: `/${name}`, name, isDir, size: 0, mtime })
  assert.deepEqual(['a.tar.gz', '.env', 'v1.2 계획서', '폴더.x'].map((n) => shownName(f(n, n === '폴더.x'), false)), ['a.tar', '.env', 'v1.2 계획서', '폴더.x'])
  assert.ok(isHidden('.git') && isHidden('@eaDir') && !isHidden('#recycle') && !isHidden('a.txt'))
  const now = new Date(2026, 2, 1, 9).getTime()
  assert.equal(date(new Date(2026, 2, 1, 8, 5).getTime(), true, now), '오늘 08:05')
  assert.equal(date(new Date(2026, 1, 28, 23, 0).getTime(), true, now), '어제 23:00')
  assert.equal(date(new Date(2026, 1, 27, 23, 0).getTime(), true, now), '2026-02-27 23:00')
  const l = [f('b'), f('c', true), f('a')]
  assert.deepEqual(sorted(l, 'name', false, true).map((i) => i.name), ['c', 'a', 'b'])
  assert.deepEqual(sorted(l, 'name', false, false).map((i) => i.name), ['a', 'b', 'c'])
})

test('Google에서 받은 클라이언트 JSON: 데스크톱 앱과 웹 클라이언트를 읽고, 다른 파일은 받지 않는다', () => {
  const id = '1234-abc.apps.googleusercontent.com'
  assert.deepEqual(googleClient(JSON.stringify({ installed: { client_id: id, client_secret: ' GOCSPX-x ', redirect_uris: ['http://localhost'] } })), { clientId: id, clientSecret: 'GOCSPX-x' })
  assert.deepEqual(googleClient(JSON.stringify({ web: { client_id: id, client_secret: 's' } })), { clientId: id, clientSecret: 's' })
  for (const t of ['', '{}', 'null', '[]', JSON.stringify({ installed: { client_id: 'x', client_secret: 's' } }), JSON.stringify({ installed: { client_id: id } }), JSON.stringify({ installed: { client_id: id, client_secret: 3 } })]) assert.equal(googleClient(t), undefined, t)
})

test('남은 공간은 말이 되는 숫자만 받는다', () => {
  assert.deepEqual(space('100', 40), { total: 100, free: 40 })
  assert.deepEqual(space(100, 140), { total: 100, free: 100 })
  for (const [a, b] of [[undefined, 1], [0, 0], [100, -1], ['x', 1], [100, NaN]]) assert.equal(space(a, b), undefined)
})

/** mDNS 답 패킷을 만든다. 이름은 압축하지 않고, SRV의 대상만 앞의 이름을 가리킨다 */
function answer(instance: string, txt: string[], port: number, ip: string, target = 'ds.local'): Buffer {
  const name = (s: string) => Buffer.concat([...s.split('.').map((l) => Buffer.concat([Buffer.from([Buffer.byteLength(l)]), Buffer.from(l)])), Buffer.from([0])])
  const rr = (n: Buffer, type: number, data: Buffer) => { const h = Buffer.alloc(10); h.writeUInt16BE(type, 0); h.writeUInt16BE(1, 2); h.writeUInt32BE(120, 4); h.writeUInt16BE(data.length, 8); return Buffer.concat([n, h, data]) }
  const head = Buffer.alloc(12)
  head.writeUInt16BE(0x8400, 2)
  head.writeUInt16BE(4, 6)
  const full = `${instance}._http._tcp.local`
  const t = Buffer.concat(txt.map((x) => Buffer.concat([Buffer.from([Buffer.byteLength(x)]), Buffer.from(x)])))
  const srv = Buffer.alloc(6)
  srv.writeUInt16BE(port, 4)
  return Buffer.concat([head, rr(name('_http._tcp.local'), 12, name(full)), rr(name(full), 16, t), rr(name(full), 33, Buffer.concat([srv, name(target)])), rr(name(target), 1, Buffer.from(ip.split('.').map(Number)))])
}

test('mDNS: Synology만 골라 DSM 포트와 모델을 읽고, 같은 NAS는 하나로, 망가진 패킷은 건너뛴다', () => {
  const q = query()
  assert.equal(q.readUInt16BE(4), 1)
  assert.equal(q.readUInt16BE(q.length - 2), 0x8001)
  const syno = answer('Disk Station', ['vendor=Synology', 'model=DS920+', 'admin_port=5000', 'secure_admin_port=5001', 'mac_address=00:11:32:aa:bb:cc'], 5000, '192.168.0.10')
  const printer = answer('Printer', ['vendor=HP'], 80, '192.168.0.20', 'hp.local')
  const loop = Buffer.concat([Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0]), Buffer.from([0xc0, 12])])
  const found = parse([{ data: syno, from: '192.168.0.10' }, { data: syno, from: '192.168.0.10' }, { data: printer, from: '192.168.0.20' }, { data: loop, from: '1.2.3.4' }, { data: Buffer.alloc(3), from: '1.2.3.4' }])
  assert.deepEqual(found, [{ name: 'Disk Station', host: '192.168.0.10', http: 5000, https: 5001, model: 'DS920+' }])
  // A 레코드가 없으면 답을 보낸 주소를 쓴다
  const noA = answer('NAS2', ['vendor=synology'], 5000, '10.0.0.9')
  assert.deepEqual(parse([{ data: noA.subarray(0, noA.length - 14), from: '10.0.0.9' }]).map((f) => [f.name, f.host, f.http]), [['NAS2', '10.0.0.9', 5000]])
})

test('mDNS: 답이 없으면 정해진 시간 뒤에 빈 목록으로 끝난다', async () => {
  const at = Date.now()
  assert.deepEqual(await discover(300), [])
  assert.ok(Date.now() - at < 2000)
})
