import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Connections, type Crypto } from '../src/main/connections.ts'
import { pack, read } from '../src/main/portable.ts'
import { Store } from '../src/main/store.ts'
import type { Target } from '../src/nas/http.ts'
import { first, resolve, type Deps } from '../src/nas/quickconnect.ts'
import { SynologyProvider } from '../src/nas/synology.ts'
import { addressText, fullAddress, parseAddress, quickConnect } from '../src/shared/address.ts'
import { startMock } from './mock-dsm.ts'

test('QuickConnect 주소의 여러 모양을 알아본다', () => {
  for (const t of ['mynas.quickconnect.to', 'https://MyNas.quickconnect.to/', 'http://QuickConnect.to/MyNas', 'quickconnect.to/mynas/#/x', 'https://mynas.kr3.quickconnect.to:443/webman']) assert.equal(quickConnect(t), 'mynas.quickconnect.to', t)
  assert.equal(quickConnect('mynas.quickconnect.cn'), 'mynas.quickconnect.cn')
  for (const t of ['mynas.synology.me', 'quickconnect.to', 'global.quickconnect.to', 'mynas.quickconnect.to.evil.com', 'evil.com/mynas.quickconnect.to', 'a@mynas.quickconnect.to']) assert.equal(quickConnect(t), undefined, t)
  assert.deepEqual(parseAddress('quickconnect', ' MyNas '), { host: 'mynas.quickconnect.to', port: 443 })
  for (const t of ['', 'my nas', '1.2.3.4', 'a/b']) assert.throws(() => parseAddress('quickconnect', t), t)
  const c = { protocol: 'quickconnect' as const, ...parseAddress('quickconnect', 'mynas') }
  assert.deepEqual([addressText(c), fullAddress(c)], ['mynas.quickconnect.to', 'mynas.quickconnect.to'])
  assert.equal(fullAddress({ protocol: 'http', host: 'nas.example.com', port: 5000 }), 'http://nas.example.com:5000')
  assert.equal(fullAddress({ protocol: 'https', host: 'a.synology.me', port: 5001 }), 'https://a.synology.me:5001')
})

const ID = '0123456'
const info = (o: object = {}) => ({ errno: 0, env: { control_host: 'krc1.quickconnect.to', relay_region: 'kr3' }, server: { serverID: ID, ddns: 'my.synology.me', fqdn: 'NULL' }, service: { port: 5001, ext_port: 15001 }, smartdns: { host: 'my.direct.quickconnect.to', lan: ['192-168-0-5.my.direct.quickconnect.to'] }, ...o })
function fake(replies: Record<string, unknown>, up: Record<string, string>) {
  const asked: string[] = []
  const pinged: string[] = []
  const deps: Deps = {
    async post(host, body) {
      const key = `${host} ${(body as { command: string }[])[0]!.command}`
      asked.push(key)
      if (!(key in replies)) throw new Error('끊김')
      return [replies[key]]
    },
    async ping(t) {
      const key = `${t.host}:${t.port}`
      pinged.push(key)
      if (!(key in up)) throw new Error('닿지 않음')
      return { body: { success: true, ezid: createHash('md5').update(up[key]!).digest('hex') }, cookies: ['r=1'] }
    },
  }
  return { deps, asked, pinged }
}

test('QuickConnect: 가까운 주소부터, 진짜 그 NAS만, 안 되면 릴레이', async () => {
  const first = { 'global.quickconnect.to get_server_info': info() }
  const lan = fake(first, { 'my.synology.me:15001': ID, '192-168-0-5.my.direct.quickconnect.to:5001': ID })
  assert.equal((await resolve('mynas.quickconnect.to', lan.deps)).host, '192-168-0-5.my.direct.quickconnect.to')
  assert.deepEqual(lan.asked.length, 1)
  // 같은 주소에 다른 NAS가 있으면 쓰지 않는다
  const other = fake(first, { 'my.synology.me:15001': ID, '192-168-0-5.my.direct.quickconnect.to:5001': '남의 NAS' })
  assert.deepEqual(await resolve('mynas.quickconnect.to', other.deps), { protocol: 'https', host: 'my.synology.me', port: 15001 })
  const relay = fake({ ...first, 'krc1.quickconnect.to request_tunnel': info() }, { 'mynas.kr3.quickconnect.to:443': ID })
  assert.deepEqual(await resolve('mynas.quickconnect.to', relay.deps), { protocol: 'https', host: 'mynas.kr3.quickconnect.to', port: 443, headers: { Origin: 'https://mynas.kr3.quickconnect.to', Referer: 'https://mynas.kr3.quickconnect.to', Cookie: 'r=1' } })
})

test('QuickConnect: 다른 지역 안내와 실패 이유, 이상한 답은 따라가지 않는다', async () => {
  const site = fake({ 'global.quickconnect.to get_server_info': { errno: 4, sites: ['evil.example.com', 'usc.quickconnect.to'] }, 'usc.quickconnect.to get_server_info': info() }, { 'my.synology.me:5001': ID })
  assert.equal((await resolve('mynas.quickconnect.to', site.deps)).port, 5001)
  assert.deepEqual(site.asked, ['global.quickconnect.to get_server_info', 'usc.quickconnect.to get_server_info'])
  await assert.rejects(resolve('mynas.quickconnect.to', fake({ 'global.quickconnect.to get_server_info': { errno: 4, suberrno: 1 } }, {}).deps), /ID를 찾을 수 없습니다/)
  await assert.rejects(resolve('mynas.quickconnect.to', fake({}, {}).deps), /인터넷 연결/)
  const bad = fake({ 'global.quickconnect.to get_server_info': info({ env: { control_host: 'evil.example.com', relay_region: 'x/../y' }, server: { serverID: ID, ddns: 'a/b@c', fqdn: 7 }, smartdns: { lan: ['x y', null] } }), 'global.quickconnect.to request_tunnel': { errno: 19 } }, {})
  await assert.rejects(resolve('mynas.quickconnect.to', bad.deps), /릴레이 서비스가 꺼져/)
  assert.deepEqual(bad.pinged, [])
})

const crypto: Crypto = { encrypt: async (s) => Buffer.from(s).toString('base64'), decrypt: async (s) => Buffer.from(s, 'base64').toString() }
async function manager(t: { after: (f: () => Promise<unknown>) => void }, quick?: (h: string) => Promise<Target>, reach?: (t: Target) => Promise<boolean>) {
  const d = await mkdtemp(join(tmpdir(), 'addr-'))
  const store = new Store(join(d, 'c.json'))
  await store.load()
  const c = new Connections(store, crypto, 'test', () => {}, () => {}, quick, reach)
  t.after(async () => { await c.closeAll(); await rm(d, { recursive: true, force: true }) })
  return { c, store }
}

test('QuickConnect NAS는 연결할 때마다 주소를 다시 찾고, 내보내도 그대로 남는다', async (t) => {
  const m = await startMock({ plain: true })
  t.after(() => m.stop())
  const asked: string[] = []
  const { c } = await manager(t, async (h) => { asked.push(h); return { protocol: 'http', host: m.host, port: m.port, headers: { Referer: 'https://r', Cookie: 'r=1' } } })
  const r = await c.connect({ name: '', protocol: 'quickconnect', host: 'mynas.quickconnect.to', port: 443, account: m.account, password: m.password, save: true, useOtp: false, remember: false })
  assert.ok(r.ok, JSON.stringify(r))
  await c.closeAll()
  await c.reconnect(r.id)
  assert.equal(c.views()[0]!.status, 'connected')
  assert.deepEqual(asked, ['mynas.quickconnect.to', 'mynas.quickconnect.to'])
  const back = await read(await pack(await c.exportList(false))).open()
  assert.deepEqual([back[0]!.protocol, back[0]!.host], ['quickconnect', 'mynas.quickconnect.to'])
})

test('릴레이의 쿠키와 로그인 쿠키를 함께 보낸다', async (t) => {
  const m = await startMock({ plain: true, quirk: 'cookie-only' })
  t.after(() => m.stop())
  await writeFile(join(m.root, 'photo', 'a.jpg'), 'x')
  const seen = new Set<string>()
  const px = http.createServer((q, r) => { seen.add((q.headers.cookie ?? '').replace(/id=.*/, 'id')); q.pipe(http.request({ host: m.host, port: m.port, method: q.method, path: q.url, headers: q.headers }, (x) => { r.writeHead(x.statusCode!, x.headers); x.pipe(r) })) })
  await new Promise<void>((ok) => px.listen(0, '127.0.0.1', ok))
  t.after(async () => { px.closeAllConnections(); px.close() })
  const nas = new SynologyProvider({ protocol: 'http', host: '127.0.0.1', port: (px.address() as AddressInfo).port, headers: { Cookie: 'r=1' } }, { account: m.account, password: m.password })
  await nas.connect()
  let n = 0
  for await (const c of (await nas.download('/photo/a.jpg')).body) n += (c as Buffer).length
  assert.equal(n, 1)
  assert.deepEqual([...seen].sort(), ['r=1', 'r=1; id'])
  await nas.close()
})

test('포트를 적지 않으면 웹 페이지가 아닌 DSM 쪽 포트를 고른다', async (t) => {
  const [dsm, closed] = [await startMock(), await startMock()]
  t.after(() => dsm.stop())
  await closed.stop()
  const { c } = await manager(t)
  const ask = (ports: number[], approve?: string) => c.connect({ name: '', protocol: 'https', host: dsm.host, port: ports[0]!, ports, account: dsm.account, password: dsm.password, save: true, useOtp: false, remember: false, approve })
  const cert = await ask([closed.port, dsm.port])
  assert.ok(!cert.ok && cert.reason === 'certificate', JSON.stringify(cert))
  assert.equal(dsm.seen.logins, 0) // 승인 전에는 로그인 정보를 보내지 않는다
  assert.ok((await ask([closed.port, dsm.port], cert.certificate.fingerprint)).ok)
  assert.equal(c.views()[0]!.port, dsm.port)
})

test('QuickConnect: 가까운 후보가 답이 없으면 오래 붙잡지 않고, 둘 다 닿으면 가까운 쪽을 고른다', async () => {
  const proof = createHash('md5').update(ID).digest('hex')
  const ok = { body: { success: true, ezid: proof }, cookies: [] }
  const hang = (signal: AbortSignal) => new Promise<never>((_, no) => signal.addEventListener('abort', () => no(new Error('멈춤'))))
  const list: Target[] = [{ protocol: 'https', host: 'lan', port: 1 }, { protocol: 'https', host: 'wan', port: 2 }]
  let at = Date.now()
  assert.equal((await first(list, proof, { ping: async (t, signal) => (t.host === 'lan' ? hang(signal) : ok) }, 6000, 200))?.host, 'wan')
  assert.ok(Date.now() - at < 1500, `${Date.now() - at}ms`)
  at = Date.now()
  assert.equal((await first(list, proof, { ping: async (t) => { if (t.host === 'lan') await new Promise((r) => setTimeout(r, 50)); return ok } }, 6000, 200))?.host, 'lan')
  assert.equal(await first(list, proof, { ping: async () => { throw new Error('없음') } }), undefined)
})

test('QuickConnect: 바로 닿은 주소를 기억해 다음에는 안내 서버에 묻지 않고, 닿지 않으면 다시 찾는다', async (t) => {
  const m = await startMock({ plain: true })
  t.after(() => m.stop())
  const asked: string[] = []
  let up = true
  const { c, store } = await manager(t, async (h) => { asked.push(h); return { protocol: 'http', host: m.host, port: m.port } }, async () => up)
  const r = await c.connect({ name: '', protocol: 'quickconnect', host: 'mynas.quickconnect.to', port: 443, account: m.account, password: m.password, save: true, useOtp: false, remember: false })
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(store.data.connections[0]!.quick, { host: m.host, port: m.port, protocol: 'http' })
  await c.closeAll()
  await c.reconnect(r.id)
  assert.equal(c.views()[0]!.status, 'connected')
  assert.equal(asked.length, 1)
  up = false
  await c.closeAll()
  await c.reconnect(r.id)
  assert.equal(c.views()[0]!.status, 'connected')
  assert.equal(asked.length, 2)
})

test('다시 연결할 때는 DSM의 API 목록을 다시 묻지 않는다', async (t) => {
  const m = await startMock({ plain: true })
  t.after(() => m.stop())
  const { c } = await manager(t)
  const r = await c.connect({ name: '', protocol: 'http', host: m.host, port: m.port, account: m.account, password: m.password, save: true, useOtp: false, remember: false })
  assert.ok(r.ok, JSON.stringify(r))
  const queries = () => m.seen.urls.filter((u) => u.includes('query.cgi')).length
  const before = queries()
  await c.closeAll()
  await c.reconnect(r.id)
  assert.equal(c.views()[0]!.status, 'connected')
  assert.equal(queries(), before)
})

test('끌 때 세션을 남겨 두고 다시 켜면 로그인 없이 바로 연결한다. 세션이 끝났으면 다시 로그인한다', async (t) => {
  const m = await startMock({ plain: true })
  t.after(() => m.stop())
  const { c, store } = await manager(t)
  const r = await c.connect({ name: '', protocol: 'http', host: m.host, port: m.port, account: m.account, password: m.password, save: true, useOtp: false, remember: false })
  assert.ok(r.ok, JSON.stringify(r))
  const logins = m.seen.logins
  const queries = () => m.seen.urls.filter((u) => u.includes('query.cgi')).length
  const asked = queries()
  // 남긴 세션은 암호화해 두고 한 번 쓰면 지운다
  await c.closeAll(true)
  assert.ok(store.data.connections[0]!.session && !JSON.stringify(store.data).includes('sid'))
  const a = new Connections(store, crypto, 'test', () => {}, () => {})
  t.after(() => a.closeAll())
  await a.startAll()
  assert.equal(a.views()[0]!.status, "connected", a.views()[0]!.error)
  assert.equal(m.seen.logins, logins)
  assert.equal(queries(), asked)
  assert.equal(a.timing(r.id).reused, true)
  assert.equal(store.data.connections[0]!.session, undefined)
  assert.ok((await a.listAll(r.id, '/')).length)
  // 로그아웃하지 않고 끄면 남기지 않는다. 다음에는 로그인한다
  await a.closeAll()
  const b = new Connections(store, crypto, 'test', () => {}, () => {})
  t.after(() => b.closeAll())
  await b.startAll()
  assert.equal(m.seen.logins, logins + 1)
  assert.equal(b.timing(r.id).reused, false)
  // NAS에서 세션이 끝났으면 로그인해서 이어 간다
  await b.closeAll(true)
  m.expireSessions()
  const d = new Connections(store, crypto, 'test', () => {}, () => {})
  t.after(() => d.closeAll())
  await d.startAll()
  assert.equal(d.views()[0]!.status, 'connected')
  assert.equal(m.seen.logins, logins + 2)
  assert.equal(d.timing(r.id).reused, false)
  assert.ok((await d.listAll(r.id, '/')).length)
})

test('켤 때 NAS에 닿지 않으면 끊김으로 두고, 잠시 뒤 저절로 다시 연결한다', async (t) => {
  const m = await startMock({ plain: true })
  const { c } = await manager(t)
  const r = await c.connect({ name: '', protocol: 'http', host: m.host, port: m.port, account: m.account, password: m.password, save: true, useOtp: false, remember: false })
  assert.ok(r.ok, JSON.stringify(r))
  // 앱을 다시 켠 것처럼 끄고, NAS도 꺼진 채로 시작한다
  await c.closeAll()
  await m.stop()
  c.retryDelays = [100]
  await c.startAll()
  assert.equal(c.views()[0]!.status, 'offline')
  const back = await startMock({ plain: true, port: m.port })
  t.after(() => back.stop())
  for (let i = 0; i < 100 && c.views()[0]!.status !== 'connected'; i++) await new Promise((ok) => setTimeout(ok, 50))
  assert.equal(c.views()[0]!.status, 'connected')
  // 지우면 더 시도하지 않는다
  await c.remove(r.id)
})
