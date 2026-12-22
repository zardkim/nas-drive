// 클라우드가 함께 쓰는 것: 토큰을 새로 받고 다시 보내기, 같은 이름 처리, 나눠 올리기, 경로를 ID로 바꾸기.
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { setTimeout as sleep } from 'node:timers/promises'
import { network, refresh, type OAuth, type Tokens } from './oauth.ts'
import type { Conflict, Download, FileItem, FileList, Job, NasProvider, UploadSource } from './types.ts'

export type CloudOptions = {
  auth: OAuth; refresh: string
  /** 서비스가 새 refresh 토큰을 주면 저장한다 */
  saveRefresh: (token: string) => void | Promise<void>
  /** 방금 로그인해 받은 토큰 */
  tokens?: Tokens
  /** 시험할 때 서비스 대신 쓸 주소 */
  base?: string
  /** 나눠 올리는 크기 */
  chunk?: number
}
export type Req = {
  method?: string; json?: unknown; body?: Uint8Array<ArrayBuffer> | string; headers?: Record<string, string>; signal?: AbortSignal
  /** 내용을 길게 받는다. 시간 제한을 두지 않는다 */
  stream?: boolean
  /** 토큰을 보내지 않는다 (나눠 올리는 주소 등) */
  auth?: boolean
}

const META_MS = 60_000
export const under = (dir: string, name: string) => (dir === '/' ? `/${name}` : `${dir}/${name}`)
export const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/** 같은 이름이 있을 때. 다른 NAS와 같은 말을 쓴다 */
export const exists = () => Object.assign(new Error('같은 이름이 이미 있습니다'), { status: 409 })
export const missing = () => Object.assign(new Error('파일이나 폴더를 찾을 수 없습니다'), { status: 404 })

export abstract class CloudProvider implements NasProvider {
  protected o: CloudOptions
  #tokens?: Tokens
  #renewing?: Promise<Tokens>
  /** 로그인한 계정 (메일 주소) */
  account = ''

  constructor(o: CloudOptions) {
    this.o = o
    this.#tokens = o.tokens
  }

  /** 지금 쓰는 refresh 토큰. 저장할 값 */
  get refreshToken(): string {
    return this.#tokens?.refresh ?? this.o.refresh
  }

  abstract connect(): Promise<void>
  abstract list(path: string, options?: { offset?: number }): Promise<FileList>
  abstract stat(path: string): Promise<FileItem>
  abstract mkdir(parent: string, name: string): Promise<void>
  abstract rename(path: string, name: string): Promise<void>
  abstract upload(dest: string, name: string, source: UploadSource, conflict: Conflict, job?: Job): Promise<void>
  abstract download(path: string, job?: Job, range?: { start: number; end?: number }): Promise<Download>
  abstract thumbnail(path: string, job?: Job): Promise<Download>
  /** 같은 이름이 없는 폴더로 복사한다. 폴더는 안의 것까지 */
  protected abstract copyInto(path: string, dest: string, signal?: AbortSignal): Promise<void>
  protected abstract moveInto(path: string, dest: string, signal?: AbortSignal): Promise<void>
  /** 휴지통으로 보낸다 */
  protected abstract trash(path: string, signal?: AbortSignal): Promise<void>
  protected abstract failure(res: Response): Promise<Error>

  async close(): Promise<void> {}
  async diagnose(): Promise<string[]> {
    return []
  }

  async remove(paths: string[], job: Job = {}): Promise<void> {
    for (const [n, p] of paths.entries()) {
      job.signal?.throwIfAborted()
      await this.trash(p, job.signal)
      job.onProgress?.(n + 1, paths.length)
    }
  }

  async copyMove(paths: string[], dest: string, move: boolean, conflict: Conflict, job: Job = {}): Promise<void> {
    for (const [n, p] of paths.entries()) {
      job.signal?.throwIfAborted()
      await this.#place(p, dest, move, conflict, job.signal)
      job.onProgress?.(n + 1, paths.length)
    }
  }

  /** 같은 이름이 있으면 건너뛰거나, 파일은 바꾸고 폴더는 안의 것을 합친다 */
  async #place(path: string, dest: string, move: boolean, conflict: Conflict, signal?: AbortSignal): Promise<void> {
    const there = await this.find(under(dest, nameOf(path)))
    if (there) {
      if (conflict === 'skip') return
      if (conflict === 'error') throw exists()
      const src = await this.stat(path)
      if (src.isDir && there.isDir) {
        for (const c of (await this.list(path)).items) await this.#place(c.path, there.path, move, conflict, signal)
        if (move && !(await this.list(path)).items.length) await this.trash(path, signal)
        return
      }
      await this.trash(there.path, signal)
    }
    await (move ? this.moveInto(path, dest, signal) : this.copyInto(path, dest, signal))
  }

  /** 없으면 undefined */
  protected async find(path: string): Promise<FileItem | undefined> {
    try {
      return await this.stat(path)
    } catch (e) {
      if ((e as { status?: number }).status === 404) return undefined
      throw e
    }
  }

  /** 올리기 전에 같은 이름을 본다. 건너뛸 때는 false */
  protected async room(path: string, conflict: Conflict): Promise<FileItem | undefined | false> {
    const there = await this.find(path)
    if (!there) return undefined
    if (conflict === 'skip') return false
    if (conflict === 'error') throw exists()
    return there
  }

  protected async token(force = false): Promise<string> {
    if (!force && this.#tokens && this.#tokens.expires - 60_000 > Date.now()) return this.#tokens.access
    // 여러 요청이 함께 만료를 알아도 한 번만 새로 받는다
    // 바뀐 refresh 토큰을 저장한 뒤에 쓴다. 옛 것은 곧 쓸 수 없게 된다
    this.#renewing ??= refresh(this.o.auth, this.refreshToken).then(async (t) => {
      const changed = t.refresh !== this.refreshToken
      this.#tokens = t
      if (changed) await this.o.saveRefresh(t.refresh)
      return t
    }).finally(() => { this.#renewing = undefined })
    return (await this.#renewing).access
  }

  /** 너무 많이 보냈다는 답. 기다렸다 다시 보낸다 */
  protected async busy(res: Response): Promise<boolean> {
    return res.status === 429 || res.status === 503
  }

  /** 토큰이 만료됐으면 한 번 새로 받아 다시 보낸다 */
  protected async call(url: string, o: Req = {}): Promise<Response> {
    for (let tryNo = 0; ; tryNo++) {
      const signals = [...(o.signal ? [o.signal] : []), ...(o.stream ? [] : [AbortSignal.timeout(META_MS)])]
      const headers: Record<string, string> = { ...(o.json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...o.headers }
      if (o.auth !== false) headers.Authorization = `Bearer ${await this.token(tryNo === 1)}`
      let res: Response
      try {
        res = await fetch(url, { method: o.method ?? 'GET', headers, body: o.json !== undefined ? JSON.stringify(o.json) : o.body, signal: signals.length ? AbortSignal.any(signals) : undefined })
      } catch (e) {
        throw network(e)
      }
      if (res.ok) return res
      if (res.status === 401 && tryNo === 0 && o.auth !== false) continue
      if (tryNo < 4 && (await this.busy(res))) {
        await sleep(Math.min(Number(res.headers.get('retry-after')) || 2 ** tryNo, 30) * 1000, undefined, { signal: o.signal })
        continue
      }
      throw await this.failure(res)
    }
  }

  protected async json<T>(url: string, o: Req = {}): Promise<T> {
    const r = await this.call(url, o)
    return (r.status === 204 ? {} : await r.json()) as T
  }
}

/** 상태 번호로 알 수 있는 오류. 서비스마다 더 자세한 경우는 그쪽에서 고른다 */
export function common(status: number, detail?: string): Error {
  const text =
    status === 403 ? '권한이 없습니다'
    : status === 404 ? '파일이나 폴더를 찾을 수 없습니다'
    : status === 409 ? '같은 이름이 이미 있습니다'
    : status === 507 ? '클라우드에 남은 공간이 없습니다'
    : status === 416 ? '파일의 그 부분을 읽을 수 없습니다'
    : status === 429 || status >= 500 ? '클라우드가 잠시 응답하지 않습니다. 나중에 다시 시도하세요'
    : detail ?? '클라우드가 요청을 거절했습니다'
  return Object.assign(new Error(text), { status })
}

export function download(res: Response): Download {
  const len = res.headers.get('content-length')
  return {
    body: res.body ? Readable.fromWeb(res.body as ReadableStream) : Readable.from([]),
    size: len === null ? undefined : Number(len), partial: res.status === 206, ...(res.headers.get('content-range') ? { range: res.headers.get('content-range')! } : {}),
  }
}
export const rangeHeader = (range?: { start: number; end?: number }): Record<string, string> => (range ? { Range: `bytes=${range.start}-${range.end ?? ''}` } : {})

/** 크기가 정확한지 보면서 모두 읽는다 */
export async function readAll(s: Readable, size: number): Promise<Buffer> {
  const parts: Buffer[] = []
  let n = 0
  for await (const c of s) {
    parts.push(c as Buffer)
    if ((n += (c as Buffer).length) > size) throw new Error('파일이 그사이 바뀌었습니다')
  }
  if (n !== size) throw new Error('파일을 끝까지 받지 못했습니다')
  return Buffer.concat(parts)
}

/** 정해진 크기로 잘라 낸다. 마지막 조각만 작다. 크기가 목록과 다르면 멈춘다 */
export async function* chunks(s: Readable, size: number, total: number): AsyncGenerator<{ part: Buffer; at: number }> {
  let parts: Buffer[] = []
  let n = 0
  let at = 0
  const out = () => {
    const part = Buffer.concat(parts)
    if (at + part.length > total) throw new Error('파일이 그사이 바뀌었습니다')
    const r = { part, at }
    at += part.length
    parts = []
    n = 0
    return r
  }
  for await (const c of s) {
    let b = c as Buffer
    while (n + b.length >= size) {
      parts.push(b.subarray(0, size - n))
      b = b.subarray(size - n)
      n = size
      yield out()
    }
    if (b.length) { parts.push(b); n += b.length }
  }
  if (n) yield out()
  if (at !== total) throw new Error('파일을 끝까지 받지 못했습니다')
}

/** ID로 항목을 가리키는 서비스 (Google Drive, Box). 폴더 목록을 잠깐 기억해 경로를 ID로 바꾼다 */
export type Entry = FileItem & { id: string; /** 바꿔 받아야 하는 문서의 형식 */ mime?: string }
export abstract class IdCloud extends CloudProvider {
  protected abstract rootId: string
  /** 폴더 안의 항목. path는 채우지 않아도 된다 */
  protected abstract children(id: string, signal?: AbortSignal): Promise<Omit<Entry, 'path'>[]>
  #kids = new Map<string, { at: number; list: Omit<Entry, 'path'>[] }>()

  protected async entries(id: string, fresh = false): Promise<Omit<Entry, 'path'>[]> {
    const c = this.#kids.get(id)
    if (!fresh && c && Date.now() - c.at < 15_000) return c.list
    const list = await this.children(id)
    this.#kids.set(id, { at: Date.now(), list })
    return list
  }

  /** 바꾼 뒤에는 기억한 목록을 버린다 */
  protected forget(): void {
    this.#kids.clear()
  }

  protected async resolve(path: string): Promise<Entry> {
    let at: Entry = { id: this.rootId, path: '/', name: '', isDir: true, size: 0, mtime: 0 }
    for (const name of path.split('/').filter(Boolean)) {
      if (!at.isDir) throw missing()
      const list = await this.entries(at.id)
      const hit = list.find((e) => e.name === name) ?? list.find((e) => e.name.toLowerCase() === name.toLowerCase())
      if (!hit) throw missing()
      at = { ...hit, path: under(at.path, hit.name) }
    }
    return at
  }

  async list(path: string, options: { offset?: number } = {}): Promise<FileList> {
    const dir = await this.resolve(path)
    if (!dir.isDir) throw missing()
    const items = (await this.entries(dir.id, true)).map(({ id: _i, mime: _m, ...e }) => ({ ...e, path: under(path, e.name) }))
    return { total: items.length, items: items.slice(options.offset ?? 0) }
  }

  async stat(path: string): Promise<FileItem> {
    const { id: _i, mime: _m, ...e } = await this.resolve(path)
    return e
  }
}
