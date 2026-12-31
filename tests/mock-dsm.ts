// 시험용 가짜 DSM. 임시 폴더를 공유 폴더로 보여 준다. 공식 명세의 요청 형식을 엄격하게 검사한다.
// 실제 DSM의 동작을 증명하지는 않는다 (그건 tools/probe.ts로 확인한다).
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, readFileSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, utimes } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { replace } from '../src/nas/replace.ts'

/** 실제 NAS와 프록시에서 있을 수 있는 다른 응답. 폴더 목록은 되는데 파일만 못 읽는 경우다 */
export type Quirk = 'no-disposition' | 'block-get' | 'plain-plus' | 'cookie-only' | 'no-download'
export type MockOptions = { quirk?: Quirk; plain?: boolean; otp?: string; range?: boolean; slowTask?: boolean; keepAliveMs?: number; port?: number
  /** 요청마다 늦게 답한다(ms). login: 로그인만 더 늦게 답한다. 실제 NAS는 로그인에 시간이 걸린다 */
  delay?: number; loginMs?: number }
export type MockDsm = Awaited<ReturnType<typeof startMock>>

class Fail extends Error {
  code: number
  errors: { code: number }[] | undefined
  constructor(code: number, detail?: number) {
    super(String(code))
    this.code = code
    this.errors = detail === undefined ? undefined : [{ code: detail }]
  }
}

const APIS: Record<string, [string, number, number]> = {
  'SYNO.API.Auth': ['entry.cgi', 1, 7],
  'SYNO.FileStation.List': ['entry.cgi', 1, 2],
  'SYNO.FileStation.CreateFolder': ['entry.cgi', 1, 2],
  'SYNO.FileStation.Rename': ['entry.cgi', 1, 2],
  'SYNO.FileStation.Delete': ['entry.cgi', 1, 2],
  'SYNO.FileStation.CopyMove': ['entry.cgi', 1, 3],
  'SYNO.FileStation.Upload': ['entry.cgi', 2, 3],
  'SYNO.FileStation.Download': ['entry.cgi', 1, 2],
  'SYNO.FileStation.Thumb': ['entry.cgi', 1, 3],
}

// Windows에 저장할 수 없는 글자는 다른 글자로 바꿔 둔다. NAS에서는 쓸 수 있는 이름이다
const win = process.platform === 'win32'
const enc = (n: string) => (win ? n.replace(/[<>:"|?*\\]/g, (c) => String.fromCharCode(0xf000 + c.charCodeAt(0))) : n)
const dec = (n: string) => (win ? n.replace(/[\uf000-\uf07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xf000)) : n)

export async function startMock(o: MockOptions = {}) {
  const base = await mkdtemp(join(tmpdir(), 'mock-dsm-'))
  const root = join(base, 'volume1')
  await mkdir(join(root, 'test'), { recursive: true })
  await mkdir(join(root, 'photo'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=mock-dsm',
    '-keyout', join(base, 'key.pem'), '-out', join(base, 'cert.pem')], { stdio: 'ignore' })

  const sids = new Set<string>()
  const devices = new Set<string>()
  const tasks = new Map<string, { finished: boolean; errors?: { code: number }[]; stopped: boolean }>()
  const seen = { requests: 0, urls: [] as string[], logins: 0, stops: 0, downloading: 0 }

  const real = (p: string) => {
    if (!p.startsWith('/') || posix.normalize(p) !== p) throw new Fail(418)
    return join(root, enc(p))
  }
  const must = (p: string) => {
    const r = real(p)
    if (!existsSync(r)) throw new Fail(408)
    return r
  }
  const item = async (p: string) => {
    const s = await stat(real(p))
    return { path: p, name: posix.basename(p), isdir: s.isDirectory(), additional: { size: s.size, time: { mtime: Math.floor(s.mtimeMs / 1000) } } }
  }
  const param = (q: URLSearchParams, k: string) => {
    const v = q.get(k)
    if (v === null) throw new Fail(101)
    try {
      return JSON.parse(v)
    } catch {
      throw new Fail(400)
    }
  }
  const session = (q: URLSearchParams) => {
    if (!sids.has(q.get('_sid') ?? '')) throw new Fail(119)
  }
  const start = (work: () => Promise<void>) => {
    const taskid = `FileStation_${randomBytes(6).toString('hex')}`
    const t: { finished: boolean; errors?: { code: number }[]; stopped: boolean } = { finished: false, stopped: false }
    tasks.set(taskid, t)
    if (!o.slowTask) work().catch((e) => (t.errors = [{ code: e instanceof Fail ? e.code : 401 }])).finally(() => (t.finished = true))
    return { taskid }
  }

  async function handle(q: URLSearchParams): Promise<unknown> {
    const api = q.get('api') ?? ''
    const info = APIS[api]
    if (api === 'SYNO.API.Info') return Object.fromEntries(Object.entries(APIS).map(([k, [path, minVersion, maxVersion]]) => [k, { path, minVersion, maxVersion }]))
    if (!info) throw new Fail(102)
    const v = Number(q.get('version'))
    if (!(v >= info[1] && v <= info[2])) throw new Fail(104)
    const method = q.get('method')
    if (api === 'SYNO.API.Auth') {
      if (method === 'logout') return void sids.delete(q.get('_sid') ?? '')
      seen.logins++
      if (o.loginMs) await new Promise((ok) => setTimeout(ok, o.loginMs))
      if (q.get('account') !== 'tester' || q.get('passwd') !== 'p&ss 한글+1') throw new Fail(400)
      let did: string | undefined
      if (o.otp && !devices.has(q.get('device_id') ?? '')) {
        const otp = q.get('otp_code')
        if (!otp) throw new Fail(403)
        if (otp !== o.otp) throw new Fail(404)
        if (q.get('enable_device_token') === 'yes') devices.add((did = randomBytes(16).toString('base64url')))
      }
      const sid = randomBytes(16).toString('base64url')
      sids.add(sid)
      return { sid, ...(did ? { device_id: did } : {}) }
    }
    session(q)
    switch (`${api.split('.').pop()}.${method}`) {
      case 'List.list_share': {
        const volume = param(q, 'additional').includes('volume_status')
        const shares = await Promise.all((await readdir(root)).map(dec).sort().map(async (n) => {
          const s = await item(`/${n}`)
          return volume ? { ...s, additional: { ...s.additional, volume_status: { totalspace: 4e12, freespace: 1e12, readonly: false } } } : s
        }))
        return { total: shares.length, offset: 0, shares }
      }
      case 'List.list': {
        const dir = param(q, 'folder_path')
        const names = (await readdir(must(dir))).map(dec).sort()
        const from = param(q, 'offset'), limit = param(q, 'limit')
        return { total: names.length, offset: from, files: await Promise.all(names.slice(from, limit ? from + limit : undefined).map((n) => item(posix.join(dir, n)))) }
      }
      case 'List.getinfo':
        return { files: await Promise.all(param(q, 'path').map((p: string) => (existsSync(real(p)) ? item(p) : { path: p, code: 408 }))) }
      case 'CreateFolder.create': {
        const p = posix.join(param(q, 'folder_path')[0], param(q, 'name')[0])
        must(posix.dirname(p))
        if (existsSync(real(p))) throw new Fail(1100, 414)
        await mkdir(real(p))
        return { folders: [await item(p)] }
      }
      case 'Rename.rename': {
        const from = param(q, 'path')[0]
        const to = posix.join(posix.dirname(from), param(q, 'name')[0])
        if (!existsSync(real(from))) throw new Fail(1200, 408)
        if (existsSync(real(to))) throw new Fail(1200, 414)
        await rename(real(from), real(to))
        return { files: [await item(to)] }
      }
      case 'Delete.start':
        return start(async () => {
          for (const p of param(q, 'path')) await rm(must(p), { recursive: true })
        })
      case 'CopyMove.start':
        return start(async () => {
          const dest = param(q, 'dest_folder_path')
          for (const p of param(q, 'path')) {
            const to = real(posix.join(dest, posix.basename(p)))
            if (existsSync(to)) {
              if (!q.has('overwrite')) throw new Fail(1003)
              if (!param(q, 'overwrite')) continue
            }
            if (param(q, 'remove_src')) await rename(must(p), to)
            else await cp(must(p), to, { recursive: true, preserveTimestamps: true })
          }
        })
      case 'Delete.status':
      case 'CopyMove.status': {
        const t = tasks.get(param(q, 'taskid'))
        if (!t) throw new Fail(599)
        return { finished: t.finished, progress: t.finished ? 1 : 0, processed_num: 1, processed_size: 1, total: t.finished ? 1 : -1, ...(t.errors ? { errors: t.errors } : {}) }
      }
      case 'Delete.stop':
      case 'CopyMove.stop':
        seen.stops++
        tasks.get(param(q, 'taskid'))!.stopped = true
        return {}
    }
    throw new Fail(103)
  }

  async function upload(req: IncomingMessage, q: URLSearchParams): Promise<void> {
    session(q)
    const total = Number(req.headers['content-length'])
    if (!total || req.headers['transfer-encoding']) throw new Fail(1800)
    const boundary = /boundary=(\S+)/.exec(req.headers['content-type'] ?? '')?.[1]
    if (!boundary) throw new Fail(101)
    const it = req.iterator({ destroyOnReturn: false })
    let head = Buffer.alloc(0)
    let at = -1
    let mark = -1
    while (at < 0) {
      const n = await it.next()
      if (n.done) throw new Fail(1802)
      head = Buffer.concat([head, n.value])
      mark = head.indexOf('filename="')
      if (mark >= 0) at = head.indexOf('\r\n\r\n', mark)
    }
    const text = head.subarray(0, at).toString('utf8')
    const field = (k: string) => new RegExp(`name="${k}"\\r\\n\\r\\n([^\\r]*)\\r\\n`).exec(text)?.[1]
    const name = /filename="([^"]*)"/.exec(text)![1]!.replaceAll('%22', '"')
    const dir = field('path') ?? ''
    const to = join(must(dir), enc(name))
    const overwrite = field('overwrite')
    const skip = existsSync(to) && overwrite === 'false'
    if (existsSync(to) && overwrite === undefined) throw new Fail(1805)
    let left = total - (at + 4) - Buffer.byteLength(`\r\n--${boundary}--\r\n`)
    const rest = head.subarray(at + 4)
    async function* file() {
      for (let chunk: Buffer | undefined = rest; chunk; ) {
        const part = chunk.subarray(0, left)
        left -= part.length
        if (part.length) yield part
        const n = await it.next()
        chunk = n.done ? undefined : n.value
      }
    }
    const tmp = join(base, randomBytes(6).toString('hex'))
    await pipeline(file(), createWriteStream(tmp))
    if (left !== 0) throw new Fail(1800)
    if (skip) return
    await replace(tmp, to)
    const mtime = field('mtime')
    if (mtime) await utimes(to, Number(mtime) / 1000, Number(mtime) / 1000)
  }

  async function download(req: IncomingMessage, res: ServerResponse, q: URLSearchParams): Promise<void> {
    const cookie = /(?:^|; )id=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
    if (cookie && !q.has('_sid')) q.set('_sid', cookie)
    session(q)
    if (o.quirk === 'block-get' && req.method === 'GET') return void res.writeHead(403, { 'Content-Type': 'text/html' }).end('<html>Forbidden</html>')
    if (o.quirk === 'no-download') return void res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html>안내</html>')
    if (o.quirk === 'cookie-only' && !cookie) throw new Fail(105)
    if (o.quirk === 'plain-plus' && req.url!.includes('+')) throw new Fail(408)
    const p = param(q, 'path')[0]
    const file = must(p)
    const { size } = await stat(file)
    const m = o.range === false ? null : /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
    const from = m ? Number(m[1]) : 0
    const to = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    res.writeHead(m ? 206 : 200, {
      'Content-Type': o.quirk === 'no-disposition' ? (/\.json$/.test(p) ? 'application/json' : /\.txt$/.test(p) ? 'text/plain' : 'image/jpeg') : 'application/octet-stream', 'Content-Length': size ? to - from + 1 : 0, ...(o.quirk === 'no-disposition' ? {} : { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(posix.basename(p))}` }),
      ...(m ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}),
    })
    seen.downloading++
    try {
      await pipeline(size ? createReadStream(file, { start: from, end: to }) : [], res)
    } finally {
      seen.downloading--
    }
  }

  const answerAll = async (req: IncomingMessage, res: ServerResponse) => {
    seen.requests++
    seen.urls.push(req.url ?? '')
    if (o.delay) await new Promise((ok) => setTimeout(ok, o.delay))
    const answer = (x: unknown) => res.headersSent ? res.destroy() : res.end(JSON.stringify(x))
    try {
      const q = new URL(req.url ?? '/', 'https://x').searchParams
      if (q.get('api') === 'SYNO.FileStation.Upload') {
        await upload(req, q)
        return answer({ success: true })
      }
      let body = ''
      for await (const c of req.setEncoding('utf8')) body += c
      new URLSearchParams(body).forEach((v, k) => q.set(k, v))
      if (q.get('api') === 'SYNO.FileStation.Download') return await download(req, res, q)
      if (q.get('api') === 'SYNO.FileStation.Thumb') {
        session(q)
        if (!/\.(jpe?g|heic)$/i.test(must(param(q, 'path')))) throw new Fail(400)
        // 진짜 JPEG면 그 그림을, 시험용으로 만든 가짜 파일이면 정해 둔 그림을 준다
        const own = await readFile(must(param(q, 'path')))
        return void res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(own.length > 1000 && own.readUInt16BE(0) === 0xffd8 ? own : await readFile(join(import.meta.dirname, 'e2e', 'fixtures', '사진.jpg')))
      }
      answer({ success: true, data: await handle(q) })
    } catch (e) {
      // 받는 쪽이 끊은 것은 정상이다. 그 밖의 오류는 시험이 실패했을 때 원인이 보이게 남긴다
      if (!(e instanceof Fail) && !/PREMATURE_CLOSE|ECONNRESET|ABORT/.test(String((e as NodeJS.ErrnoException).code))) console.error('가짜 NAS 오류:', e)
      const f = e instanceof Fail ? e : new Fail(100)
      answer({ success: false, error: { code: f.code, ...(f.errors ? { errors: f.errors } : {}) } })
      req.resume()
    }
  }
  const server = o.plain ? http.createServer(answerAll) : https.createServer({ key: readFileSync(join(base, 'key.pem')), cert: readFileSync(join(base, 'cert.pem')) }, answerAll)
  if (o.keepAliveMs) Object.assign(server, { keepAliveTimeout: o.keepAliveMs, keepAliveTimeoutBuffer: 0 })
  await new Promise<void>((ok) => server.listen(o.port ?? 0, '127.0.0.1', ok))

  return {
    host: '127.0.0.1', port: (server.address() as AddressInfo).port, root, seen, tasks,
    account: 'tester', password: 'p&ss 한글+1',
    expireSessions: () => sids.clear(),
    async stop() {
      server.closeAllConnections()
      await new Promise((ok) => server.close(ok))
      await rm(base, { recursive: true, force: true })
    },
  }
}

// node tests/mock-dsm.ts <포트> [연결 유지 ms] : 따로 띄워 쓸 때
if (import.meta.main) {
  const m = await startMock({ port: Number(process.argv[2] ?? 5001), keepAliveMs: Number(process.argv[3] ?? 0), otp: '123456' })
  console.log(`ready ${m.port}`)
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void m.stop().then(() => process.exit(0)))
}
