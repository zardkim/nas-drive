// OneDrive 개인 계정 (Microsoft Graph). 경로로 항목을 가리키고, 큰 파일은 나눠 올린다.
import { Readable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { LoginError, network, refresh, type OAuth, type Tokens } from './oauth.ts'
import type { Conflict, Download, FileItem, FileList, Job, NasProvider, UploadSource } from './types.ts'

export const ONEDRIVE = {
  authorize: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize',
  token: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
  api: 'https://graph.microsoft.com/v1.0',
  scope: 'Files.ReadWrite User.Read offline_access',
  extra: { prompt: 'select_account' },
}
/** 나눠 올리는 크기. 320 KiB의 배수여야 한다 */
const CHUNK = 320 * 1024 * 32
/** 이보다 작으면 한 번에 올린다 */
const SMALL = 4 * 1024 * 1024
const SELECT = 'id,name,size,folder,file,package,fileSystemInfo,lastModifiedDateTime'
const META_MS = 60_000

type Item = { id: string; name: string; size?: number; folder?: unknown; file?: unknown; package?: unknown; fileSystemInfo?: { lastModifiedDateTime?: string }; lastModifiedDateTime?: string }
export type OneDriveOptions = {
  api?: string; auth: OAuth; refresh: string
  /** 서비스가 새 refresh 토큰을 주면 저장한다 */
  saveRefresh: (token: string) => void
  chunk?: number
  /** 방금 로그인해 받은 토큰 */
  tokens?: Tokens
}

/** 같은 이름이 있을 때의 오류. 다른 NAS와 같은 말을 쓴다 */
const exists = () => Object.assign(new Error('같은 이름이 이미 있습니다'), { status: 409 })

export class OneDriveProvider implements NasProvider {
  #o: OneDriveOptions
  #api: string
  #tokens?: Tokens
  #renewing?: Promise<Tokens>
  #drive = ''
  account = ''

  constructor(o: OneDriveOptions) {
    this.#o = o
    this.#api = o.api ?? ONEDRIVE.api
    this.#tokens = o.tokens
  }

  /** 지금 쓰는 refresh 토큰. 저장할 값 */
  get refreshToken(): string {
    return this.#tokens?.refresh ?? this.#o.refresh
  }

  async connect(): Promise<void> {
    const drive = (await this.#json('GET', '/me/drive?$select=id')) as { id: string }
    this.#drive = drive.id
    const me = (await this.#json('GET', '/me?$select=userPrincipalName,mail,displayName')) as { userPrincipalName?: string; mail?: string; displayName?: string }
    this.account = me.mail || me.userPrincipalName || me.displayName || ''
  }

  async close(): Promise<void> {}

  async list(path: string, options: { offset?: number } = {}): Promise<FileList> {
    const items: FileItem[] = []
    let next: string | undefined = `${this.#item(path)}/children?$top=999&$select=${SELECT}`
    while (next) {
      const r = (await this.#json('GET', next)) as { value: Item[]; '@odata.nextLink'?: string }
      for (const i of r.value) items.push(file(path, i))
      next = r['@odata.nextLink']
    }
    // 한 번에 모두 받는다. 나눠 달라고 해도 나머지를 돌려준다
    const rest = items.slice(options.offset ?? 0)
    return { total: items.length, items: rest }
  }

  async stat(path: string): Promise<FileItem> {
    if (path === '/') return { path: '/', name: '', isDir: true, size: 0, mtime: 0 }
    return file(parent(path), (await this.#json('GET', `${this.#item(path)}?$select=${SELECT}`)) as Item)
  }

  async mkdir(at: string, name: string): Promise<void> {
    await this.#json('POST', `${this.#item(at)}/children`, { name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' })
  }

  async rename(path: string, name: string): Promise<void> {
    // 대소문자만 바꿀 때는 자기 자신이 찾아진다
    if (name.toLowerCase() !== path.slice(path.lastIndexOf('/') + 1).toLowerCase() && (await this.#find(`${parent(path) === '/' ? '' : parent(path)}/${name}`))) throw exists()
    await this.#json('PATCH', this.#item(path), { name })
  }

  async remove(paths: string[], job: Job = {}): Promise<void> {
    // 지운 항목은 OneDrive의 휴지통에 들어간다
    for (const [n, p] of paths.entries()) {
      job.signal?.throwIfAborted()
      await this.#call('DELETE', this.#item(p), { signal: job.signal })
      job.onProgress?.(n + 1, paths.length)
    }
  }

  async copyMove(paths: string[], dest: string, move: boolean, conflict: Conflict, job: Job = {}): Promise<void> {
    for (const [n, p] of paths.entries()) {
      job.signal?.throwIfAborted()
      await this.#place(p, dest, move, conflict, job)
      job.onProgress?.(n + 1, paths.length)
    }
  }

  /** 같은 이름이 있으면 건너뛰거나, 파일은 바꾸고 폴더는 안의 것을 합친다 */
  async #place(path: string, dest: string, move: boolean, conflict: Conflict, job: Job): Promise<void> {
    const name = path.slice(path.lastIndexOf('/') + 1)
    const target = `${dest === '/' ? '' : dest}/${name}`
    const there = await this.#find(target)
    if (there) {
      if (conflict === 'skip') return
      if (conflict === 'error') throw exists()
      const src = await this.stat(path)
      if (src.isDir && there.isDir) {
        for (const c of (await this.list(path)).items) await this.#place(c.path, target, move, conflict, job)
        if (move && !(await this.list(path)).items.length) await this.#call('DELETE', this.#item(path), { signal: job.signal })
        return
      }
      await this.#call('DELETE', this.#item(target), { signal: job.signal })
    }
    const to = (await this.#json('GET', `${this.#item(dest)}?$select=id`)) as { id: string }
    const parentReference = { driveId: this.#drive, id: to.id }
    if (move) return void (await this.#json('PATCH', this.#item(path), { parentReference }))
    // 복사는 OneDrive가 따로 진행한다. 끝날 때까지 상태를 본다
    const res = await this.#call('POST', `${this.#item(path)}/copy`, { body: { parentReference }, signal: job.signal })
    const monitor = res.headers.get('location')
    if (!monitor) throw new Error('OneDrive가 복사를 시작하지 못했습니다')
    for (let wait = 300; ; wait = Math.min(wait * 2, 3000)) {
      await sleep(wait, undefined, { signal: job.signal })
      const r = await fetch(monitor, { signal: AbortSignal.any([AbortSignal.timeout(META_MS), ...(job.signal ? [job.signal] : [])]) }).catch((e) => { throw network(e) })
      // 끝나면 새 항목으로 보내는 경우도 있다
      if (r.redirected || r.status === 303) return
      const s = (await r.json().catch(() => ({}))) as { status?: string }
      if (s.status === 'completed') return
      if (s.status === 'failed' || !r.ok) throw new Error('OneDrive에서 복사하지 못했습니다')
    }
  }

  async upload(dest: string, name: string, source: UploadSource, conflict: Conflict, job: Job = {}): Promise<void> {
    const path = `${dest === '/' ? '' : dest}/${name}`
    if (conflict !== 'overwrite' && (await this.#find(path))) {
      if (conflict === 'skip') return
      throw exists()
    }
    const behavior = conflict === 'overwrite' ? 'replace' : 'fail'
    const mtime = source.mtime ? new Date(source.mtime).toISOString() : undefined
    if (source.size < SMALL) {
      const body = await readAll(source.open(), source.size)
      await this.#call('PUT', `${this.#item(path)}/content?@microsoft.graph.conflictBehavior=${behavior}`, { raw: body, signal: job.signal })
      job.onProgress?.(source.size, source.size)
      // 한 번에 올릴 때는 날짜를 함께 보낼 수 없어 나중에 고친다
      if (mtime) await this.#json('PATCH', this.#item(path), { fileSystemInfo: { lastModifiedDateTime: mtime } })
      return
    }
    const session = (await this.#json('POST', `${this.#item(path)}/createUploadSession`, {
      item: { '@microsoft.graph.conflictBehavior': behavior, ...(mtime ? { fileSystemInfo: { lastModifiedDateTime: mtime } } : {}) },
    })) as { uploadUrl: string }
    const size = this.#o.chunk ?? CHUNK
    let sent = 0
    try {
      for await (const part of chunks(source.open(), size)) {
        if (sent + part.length > source.size) throw new Error('파일이 그사이 바뀌었습니다')
        // 올릴 주소에는 토큰을 보내지 않는다
        const r = await fetch(session.uploadUrl, {
          method: 'PUT', headers: { 'Content-Range': `bytes ${sent}-${sent + part.length - 1}/${source.size}` }, body: new Uint8Array(part),
          signal: AbortSignal.any([AbortSignal.timeout(10 * 60_000), ...(job.signal ? [job.signal] : [])]),
        }).catch((e) => { throw network(e) })
        if (!r.ok) throw await failure(r)
        sent += part.length
        job.onProgress?.(sent, source.size)
      }
      if (sent !== source.size) throw new Error('파일을 끝까지 받지 못했습니다')
    } catch (e) {
      void fetch(session.uploadUrl, { method: 'DELETE' }).catch(() => {})
      throw e
    }
  }

  async download(path: string, job: Job = {}, range?: { start: number; end?: number }): Promise<Download> {
    const res = await this.#call('GET', `${this.#item(path)}/content`, { signal: job.signal, headers: range ? { Range: `bytes=${range.start}-${range.end ?? ''}` } : {}, stream: true })
    return body(res)
  }

  async thumbnail(path: string, job: Job = {}): Promise<Download> {
    return body(await this.#call('GET', `${this.#item(path)}/thumbnails/0/large/content`, { signal: job.signal, stream: true }))
  }

  async diagnose(): Promise<string[]> {
    return []
  }

  /** 없으면 undefined */
  async #find(path: string): Promise<FileItem | undefined> {
    try {
      return await this.stat(path)
    } catch (e) {
      if ((e as { status?: number }).status === 404) return undefined
      throw e
    }
  }

  #item(path: string): string {
    if (path === '/') return '/me/drive/root'
    return `/me/drive/root:${path.split('/').map(encodeURIComponent).join('/')}:`
  }

  async #token(force = false): Promise<string> {
    if (!force && this.#tokens && this.#tokens.expires - 60_000 > Date.now()) return this.#tokens.access
    // 여러 요청이 함께 만료를 알아도 한 번만 새로 받는다
    this.#renewing ??= refresh(this.#o.auth, this.#tokens?.refresh ?? this.#o.refresh).then((t) => {
      if (t.refresh !== (this.#tokens?.refresh ?? this.#o.refresh)) this.#o.saveRefresh(t.refresh)
      this.#tokens = t
      return t
    }).finally(() => { this.#renewing = undefined })
    return (await this.#renewing).access
  }

  async #json(method: string, url: string, body?: unknown): Promise<unknown> {
    const r = await this.#call(method, url, body === undefined ? {} : { body })
    return r.status === 204 ? {} : r.json()
  }

  /** 토큰이 만료됐으면 한 번 새로 받아 다시 보낸다. 너무 많이 보냈다고 하면 기다렸다 다시 보낸다 */
  async #call(method: string, url: string, o: { body?: unknown; raw?: Buffer; headers?: Record<string, string>; signal?: AbortSignal; stream?: boolean } = {}): Promise<Response> {
    for (let tryNo = 0; ; tryNo++) {
      const token = await this.#token(tryNo === 1)
      const signals = [...(o.signal ? [o.signal] : []), ...(o.stream ? [] : [AbortSignal.timeout(META_MS)])]
      let res: Response
      try {
        res = await fetch(url.startsWith('http') ? url : this.#api + url, {
          method, signal: signals.length ? AbortSignal.any(signals) : undefined,
          headers: { Authorization: `Bearer ${token}`, ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(o.raw ? { 'Content-Type': 'application/octet-stream' } : {}), ...o.headers },
          body: o.raw ? new Uint8Array(o.raw) : o.body !== undefined ? JSON.stringify(o.body) : undefined,
        })
      } catch (e) {
        throw network(e)
      }
      if (res.ok) return res
      if (res.status === 401 && tryNo === 0) continue
      if ((res.status === 429 || res.status === 503) && tryNo < 4) {
        await sleep(Math.min(Number(res.headers.get('retry-after')) || 2 ** tryNo, 30) * 1000, undefined, { signal: o.signal })
        continue
      }
      throw await failure(res)
    }
  }
}

function file(dir: string, i: Item): FileItem {
  const t = Date.parse(i.fileSystemInfo?.lastModifiedDateTime ?? i.lastModifiedDateTime ?? '')
  return { path: `${dir === '/' ? '' : dir}/${i.name}`, name: i.name, isDir: !!(i.folder || i.package), size: i.folder || i.package ? 0 : (i.size ?? 0), mtime: Number.isFinite(t) ? t : 0 }
}
const parent = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'

async function failure(res: Response): Promise<Error> {
  const j = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } }
  const code = j.error?.code
  const status = res.status
  const text =
    status === 401 ? '다시 로그인하세요'
    : status === 403 ? '권한이 없습니다'
    : status === 404 ? '파일이나 폴더를 찾을 수 없습니다'
    : status === 409 || code === 'nameAlreadyExists' ? '같은 이름이 이미 있습니다'
    : status === 507 || code === 'quotaLimitReached' ? 'OneDrive에 남은 공간이 없습니다'
    : status === 416 ? '파일의 그 부분을 읽을 수 없습니다'
    : status === 429 || status >= 500 ? 'OneDrive가 잠시 응답하지 않습니다. 나중에 다시 시도하세요'
    : 'OneDrive가 요청을 거절했습니다'
  return status === 401 ? new LoginError(text) : Object.assign(new Error(text), { status })
}

function body(res: Response): Download {
  const len = res.headers.get('content-length')
  return {
    body: res.body ? Readable.fromWeb(res.body as import('node:stream/web').ReadableStream) : Readable.from([]),
    size: len === null ? undefined : Number(len), partial: res.status === 206, ...(res.headers.get('content-range') ? { range: res.headers.get('content-range')! } : {}),
  }
}

async function readAll(s: Readable, size: number): Promise<Buffer> {
  const parts: Buffer[] = []
  let n = 0
  for await (const c of s) {
    parts.push(c as Buffer)
    if ((n += (c as Buffer).length) > size) throw new Error('파일이 그사이 바뀌었습니다')
  }
  if (n !== size) throw new Error('파일을 끝까지 받지 못했습니다')
  return Buffer.concat(parts)
}

/** 정해진 크기로 잘라 낸다. 마지막 조각만 작다 */
async function* chunks(s: Readable, size: number): AsyncGenerator<Buffer> {
  let parts: Buffer[] = []
  let n = 0
  for await (const c of s) {
    let b = c as Buffer
    while (n + b.length >= size) {
      const take = size - n
      parts.push(b.subarray(0, take))
      yield Buffer.concat(parts)
      b = b.subarray(take)
      parts = []
      n = 0
    }
    if (b.length) { parts.push(b); n += b.length }
  }
  if (n) yield Buffer.concat(parts)
}
