// Synology DSM 7 이상 File Station.
// 명세: Synology File Station Official API. 로그인의 기기 기억 부분은 공식 문서에 없어 tools/probe.ts로 확인한다.
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { IncomingMessage } from 'node:http'
import { NasHttp, readJson, type Target } from './http.ts'
import type { Conflict, Download, FileItem, FileList, Job, ListOptions, NasProvider, UploadSource } from './types.ts'

const AUTH_ERRORS: Record<number, string> = {
  400: '계정이나 비밀번호가 맞지 않습니다',
  401: '사용할 수 없는 계정입니다',
  402: '이 계정에 권한이 없습니다',
  403: 'OTP를 입력해야 합니다',
  404: 'OTP가 맞지 않습니다',
  406: '이 계정은 DSM에서 2단계 인증을 먼저 설정해야 합니다',
  407: 'NAS가 이 컴퓨터의 접속을 차단했습니다',
  408: '비밀번호가 만료됐습니다',
  409: '비밀번호가 만료됐습니다',
  410: 'DSM에서 비밀번호를 먼저 바꿔야 합니다',
}
const ERRORS: Record<number, string> = {
  102: 'File Station을 사용할 수 없습니다',
  105: '권한이 없습니다',
  106: '로그인이 만료됐습니다',
  107: '다른 로그인 때문에 연결이 끊겼습니다',
  119: '로그인이 만료됐습니다',
  402: 'NAS가 바쁩니다. 잠시 후 다시 시도하세요',
  407: '권한이 없습니다',
  408: '파일이나 폴더가 없습니다',
  411: '읽기 전용입니다',
  412: '이름이 너무 깁니다',
  413: '이름이 너무 깁니다',
  414: '같은 이름이 이미 있습니다',
  415: '할당된 용량을 넘었습니다',
  416: 'NAS에 남은 공간이 없습니다',
  418: '쓸 수 없는 이름이나 경로입니다',
  419: '쓸 수 없는 이름입니다',
  900: '삭제하지 못했습니다',
  1000: '복사하지 못했습니다',
  1001: '이동하지 못했습니다',
  1002: '대상 폴더에서 오류가 났습니다',
  1003: '같은 이름이 이미 있습니다',
  1004: '파일과 폴더의 이름이 같아 덮어쓸 수 없습니다',
  1100: '폴더를 만들지 못했습니다',
  1200: '이름을 바꾸지 못했습니다',
  1805: '같은 이름이 이미 있습니다',
}
const SESSION_ENDED = new Set([106, 107, 119])

export class SynologyError extends Error {
  override name = 'SynologyError'
  api: string
  code: number
  /** 파일별 원인 코드 */
  details: number[]
  constructor(api: string, code: number, details: number[] = []) {
    const table = api === 'SYNO.API.Auth' ? AUTH_ERRORS : ERRORS
    const cause = details.map((d) => ERRORS[d]).find(Boolean)
    super(`${table[code] ?? 'NAS에서 오류가 났습니다'}${cause ? `: ${cause}` : ''} (${code})`)
    this.api = api
    this.code = code
    this.details = details
  }
}

export type Credentials = { account: string; password: string; otp?: string; deviceId?: string; deviceName?: string }
type ApiInfo = Record<string, { path: string; minVersion: number; maxVersion: number }>
type Params = Record<string, unknown>
type Reply = { success?: boolean; data?: Record<string, unknown>; error?: { code: number; errors?: unknown } }
type RawFile = { path: string; name: string; isdir: boolean; additional?: { size?: number; time?: { mtime?: number } } }

export class SynologyProvider implements NasProvider {
  #http: NasHttp
  #cred: Credentials
  #sid: string | undefined
  #login: Promise<void> | undefined
  #closed = false
  apis: ApiInfo = {}
  /** 로그인할 때 DSM이 준 기기 값. 저장해 두면 다음부터 OTP를 생략할 수 있다 */
  deviceId: string | undefined

  constructor(target: Target, credentials: Credentials) {
    this.#http = new NasHttp(target)
    this.#cred = { ...credentials }
    this.deviceId = credentials.deviceId
  }

  async connect(): Promise<void> {
    const q = new URLSearchParams({ api: 'SYNO.API.Info', version: '1', method: 'query', query: 'SYNO.API.Auth,SYNO.FileStation.' })
    this.apis = unwrap('SYNO.API.Info', await this.#json('/webapi/query.cgi', q)) as ApiInfo
    for (const api of ['SYNO.API.Auth', 'SYNO.FileStation.List']) if (!this.apis[api]) throw new SynologyError(api, 102)
    await this.#signIn()
  }

  async close(): Promise<void> {
    this.#closed = true
    const sid = this.#sid
    this.#sid = undefined
    try {
      if (sid) await this.#json(this.#path('SYNO.API.Auth'), new URLSearchParams({ api: 'SYNO.API.Auth', version: String(this.#version('SYNO.API.Auth', 7)), method: 'logout', session: 'FileStation', _sid: sid }))
    } catch {
      // 이미 끊긴 세션은 NAS에서 만료된다
    } finally {
      this.#http.close()
    }
  }

  async list(path: string, o: ListOptions = {}): Promise<FileList> {
    const common = { offset: o.offset ?? 0, limit: o.limit ?? 1000, additional: ['size', 'time'] }
    if (path === '/') {
      const d = await this.#call('SYNO.FileStation.List', 2, 'list_share', { ...common, additional: ['time'] })
      return { total: Number(d.total), items: (d.shares as RawFile[]).map(toItem) }
    }
    const d = await this.#call('SYNO.FileStation.List', 2, 'list', { ...common, folder_path: path, sort_by: o.sortBy ?? 'name', sort_direction: o.desc ? 'desc' : 'asc' })
    return { total: Number(d.total), items: (d.files as RawFile[]).map(toItem) }
  }

  async stat(path: string): Promise<FileItem> {
    const d = await this.#call('SYNO.FileStation.List', 2, 'getinfo', { path: [path], additional: ['size', 'time'] })
    const f = (d.files as (RawFile & { code?: number })[])[0]
    // 없는 파일은 오류 대신 항목 안에 code가 온다
    if (!f || f.code) throw new SynologyError('SYNO.FileStation.List', f?.code ?? 408)
    return toItem(f)
  }

  async mkdir(parent: string, name: string): Promise<void> {
    await this.#call('SYNO.FileStation.CreateFolder', 2, 'create', { folder_path: [parent], name: [safeName(name)], force_parent: false })
  }

  async rename(path: string, name: string): Promise<void> {
    await this.#call('SYNO.FileStation.Rename', 2, 'rename', { path: [path], name: [safeName(name)] })
  }

  async remove(paths: string[], job: Job = {}): Promise<void> {
    await this.#task('SYNO.FileStation.Delete', 2, { path: paths, accurate_progress: true, recursive: true }, 'processed_num', job)
  }

  async copyMove(paths: string[], dest: string, move: boolean, conflict: Conflict, job: Job = {}): Promise<void> {
    await this.#task('SYNO.FileStation.CopyMove', 3, {
      path: paths, dest_folder_path: dest, remove_src: move, accurate_progress: true,
      ...(conflict === 'error' ? {} : { overwrite: conflict === 'overwrite' }),
    }, 'processed_size', job)
  }

  async upload(dest: string, name: string, source: UploadSource, conflict: Conflict, job: Job = {}): Promise<void> {
    const api = 'SYNO.FileStation.Upload'
    const version = this.#version(api, 2)
    const overwrite = version === 2 ? String(conflict === 'overwrite') : conflict
    const fields: Record<string, string> = {
      api, version: String(version), method: 'upload', path: dest, create_parents: 'false',
      ...(conflict === 'error' ? {} : { overwrite }),
      ...(source.mtime === undefined ? {} : { mtime: String(Math.round(source.mtime)) }),
    }
    await this.#withSession(async (sid) => {
      const boundary = `----nasdrive${randomBytes(16).toString('hex')}`
      const parts = Object.entries(fields).map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)
      // 파일은 반드시 마지막 부분이어야 한다
      parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName(name).replaceAll('"', '%22')}"\r\nContent-Type: application/octet-stream\r\n\r\n`)
      const file = source.open()
      try {
        const res = await this.#http.send({
          method: 'POST', path: `${this.#path(api)}?${new URLSearchParams({ api, version: String(version), method: 'upload', _sid: sid })}`,
          headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
          body: { head: Buffer.from(parts.join('')), file, size: source.size, tail: Buffer.from(`\r\n--${boundary}--\r\n`) },
          signal: job.signal,
          // 다 보낸 뒤 NAS가 파일을 정리하는 동안 응답이 늦을 수 있다
          idleMs: 10 * 60_000,
          onSent: (n) => job.onProgress?.(n, source.size),
        })
        unwrap(api, await readJson(res))
      } finally {
        file.destroy()
      }
    })
  }

  async download(path: string, job: Job = {}, range?: { start: number; end?: number }): Promise<Download> {
    const api = 'SYNO.FileStation.Download'
    return this.#withSession(async (sid) => {
      const q = new URLSearchParams({ api, version: String(this.#version(api, 2)), method: 'download', path: JSON.stringify([path]), mode: '"download"', _sid: sid })
      const res = await this.#http.send({
        method: 'GET', path: `${this.#path(api)}?${q}`, signal: job.signal,
        headers: range ? { Range: `bytes=${range.start}-${range.end ?? ''}` } : {},
      })
      if (!isFile(res)) {
        if (res.statusCode === 404) {
          res.resume()
          throw new SynologyError(api, 408)
        }
        unwrap(api, await readJson(res))
        throw new Error('NAS가 파일 대신 다른 응답을 보냈습니다')
      }
      const length = res.headers['content-length']
      return { body: res, size: length === undefined ? undefined : Number(length), partial: res.statusCode === 206, ...(res.headers['content-range'] ? { range: res.headers['content-range'] } : {}) }
    })
  }

  // ---- 세션 ----

  #signIn(): Promise<void> {
    // 여러 작업이 동시에 만료를 만나도 로그인은 한 번만 한다
    this.#login ??= this.#doSignIn().finally(() => (this.#login = undefined))
    return this.#login
  }

  async #doSignIn(): Promise<void> {
    const api = 'SYNO.API.Auth'
    const c = this.#cred
    // 비밀번호는 주소가 아니라 본문으로 보낸다 (NAS와 프록시의 접속 기록에 남지 않게)
    const body = new URLSearchParams({
      api, version: String(this.#version(api, 7)), method: 'login', session: 'FileStation', format: 'sid', account: c.account, passwd: c.password,
      ...(c.otp ? { otp_code: c.otp } : {}),
      ...(c.deviceName ? { device_name: c.deviceName } : {}),
      ...(c.deviceName && c.otp ? { enable_device_token: 'yes' } : {}),
      ...(this.deviceId ? { device_id: this.deviceId } : {}),
    })
    const d = unwrap(api, await this.#json(this.#path(api), body))
    if (typeof d.sid !== 'string') throw new Error('DSM이 세션을 주지 않았습니다')
    this.#sid = d.sid
    // 버전에 따라 이름이 다르다
    const did = d.device_id ?? d.did
    if (typeof did === 'string' && did) this.deviceId = did
    // OTP는 한 번만 쓸 수 있다
    delete c.otp
  }

  async #withSession<T>(run: (sid: string) => Promise<T>): Promise<T> {
    if (this.#closed) throw new Error('연결이 닫혔습니다')
    if (!this.#sid) await this.#signIn()
    const sid = this.#sid!
    try {
      return await run(sid)
    } catch (e) {
      if (!(e instanceof SynologyError) || !SESSION_ENDED.has(e.code)) throw e
      if (this.#sid === sid) await this.#signIn()
      return run(this.#sid!)
    }
  }

  // ---- 요청 ----

  #version(api: string, want: number): number {
    const a = this.apis[api]
    if (!a) throw new SynologyError(api, 102)
    return Math.max(a.minVersion, Math.min(a.maxVersion, want))
  }

  #path(api: string): string {
    const p = this.apis[api]?.path
    if (!p || !/^[\w./-]+$/.test(p)) throw new SynologyError(api, 102)
    return `/webapi/${p}`
  }

  async #json(path: string, body: URLSearchParams, signal?: AbortSignal): Promise<unknown> {
    return readJson(await this.#http.send({ method: 'POST', path, signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: Buffer.from(body.toString()) }))
  }

  #call(api: string, version: number, method: string, params: Params, signal?: AbortSignal): Promise<Record<string, unknown>> {
    return this.#withSession(async (_sid) => {
      const body = new URLSearchParams({ api, version: String(this.#version(api, version)), method, _sid })
      for (const [k, v] of Object.entries(params)) body.set(k, JSON.stringify(v))
      return unwrap(api, await this.#json(this.#path(api), body, signal))
    })
  }

  /** 복사, 이동, 삭제는 NAS가 뒤에서 처리한다. 끝날 때까지 물어보고, 취소하면 NAS의 작업도 멈춘다 */
  async #task(api: string, version: number, params: Params, doneKey: string, job: Job): Promise<void> {
    job.signal?.throwIfAborted()
    const { taskid } = await this.#call(api, version, 'start', params)
    let finished = false
    try {
      for (let wait = 100; ; wait = Math.min(wait * 2, 1000)) {
        await sleep(wait, undefined, { signal: job.signal })
        const s = await this.#call(api, version, 'status', { taskid }, job.signal)
        if (Number(s.total) >= 0) job.onProgress?.(Number(s[doneKey] ?? 0), Number(s.total))
        if (!s.finished) continue
        finished = true
        const failed = errorCodes(s.errors)
        if (failed.length) throw new SynologyError(api, failed[0]!, failed.slice(1))
        return
      }
    } finally {
      if (!finished) await this.#call(api, version, 'stop', { taskid }).catch(() => {})
    }
  }
}

function errorCodes(errors: unknown): number[] {
  if (!Array.isArray(errors)) return []
  return errors.map((e) => Number((e as { code?: unknown })?.code)).filter(Number.isFinite)
}

function unwrap(api: string, reply: unknown): Record<string, unknown> {
  const r = reply as Reply
  if (r?.success) return r.data ?? {}
  throw new SynologyError(api, r?.error?.code ?? 100, errorCodes(r?.error?.errors))
}

function isFile(res: IncomingMessage): boolean {
  return (res.statusCode === 200 || res.statusCode === 206) && res.headers['content-disposition'] !== undefined
}

function toItem(f: RawFile): FileItem {
  return { path: f.path, name: f.name, isDir: f.isdir, size: f.isdir ? 0 : (f.additional?.size ?? 0), mtime: (f.additional?.time?.mtime ?? 0) * 1000 }
}

/** Mac의 분리된 한글(NFD)을 합치고, 경로로 해석될 이름을 막는다 */
function safeName(name: string): string {
  const n = name.normalize('NFC')
  if (!n || n === '.' || n === '..' || /[/\x00-\x1f]/.test(n)) throw new SynologyError('SYNO.FileStation', 419)
  return n
}

