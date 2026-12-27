// 시험용 가짜 Dropbox, Google Drive, Box: 로그인(OAuth, PKCE)과 파일 API를 메모리 안의 폴더로 흉내 낸다.
// 각 서비스는 /dropbox, /google, /box 아래에 있다. 서버 하나에 함께 붙일 수도 있다.
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export type Kind = 'dropbox' | 'google' | 'box'
export type MockCloudOptions = { account?: string; clientId?: string; clientSecret?: string; page?: number; partSize?: number }
export type MockCloud = ReturnType<typeof mockCloud> & { origin: string; host: string; stop(): Promise<void> }

type Node = { id: string; name: string; parent: string | null; dir: boolean; data: Buffer<ArrayBufferLike>; mtime: number; trashed?: boolean; mime?: string }

const GDOC = 'application/vnd.google-apps.document'
const FOLDER = 'application/vnd.google-apps.folder'

/** 서비스 하나. handle이 요청을 처리했으면 true */
export function mockCloud(kind: Kind, o: MockCloudOptions = {}) {
  const account = o.account ?? `me@${kind}.test`
  const clientId = o.clientId ?? `${kind}-client-0001`
  const clientSecret = kind === 'dropbox' ? undefined : (o.clientSecret ?? `${kind}-secret`)
  const page = o.page ?? 200
  const rootId = kind === 'box' ? '0' : 'rootid'
  const nodes = new Map<string, Node>([[rootId, { id: rootId, name: '', parent: null, dir: true, data: Buffer.alloc(0), mtime: Date.now() }]])
  const codes = new Map<string, { challenge: string; redirect: string }>()
  const access = new Set<string>()
  const refresh = new Set<string>()
  const sessions = new Map<string, { parent?: string; name?: string; target?: string; size: number; parts: Buffer[]; mtime?: number; commit?: unknown }>()
  const seen = { logins: 0, refreshes: 0, chunks: [] as number[], extra: {} as Record<string, string>, denied: false }
  let n = 0
  let origin = ''
  const newId = () => `${kind[0]}${++n}`

  // ---- 메모리 속 폴더 ----
  const kids = (id: string) => [...nodes.values()].filter((x) => x.parent === id && !x.trashed).sort((a, b) => a.name.localeCompare(b.name))
  const named = (parent: string, name: string) => kids(parent).find((x) => x.name.toLowerCase() === name.toLowerCase())
  const byPath = (path: string) => {
    let at = nodes.get(rootId)!
    for (const p of path.split('/').filter(Boolean)) {
      const x = named(at.id, p)
      if (!x) return undefined
      at = x
    }
    return at
  }
  const pathOf = (x: Node): string => (x.parent === null ? '' : `${pathOf(nodes.get(x.parent)!)}/${x.name}`)
  const add = (parent: string, name: string, dir: boolean, data: Buffer<ArrayBufferLike> = Buffer.alloc(0), mtime = Date.now(), mime?: string) => {
    const x: Node = { id: newId(), name, parent, dir, data, mtime, ...(mime ? { mime } : {}) }
    nodes.set(x.id, x)
    return x
  }
  const clone = (x: Node, parent: string, name = x.name): Node => {
    const c = add(parent, name, x.dir, x.data, x.mtime, x.mime)
    for (const k of kids(x.id)) clone(k, c.id)
    return c
  }
  const drop = (x: Node) => { for (const k of kids(x.id)) drop(k); nodes.delete(x.id) }

  /** 시험이 미리 넣어 두는 파일 */
  const put = (path: string, data: string | Buffer | null, mime?: string) => {
    const parts = path.split('/').filter(Boolean)
    let at = nodes.get(rootId)!
    for (const [i, p] of parts.entries()) {
      const last = i === parts.length - 1
      at = named(at.id, p) ?? add(at.id, p, !last || data === null, last && data !== null ? Buffer.from(data) : Buffer.alloc(0), Date.now(), last ? mime : undefined)
    }
    return at
  }
  const read = (path: string) => byPath(path)?.data.toString()

  // ---- HTTP ----
  const send = (res: ServerResponse, status: number, x?: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { ...(x === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers })
    res.end(x === undefined ? undefined : JSON.stringify(x))
  }
  const body = async (req: IncomingMessage) => { const b: Buffer[] = []; for await (const c of req) b.push(c as Buffer); return Buffer.concat(b) }
  const json = async (req: IncomingMessage) => JSON.parse((await body(req)).toString() || 'null') as Record<string, any>
  const ranged = (res: ServerResponse, req: IncomingMessage, data: Buffer) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
    const from = m ? Number(m[1]) : 0
    const to = m?.[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1
    if (m && from >= data.length) return send(res, 416)
    res.writeHead(m ? 206 : 200, { 'Content-Length': data.length ? to - from + 1 : 0, 'Content-Type': 'application/octet-stream', ...(m ? { 'Content-Range': `bytes ${from}-${to}/${data.length}` } : {}) })
    res.end(data.subarray(from, to + 1))
  }

  const issue = (rotate: boolean) => {
    const a = randomBytes(12).toString('hex')
    access.add(a)
    if (!rotate) return { access_token: a, expires_in: 3600, token_type: 'bearer' }
    const r = randomBytes(12).toString('hex')
    refresh.add(r)
    return { access_token: a, refresh_token: r, expires_in: 3600, token_type: 'bearer' }
  }

  async function oauth(path: string, u: URL, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    if (path === '/authorize') {
      const redirect = u.searchParams.get('redirect_uri') ?? ''
      const back = new URL(redirect)
      back.searchParams.set('state', u.searchParams.get('state') ?? '')
      for (const k of ['access_type', 'prompt', 'token_access_type']) if (u.searchParams.has(k)) seen.extra[k] = u.searchParams.get(k)!
      if (seen.denied) back.searchParams.set('error', 'access_denied')
      else if (u.searchParams.get('client_id') !== clientId) back.searchParams.set('error', 'invalid_client')
      else if (u.searchParams.get('code_challenge_method') !== 'S256') back.searchParams.set('error', 'invalid_request')
      else {
        const code = randomBytes(8).toString('hex')
        codes.set(code, { challenge: u.searchParams.get('code_challenge') ?? '', redirect })
        back.searchParams.set('code', code)
      }
      send(res, 302, undefined, { Location: back.href })
      return true
    }
    if (path !== '/token' || req.method !== 'POST') return false
    const f = new URLSearchParams((await body(req)).toString())
    if (f.get('client_id') !== clientId || (clientSecret && f.get('client_secret') !== clientSecret)) return send(res, 401, { error: 'invalid_client' }), true
    if (f.get('grant_type') === 'authorization_code') {
      const c = codes.get(f.get('code') ?? '')
      codes.delete(f.get('code') ?? '')
      const ok = c && c.redirect === f.get('redirect_uri') && createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') === c.challenge
      if (!ok) return send(res, 400, { error: 'invalid_grant' }), true
      // 오프라인 접근을 달라고 해야 refresh 토큰을 준다
      const offline = kind === 'box' || (kind === 'google' ? seen.extra.access_type === 'offline' : seen.extra.token_access_type === 'offline')
      seen.logins++
      const t = issue(true)
      if (!offline) delete (t as { refresh_token?: string }).refresh_token
      return send(res, 200, t), true
    }
    if (!refresh.has(f.get('refresh_token') ?? '')) return send(res, 400, { error: 'invalid_grant' }), true
    seen.refreshes++
    // Box만 refresh 토큰을 바꿔 준다
    if (kind === 'box') refresh.delete(f.get('refresh_token')!)
    return send(res, 200, issue(kind === 'box')), true
  }

  // ---- Dropbox ----
  const dmeta = (x: Node) => ({ '.tag': x.dir ? 'folder' : 'file', name: x.name, path_display: pathOf(x), id: `id:${x.id}`, ...(x.dir ? {} : { size: x.data.length, client_modified: new Date(x.mtime).toISOString().replace(/\.\d+Z$/, 'Z'), server_modified: new Date().toISOString().replace(/\.\d+Z$/, 'Z') }) })
  const dfail = (res: ServerResponse, summary: string) => send(res, 409, { error_summary: `${summary}/..`, error: {} })
  const dropboxArg = (req: IncomingMessage) => {
    const raw = String(req.headers['dropbox-api-arg'] ?? '')
    if (/[^\x20-\x7e]/.test(raw)) throw new Error('헤더에 ASCII가 아닌 글자')
    return JSON.parse(raw) as Record<string, any>
  }
  const dcommit = (res: ServerResponse, c: Record<string, any>, data: Buffer) => {
    const dir = byPath(c.path.slice(0, c.path.lastIndexOf('/')))
    if (!dir) return dfail(res, 'path/not_found')
    const name = c.path.slice(c.path.lastIndexOf('/') + 1)
    const old = named(dir.id, name)
    if (old && c.mode !== 'overwrite') return dfail(res, 'path/conflict/file')
    if (old) drop(old)
    const x = add(dir.id, name, false, data, c.client_modified ? Date.parse(c.client_modified) : Date.now())
    return send(res, 200, dmeta(x))
  }
  async function dropbox(path: string, req: IncomingMessage, res: ServerResponse) {
    if (path.startsWith('/content/2/')) {
      const route = path.slice(11)
      const a = dropboxArg(req)
      if (route === 'files/download') {
        const x = byPath(a.path)
        if (!x || x.dir) return dfail(res, 'path/not_found')
        return ranged(res, req, x.data)
      }
      if (route === 'files/get_thumbnail_v2') {
        const x = byPath(a.resource.path)
        return x ? ranged(res, req, Buffer.from('jpeg')) : dfail(res, 'path/not_found')
      }
      const data = await body(req)
      seen.chunks.push(data.length)
      if (route === 'files/upload') return dcommit(res, a, data)
      if (route === 'files/upload_session/start') {
        const id = randomBytes(6).toString('hex')
        sessions.set(id, { size: 0, parts: [data] })
        return send(res, 200, { session_id: id })
      }
      const s = sessions.get(a.cursor?.session_id)
      if (!s) return dfail(res, 'lookup_failed/not_found')
      const got = s.parts.reduce((t, p) => t + p.length, 0)
      if (a.cursor.offset !== got) return dfail(res, 'lookup_failed/incorrect_offset')
      s.parts.push(data)
      if (route === 'files/upload_session/append_v2') return send(res, 200, null)
      sessions.delete(a.cursor.session_id)
      return dcommit(res, a.commit, Buffer.concat(s.parts))
    }
    const route = path.slice(3)
    const a = await json(req)
    if (route === 'users/get_current_account') return send(res, 200, { email: account, name: { display_name: '나' } })
    if (route === 'users/get_space_usage') return send(res, 200, { used: 3e9, allocation: { '.tag': 'individual', allocated: 2e12 } })
    if (route === 'files/list_folder' || route === 'files/list_folder/continue') {
      const [p, skip] = route === 'files/list_folder' ? [a.path as string, 0] : JSON.parse(Buffer.from(a.cursor, 'base64url').toString()) as [string, number]
      const dir = p === '' ? nodes.get(rootId) : byPath(p)
      if (!dir || !dir.dir) return dfail(res, 'path/not_found')
      const all = kids(dir.id)
      return send(res, 200, { entries: all.slice(skip, skip + page).map(dmeta), cursor: Buffer.from(JSON.stringify([p, skip + page])).toString('base64url'), has_more: skip + page < all.length })
    }
    if (route === 'files/get_metadata') {
      const x = byPath(a.path)
      return x ? send(res, 200, dmeta(x)) : dfail(res, 'path/not_found')
    }
    const parentAndName = (p: string) => [byPath(p.slice(0, p.lastIndexOf('/'))), p.slice(p.lastIndexOf('/') + 1)] as const
    if (route === 'files/create_folder_v2') {
      const [dir, name] = parentAndName(a.path)
      if (!dir) return dfail(res, 'path/not_found')
      if (named(dir.id, name)) return dfail(res, 'path/conflict/folder')
      return send(res, 200, { metadata: dmeta(add(dir.id, name, true)) })
    }
    if (route === 'files/delete_v2') {
      const x = byPath(a.path)
      if (!x) return dfail(res, 'path_lookup/not_found')
      drop(x)
      return send(res, 200, { metadata: dmeta(x) })
    }
    if (route === 'files/move_v2' || route === 'files/copy_v2') {
      const x = byPath(a.from_path)
      if (!x) return dfail(res, 'from_lookup/not_found')
      const [dir, name] = parentAndName(a.to_path)
      if (!dir) return dfail(res, 'to/not_found')
      // 대소문자만 다른 이름도 같은 것으로 본다
      if (named(dir.id, name)) return dfail(res, 'to/conflict/file')
      if (route === 'files/copy_v2') return send(res, 200, { metadata: dmeta(clone(x, dir.id, name)) })
      Object.assign(x, { parent: dir.id, name })
      return send(res, 200, { metadata: dmeta(x) })
    }
    return send(res, 400, 'unknown route')
  }

  // ---- Google Drive ----
  const gfile = (x: Node) => ({ id: x.id, name: x.name, mimeType: x.dir ? FOLDER : (x.mime ?? 'application/octet-stream'), modifiedTime: new Date(x.mtime).toISOString(), ...(x.dir || x.mime ? {} : { size: String(x.data.length) }), thumbnailLink: `${origin}/thumb/${x.id}=s220` })
  const gfail = (res: ServerResponse, status: number, reason: string) => send(res, status, { error: { code: status, errors: [{ reason }] } })
  async function google(path: string, u: URL, req: IncomingMessage, res: ServerResponse) {
    const method = req.method ?? 'GET'
    const gid = (id: string) => (id === 'root' ? rootId : id)
    if (path.startsWith('/thumb/')) return ranged(res, req, Buffer.from('jpeg'))
    if (path === '/drive/v3/about') return send(res, 200, u.searchParams.get('fields')?.startsWith('storageQuota') ? { storageQuota: { limit: '16106127360', usage: '1073741824' } } : { user: { emailAddress: account, displayName: '나' } })
    if (path === '/drive/v3/files' && method === 'GET') {
      const m = /^'([^']+)' in parents and trashed = false$/.exec(u.searchParams.get('q') ?? '')
      if (!m) return gfail(res, 400, 'invalid')
      const all = kids(gid(m[1]!))
      const skip = Number(u.searchParams.get('pageToken') || 0)
      const next = skip + page < all.length ? String(skip + page) : undefined
      return send(res, 200, { files: all.slice(skip, skip + page).map(gfile), ...(next ? { nextPageToken: next } : {}) })
    }
    if (path === '/drive/v3/files' && method === 'POST') {
      const b = await json(req)
      // 진짜 Google Drive처럼 같은 이름을 막지 않는다
      return send(res, 200, gfile(add(gid(b.parents[0]), b.name, b.mimeType === FOLDER)))
    }
    const f = /^\/drive\/v3\/files\/([\w]+)(\/copy|\/export)?$/.exec(path)
    if (f) {
      const x = nodes.get(gid(f[1]!))
      if (!x || x.trashed) return gfail(res, 404, 'notFound')
      if (f[2] === '/export') return x.mime === GDOC ? ranged(res, { headers: {} } as IncomingMessage, Buffer.from(`docx:${x.data}`)) : gfail(res, 403, 'fileNotExportable')
      if (f[2] === '/copy') {
        if (x.dir) return gfail(res, 403, 'cannotCopyFolder')
        const b = await json(req)
        return send(res, 200, gfile(clone(x, gid(b.parents[0]))))
      }
      if (method === 'GET') {
        if (u.searchParams.get('alt') !== 'media') return send(res, 200, gfile(x))
        if (x.mime) return gfail(res, 403, 'fileNotDownloadable')
        return ranged(res, req, x.data)
      }
      if (method === 'PATCH') {
        const b = await json(req)
        if (b.name) x.name = b.name
        if (b.trashed) x.trashed = true
        const addTo = u.searchParams.get('addParents')
        if (addTo) {
          if (gid(u.searchParams.get('removeParents') ?? '') !== x.parent) return gfail(res, 400, 'badParent')
          x.parent = gid(addTo)
        }
        return send(res, 200, gfile(x))
      }
    }
    const up = /^\/upload\/drive\/v3\/files(?:\/([\w]+))?$/.exec(path)
    if (up && u.searchParams.get('uploadType') === 'resumable') {
      const b = await json(req)
      const id = randomBytes(6).toString('hex')
      sessions.set(id, { ...(up[1] ? { target: up[1] } : { parent: gid(b.parents[0]), name: b.name }), size: Number(req.headers['x-upload-content-length']), parts: [], ...(b.modifiedTime ? { mtime: Date.parse(b.modifiedTime) } : {}) })
      return send(res, 200, {}, { Location: `${origin}/session/${id}` })
    }
    const s = /^\/session\/(\w+)$/.exec(path)
    if (s && method === 'PUT') {
      if (req.headers.authorization) return gfail(res, 400, 'tokenOnSession')
      const ss = sessions.get(s[1]!)
      if (!ss) return gfail(res, 404, 'notFound')
      const data = await body(req)
      const got = ss.parts.reduce((t, p) => t + p.length, 0)
      const r = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(String(req.headers['content-range']))
      if (!r || (r[1] && Number(r[1]) !== got)) return gfail(res, 400, 'badRange')
      if (data.length && Number(r[2]) + 1 < ss.size && data.length % (256 * 1024)) return gfail(res, 400, 'badChunk')
      seen.chunks.push(data.length)
      ss.parts.push(data)
      if (got + data.length < ss.size) return send(res, 308, undefined, { Range: `bytes=0-${got + data.length - 1}` })
      sessions.delete(s[1]!)
      const all = Buffer.concat(ss.parts)
      if (ss.target) {
        const x = nodes.get(ss.target)!
        Object.assign(x, { data: all, mtime: ss.mtime ?? Date.now() })
        return send(res, 200, gfile(x))
      }
      return send(res, 200, gfile(add(ss.parent!, ss.name!, false, all, ss.mtime)))
    }
    return gfail(res, 400, 'unknown')
  }

  // ---- Box ----
  const bitem = (x: Node) => ({ type: x.dir ? 'folder' : 'file', id: x.id, name: x.name, ...(x.dir ? {} : { size: x.data.length }), modified_at: new Date().toISOString(), content_modified_at: new Date(x.mtime).toISOString().replace(/\.\d+Z$/, 'Z') })
  const bfail = (res: ServerResponse, status: number, code: string) => send(res, status, { type: 'error', status, code })
  const bcheck = (res: ServerResponse, parent: string, name: string, self?: string) => {
    const there = named(parent, name)
    if (there && there.id !== self) return bfail(res, 409, 'item_name_in_use'), false
    return true
  }
  const multipart = (req: IncomingMessage, data: Buffer) => {
    const b = /boundary=(\S+)/.exec(String(req.headers['content-type']))![1]!
    const parts = data.toString('latin1').split(`--${b}`).slice(1, -1)
    const out: Record<string, Buffer> = {}
    for (const p of parts) {
      const at = p.indexOf('\r\n\r\n')
      const name = /name="(\w+)"/.exec(p.slice(0, at))![1]!
      out[name] = Buffer.from(p.slice(at + 4, -2), 'latin1')
    }
    return out
  }
  async function box(path: string, u: URL, req: IncomingMessage, res: ServerResponse) {
    const method = req.method ?? 'GET'
    if (path === '/2.0/users/me') return send(res, 200, u.searchParams.get('fields')?.includes('space') ? { space_amount: 10737418240, space_used: 5368709120 } : { login: account, name: '나' })
    const items = /^\/2\.0\/folders\/(\w+)\/items$/.exec(path)
    if (items) {
      const all = kids(items[1]!)
      const offset = Number(u.searchParams.get('offset') ?? 0)
      const limit = Math.min(Number(u.searchParams.get('limit') ?? 100), page)
      return send(res, 200, { entries: all.slice(offset, offset + limit).map(bitem), total_count: all.length, offset, limit })
    }
    if (path === '/2.0/folders' && method === 'POST') {
      const b = await json(req)
      if (!bcheck(res, b.parent.id, b.name)) return
      return send(res, 201, bitem(add(b.parent.id, b.name, true)))
    }
    const one = /^\/2\.0\/(files|folders)\/(\w+)(\/copy|\/content|\/thumbnail\.jpg)?$/.exec(path)
    if (one) {
      const x = nodes.get(one[2]!)
      if (!x || x.dir !== (one[1] === 'folders')) return bfail(res, 404, 'not_found')
      if (one[3] === '/content') return ranged(res, req, x.data)
      if (one[3] === '/thumbnail.jpg') return ranged(res, req, Buffer.from('jpeg'))
      if (one[3] === '/copy') {
        const b = await json(req)
        if (!bcheck(res, b.parent.id, x.name)) return
        return send(res, 201, bitem(clone(x, b.parent.id)))
      }
      if (method === 'DELETE') {
        if (x.dir && kids(x.id).length && u.searchParams.get('recursive') !== 'true') return bfail(res, 400, 'folder_not_empty')
        x.trashed = true
        return send(res, 204)
      }
      if (method === 'PUT') {
        const b = await json(req)
        const parent = b.parent?.id ?? x.parent
        if (!bcheck(res, parent, b.name ?? x.name, x.id)) return
        Object.assign(x, { parent, name: b.name ?? x.name })
        return send(res, 200, bitem(x))
      }
    }
    const upload = /^\/upload\/2\.0\/files(?:\/(\w+))?\/content$/.exec(path)
    if (upload && method === 'POST') {
      const m = multipart(req, await body(req))
      const at = JSON.parse(m.attributes!.toString()) as Record<string, any>
      const mtime = at.content_modified_at ? Date.parse(at.content_modified_at) : Date.now()
      if (upload[1]) {
        const x = nodes.get(upload[1])!
        Object.assign(x, { data: m.file!, mtime })
        return send(res, 201, { entries: [bitem(x)] })
      }
      if (!bcheck(res, at.parent.id, at.name)) return
      return send(res, 201, { entries: [bitem(add(at.parent.id, at.name, false, m.file!, mtime))] })
    }
    const start = /^\/upload\/2\.0\/files(?:\/(\w+))?\/upload_sessions$/.exec(path)
    if (start && method === 'POST') {
      const b = await json(req)
      if (!start[1] && !bcheck(res, b.folder_id, b.file_name)) return
      const id = randomBytes(6).toString('hex')
      sessions.set(id, { ...(start[1] ? { target: start[1] } : { parent: b.folder_id, name: b.file_name }), size: b.file_size, parts: [] })
      return send(res, 201, { id, part_size: o.partSize ?? 8 * 1024 * 1024, total_parts: 0 })
    }
    const sess = /^\/upload\/2\.0\/files\/upload_sessions\/(\w+)(\/commit)?$/.exec(path)
    if (sess) {
      const s = sessions.get(sess[1]!)
      if (!s) return bfail(res, 404, 'not_found')
      if (method === 'DELETE') { sessions.delete(sess[1]!); return send(res, 204) }
      if (!sess[2]) {
        const data = await body(req)
        const want = `sha=${createHash('sha1').update(data).digest('base64')}`
        if (req.headers.digest !== want) return bfail(res, 412, 'precondition_failed')
        const part = o.partSize ?? 8 * 1024 * 1024
        const got = s.parts.reduce((t, p) => t + p.length, 0)
        const r = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(req.headers['content-range']))
        if (!r || Number(r[1]) !== got || (data.length !== part && got + data.length !== s.size)) return bfail(res, 416, 'range_not_satisfiable')
        seen.chunks.push(data.length)
        s.parts.push(data)
        return send(res, 200, { part: { part_id: String(s.parts.length), offset: got, size: data.length, sha1: createHash('sha1').update(data).digest('hex') } })
      }
      const b = await json(req)
      const all = Buffer.concat(s.parts)
      if (req.headers.digest !== `sha=${createHash('sha1').update(all).digest('base64')}` || b.parts.length !== s.parts.length) return bfail(res, 412, 'precondition_failed')
      // 처음 한 번은 아직 모으는 중이라고 답한다
      if (!s.commit) { s.commit = true; return send(res, 202, undefined, { 'Retry-After': '1' }) }
      sessions.delete(sess[1]!)
      const mtime = b.attributes?.content_modified_at ? Date.parse(b.attributes.content_modified_at) : Date.now()
      if (s.target) {
        const x = nodes.get(s.target)!
        Object.assign(x, { data: all, mtime })
        return send(res, 201, { entries: [bitem(x)] })
      }
      return send(res, 201, { entries: [bitem(add(s.parent!, s.name!, false, all, mtime))] })
    }
    return bfail(res, 400, 'bad_request')
  }

  /** prefix(/dropbox 등) 아래의 요청을 처리한다 */
  async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const u = new URL(req.url ?? '/', 'http://x')
    if (!u.pathname.startsWith(`/${kind}/`)) return false
    const path = u.pathname.slice(kind.length + 1)
    if (await oauth(path, u, req, res)) return true
    // 세션 주소와 미리 보기 주소는 토큰 없이 쓴다
    if (!/^\/(session|thumb)\//.test(path)) {
      const token = /^Bearer (\w+)$/i.exec(req.headers.authorization ?? '')?.[1]
      if (!token || !access.has(token)) return send(res, 401, { error: 'invalid_token' }), true
    }
    if (kind === 'dropbox') await dropbox(path, req, res)
    else if (kind === 'google') await google(path, u, req, res)
    else await box(path, u, req, res)
    return true
  }

  return {
    kind, account, clientId, clientSecret, seen, handle, put, read,
    /** 전체 경로 → 내용. 폴더는 null */
    tree: () => Object.fromEntries([...nodes.values()].filter((x) => x.parent !== null && !x.trashed).map((x) => [pathOf(x), x.dir ? null : x.data.toString()]).sort()),
    mtime: (path: string) => byPath(path)?.mtime,
    /** 다음 요청부터 토큰을 모두 만료시킨다 */
    expire: () => access.clear(),
    deny: (on: boolean) => { seen.denied = on },
    setOrigin: (x: string) => { origin = x },
  }
}

/** 서비스 하나만 띄운다 */
export async function startCloud(kind: Kind, o: MockCloudOptions = {}): Promise<MockCloud> {
  const c = mockCloud(kind, o)
  const server = createServer((req, res) => {
    c.handle(req, res).then((done) => { if (!done) { res.writeHead(404); res.end() } }, (e) => { res.writeHead(500); res.end(String(e)) })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  c.setOrigin(`${host}/${kind}`)
  return Object.assign(c, { origin: `${host}/${kind}`, host, stop: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()) }) })
}
