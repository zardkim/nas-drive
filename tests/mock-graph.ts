// 시험용 가짜 OneDrive: Microsoft 로그인(OAuth, PKCE)과 Graph의 파일 API를 폴더 하나로 흉내 낸다.
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, cp, mkdir, mkdtemp, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { pipeline } from 'node:stream/promises'

export type MockGraphOptions = {
  account?: string; clientId?: string; page?: number; port?: number
  /** 맨 위에 개인 중요 보관소와 공유받은 바로 가기를 둔다 */
  specials?: boolean
  /** 같은 서버에 붙일 다른 가짜 클라우드 (/google 등) */
  also?: { handle(req: IncomingMessage, res: ServerResponse): Promise<boolean>; setOrigin(origin: string): void; kind: string }[]
}
export type MockGraph = Awaited<ReturnType<typeof startGraph>>

const b64 = (s: string) => Buffer.from(s).toString('base64url')
const unb64 = (s: string) => Buffer.from(s, 'base64url').toString()

export async function startGraph(o: MockGraphOptions = {}) {
  const account = o.account ?? 'me@outlook.com'
  const clientId = o.clientId ?? '00000000-0000-0000-0000-000000000001'
  const page = o.page ?? 200
  const base = await mkdtemp(join(tmpdir(), 'mock-graph-'))
  const root = join(base, 'drive')
  const parts = join(base, 'parts')
  await mkdir(root)
  await mkdir(parts)
  const codes = new Map<string, { challenge: string; redirect: string }>()
  const access = new Set<string>()
  const refresh = new Set<string>()
  const sessions = new Map<string, { path: string; got: number; mtime?: string }>()
  const seen = { requests: 0, logins: 0, refreshes: 0, chunks: [] as number[], tokenOnUpload: 0, denied: false }
  let origin = ''

  const disk = (p: string) => join(root, ...p.split('/').filter(Boolean))
  const issue = () => {
    const a = randomBytes(12).toString('hex')
    const r = randomBytes(12).toString('hex')
    access.add(a)
    refresh.add(r)
    return { access_token: a, refresh_token: r, expires_in: 3600, token_type: 'Bearer' }
  }
  const item = async (p: string) => {
    const s = await stat(disk(p))
    const iso = s.mtime.toISOString()
    return { id: b64(p), name: posix.basename(p) || 'root', size: s.isDirectory() ? 0 : s.size, ...(s.isDirectory() ? { folder: { childCount: (await readdir(disk(p))).length } } : { file: {} }), fileSystemInfo: { lastModifiedDateTime: iso }, lastModifiedDateTime: iso }
  }
  const has = (p: string) => stat(disk(p)).then(() => true, () => false)
  const send = (res: ServerResponse, status: number, x?: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { ...(x === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers })
    res.end(x === undefined ? undefined : JSON.stringify(x))
  }
  const fail = (res: ServerResponse, status: number, code: string) => send(res, status, { error: { code, message: code } })
  const read = async (req: IncomingMessage) => { const b: Buffer[] = []; for await (const c of req) b.push(c as Buffer); return Buffer.concat(b) }
  const json = async (req: IncomingMessage) => JSON.parse((await read(req)).toString() || '{}') as Record<string, any>

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    for (const x of o.also ?? []) if (await x.handle(req, res)) return
    seen.requests++
    const u = new URL(req.url ?? '/', origin)
    const method = req.method ?? 'GET'

    // ---- 로그인 ----
    if (u.pathname === '/authorize') {
      const redirect = u.searchParams.get('redirect_uri') ?? ''
      const back = new URL(redirect)
      back.searchParams.set('state', u.searchParams.get('state') ?? '')
      if (seen.denied) back.searchParams.set('error', 'access_denied')
      else if (u.searchParams.get('client_id') !== clientId) back.searchParams.set('error', 'unauthorized_client')
      else if (u.searchParams.get('code_challenge_method') !== 'S256') back.searchParams.set('error', 'invalid_request')
      else {
        const code = randomBytes(8).toString('hex')
        codes.set(code, { challenge: u.searchParams.get('code_challenge') ?? '', redirect })
        back.searchParams.set('code', code)
      }
      return send(res, 302, undefined, { Location: back.href })
    }
    if (u.pathname === '/token' && method === 'POST') {
      const f = new URLSearchParams((await read(req)).toString())
      if (f.get('client_id') !== clientId) return send(res, 400, { error: 'invalid_client' })
      if (f.get('grant_type') === 'authorization_code') {
        const c = codes.get(f.get('code') ?? '')
        codes.delete(f.get('code') ?? '')
        const ok = c && c.redirect === f.get('redirect_uri') && createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') === c.challenge
        if (!ok) return send(res, 400, { error: 'invalid_grant' })
        seen.logins++
        return send(res, 200, issue())
      }
      const r = f.get('refresh_token') ?? ''
      if (!refresh.delete(r)) return send(res, 400, { error: 'invalid_grant' })
      seen.refreshes++
      return send(res, 200, issue()) // Microsoft처럼 refresh 토큰도 바꿔 준다
    }

    // ---- 토큰 없이 쓰는 주소 ----
    const dl = /^\/dl\/([\w-]+)$/.exec(u.pathname)
    if (dl) {
      const file = disk(unb64(dl[1]!))
      const size = (await stat(file)).size
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
      const from = m ? Number(m[1]) : 0
      const to = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      if (m && from >= size) return send(res, 416)
      res.writeHead(m ? 206 : 200, { 'Content-Length': size ? to - from + 1 : 0, ...(m ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) })
      return size ? void (await pipeline(createReadStream(file, { start: from, end: to }), res)) : void res.end()
    }
    if (u.pathname.startsWith('/monitor/')) return send(res, 200, { status: unb64(u.pathname.slice(9)) })
    const up = /^\/upload\/(\w+)$/.exec(u.pathname)
    if (up) {
      const s = sessions.get(up[1]!)
      if (!s) return fail(res, 404, 'itemNotFound')
      if (req.headers.authorization) { seen.tokenOnUpload++; return fail(res, 401, 'unauthenticated') }
      const part = join(parts, up[1]!)
      if (method === 'DELETE') { sessions.delete(up[1]!); await rm(part, { force: true }); return send(res, 204) }
      const r = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(req.headers['content-range'] ?? '')
      const body = await read(req)
      if (!r || Number(r[1]) !== s.got || Number(r[2]) - Number(r[1]) + 1 !== body.length) return fail(res, 416, 'invalidRange')
      const total = Number(r[3])
      if (Number(r[2]) + 1 < total && body.length % (320 * 1024)) return fail(res, 400, 'invalidChunkSize')
      seen.chunks.push(body.length)
      await appendFile(part, body)
      s.got += body.length
      if (s.got < total) return send(res, 202, { nextExpectedRanges: [`${s.got}-`] })
      sessions.delete(up[1]!)
      await rename(part, disk(s.path))
      if (s.mtime) await utimes(disk(s.path), new Date(), new Date(s.mtime))
      return send(res, 201, await item(s.path))
    }

    // ---- Graph ----
    const token = /^Bearer (\w+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (!token || !access.has(token)) return fail(res, 401, 'InvalidAuthenticationToken')
    if (u.pathname === '/v1.0/me') return send(res, 200, { userPrincipalName: account, displayName: '나' })
    if (u.pathname === '/v1.0/me/drive') return send(res, 200, { id: 'drive1', quota: { total: 5368709120, used: 1073741824, remaining: 4294967296 } })
    const m = /^\/v1\.0\/me\/drive\/root(?::([^:]*):)?(\/[\w/]+)?$/.exec(u.pathname)
    if (!m) return fail(res, 400, 'invalidRequest')
    const path = m[1] ? m[1].split('/').map(decodeURIComponent).join('/') : '/'
    const op = m[2] ?? ''
    const exists = await has(path)
    if (!exists && !(op === '/content' && method === 'PUT') && op !== '/createUploadSession') return fail(res, 404, 'itemNotFound')

    if (op === '' && method === 'GET') return send(res, 200, await item(path))
    if (op === '/children' && method === 'GET') {
      const names = (await readdir(disk(path))).sort()
      const skip = Number(u.searchParams.get('skip') ?? 0)
      const value: object[] = await Promise.all(names.slice(skip, skip + page).map((n) => item(posix.join(path, n))))
      if (o.specials && path === '/' && !skip) value.push(
        { id: 'vault', name: 'Personal Vault', specialFolder: { name: 'vault' } },
        { id: 'shared', name: '받은 폴더', remoteItem: { id: 'x!1', folder: { childCount: 1 }, parentReference: { driveId: 'other' } } },
      )
      const next = skip + page < names.length ? `${origin}${u.pathname}?skip=${skip + page}` : undefined
      return send(res, 200, { value, ...(next ? { '@odata.nextLink': next } : {}) })
    }
    if (op === '/children' && method === 'POST') {
      const b = await json(req)
      const at = posix.join(path, String(b.name))
      if (await has(at)) return fail(res, 409, 'nameAlreadyExists')
      await mkdir(disk(at))
      return send(res, 201, await item(at))
    }
    if (op === '' && method === 'PATCH') {
      const b = await json(req)
      let at = path
      if (b.parentReference || b.name) {
        const dir = b.parentReference ? unb64(String(b.parentReference.id)) : posix.dirname(path)
        at = posix.join(dir, b.name ? String(b.name) : posix.basename(path))
        if (at.toLowerCase() !== path.toLowerCase() && (await has(at))) return fail(res, 409, 'nameAlreadyExists')
        await rename(disk(path), disk(at))
      }
      if (b.fileSystemInfo?.lastModifiedDateTime) await utimes(disk(at), new Date(), new Date(String(b.fileSystemInfo.lastModifiedDateTime)))
      return send(res, 200, await item(at))
    }
    if (op === '' && method === 'DELETE') { await rm(disk(path), { recursive: true }); return send(res, 204) }
    if (op === '/copy' && method === 'POST') {
      const b = await json(req)
      const at = posix.join(unb64(String(b.parentReference?.id)), posix.basename(path))
      const done = (await has(at)) ? 'failed' : 'completed'
      if (done === 'completed') await cp(disk(path), disk(at), { recursive: true, preserveTimestamps: true })
      return send(res, 202, undefined, { Location: `${origin}/monitor/${b64(done)}` })
    }
    if (op === '/content' && method === 'PUT') {
      if (!(await has(posix.dirname(path)))) return fail(res, 404, 'itemNotFound')
      if (exists && u.searchParams.get('@microsoft.graph.conflictBehavior') !== 'replace') { await read(req); return fail(res, 409, 'nameAlreadyExists') }
      await writeFile(disk(path), await read(req))
      return send(res, 201, await item(path))
    }
    if (op === '/content' && method === 'GET') return send(res, 302, undefined, { Location: `${origin}/dl/${b64(path)}` })
    if (op === '/createUploadSession' && method === 'POST') {
      const b = await json(req)
      if (!(await has(posix.dirname(path)))) return fail(res, 404, 'itemNotFound')
      if (exists && b.item?.['@microsoft.graph.conflictBehavior'] !== 'replace') return fail(res, 409, 'nameAlreadyExists')
      const sid = randomBytes(8).toString('hex')
      sessions.set(sid, { path, got: 0, mtime: b.item?.fileSystemInfo?.lastModifiedDateTime })
      return send(res, 200, { uploadUrl: `${origin}/upload/${sid}` })
    }
    return fail(res, 404, 'itemNotFound')
  }

  const server = createServer((req, res) => void handle(req, res).catch((e) => { if (!res.headersSent) fail(res, 500, String(e)); else res.destroy() }))
  await new Promise<void>((ok) => server.listen(o.port ?? 0, '127.0.0.1', ok))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  for (const x of o.also ?? []) x.setOrigin(`${origin}/${x.kind}`)
  return {
    origin, root, account, clientId, seen,
    /** 받은 access 토큰을 모두 만료시킨다 */
    expire: () => access.clear(),
    /** 다음 로그인에서 사용자가 거절한다 */
    deny: (on: boolean) => { seen.denied = on },
    async stop() {
      server.closeAllConnections()
      await new Promise<void>((ok) => server.close(() => ok()))
      await rm(base, { recursive: true, force: true })
    },
  }
}
