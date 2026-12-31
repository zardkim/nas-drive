// Synology DSM 7 이상 File Station.
// 명세: Synology File Station Official API. 로그인의 기기 기억 부분은 공식 문서에 없어 tools/probe.ts로 확인한다.
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { IncomingMessage } from 'node:http'
import { Readable } from 'node:stream'
import { HttpError, NasHttp, readJson, type Target } from './http.ts'
import { space, type Conflict, type Download, type FileItem, type FileList, type Job, type ListOptions, type NasProvider, type Space, type UploadSource } from './types.ts'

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
/** 파일을 달라고 하는 방법. 앞의 것이 공식 문서의 예와 같다 */
const WAYS = ['get', 'post', 'cookie'] as const
type Way = (typeof WAYS)[number]
class NotFileError extends Error {
  override name = 'NotFileError'
}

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

/** sid: 지난번에 앱을 끌 때 남겨 둔 세션. 아직 살아 있으면 로그인하지 않는다 */
export type Credentials = { account: string; password: string; otp?: string; deviceId?: string; deviceName?: string; sid?: string }
export type ApiInfo = Record<string, { path: string; minVersion: number; maxVersion: number }>
type Params = Record<string, unknown>
type Reply = { success?: boolean; data?: Record<string, unknown>; error?: { code: number; errors?: unknown } }
type RawFile = { path: string; name: string; isdir: boolean; additional?: { size?: number; time?: { mtime?: number } } }

/** 로그인 정보를 보내지 않고 DSM이 맞는지만 본다 */
export async function isDsm(target: Target, ms = 6000): Promise<boolean> {
  const http = new NasHttp(target)
  try {
    const q = new URLSearchParams({ api: 'SYNO.API.Info', version: '1', method: 'query', query: 'SYNO.API.Auth' })
    const r = (await readJson(await http.send({ method: 'GET', path: `/webapi/query.cgi?${q}`, signal: AbortSignal.timeout(ms) }))) as Reply
    return r?.success === true && r.data?.['SYNO.API.Auth'] !== undefined
  } catch {
    return false
  } finally {
    http.close()
  }
}

export class SynologyProvider implements NasProvider {
  #http: NasHttp
  #cred: Credentials
  #sid: string | undefined
  #login: Promise<void> | undefined
  #closed = false
  #way: Way = 'get'
  apis: ApiInfo = {}
  /** 로그인할 때 DSM이 준 기기 값. 저장해 두면 다음부터 OTP를 생략할 수 있다 */
  deviceId: string | undefined

  /** 지난번 연결에서 받은 API 목록. 있으면 묻지 않고 바로 로그인한다 */
  #known: ApiInfo | undefined
  constructor(target: Target, credentials: Credentials, known?: ApiInfo) {
    this.#known = known
    this.#http = new NasHttp(target)
    this.#cred = { ...credentials }
    this.deviceId = credentials.deviceId
  }

  /** 이번 연결에서 지난 세션을 다시 썼는지 */
  reused = false

  async connect(): Promise<void> {
    const sid = this.#cred.sid
    delete this.#cred.sid
    if (this.#known) {
      this.apis = this.#known
      try {
        return await this.#start(sid)
      } catch (e) {
        // DSM이 업데이트돼 API가 바뀌었으면 다시 묻는다. 비밀번호가 틀린 것은 다시 보내지 않는다
        if (!(e instanceof SynologyError) || ![102, 103, 104].includes(e.code)) throw e
      }
    }
    const q = new URLSearchParams({ api: 'SYNO.API.Info', version: '1', method: 'query', query: 'SYNO.API.Auth,SYNO.FileStation.' })
    this.apis = unwrap('SYNO.API.Info', await this.#json('/webapi/query.cgi', q)) as ApiInfo
    for (const api of ['SYNO.API.Auth', 'SYNO.FileStation.List']) if (!this.apis[api]) throw new SynologyError(api, 102)
    await this.#start(sid)
  }

  /** 남겨 둔 세션이 있으면 그것으로 한 번 물어본다. 끝난 세션이면 #call이 로그인해서 다시 묻는다 */
  async #start(sid: string | undefined): Promise<void> {
    if (!sid) return this.#signIn()
    this.#sid = sid
    await this.#call('SYNO.FileStation.List', 2, 'list_share', { offset: 0, limit: 1, additional: ['time'] })
    this.reused = this.#sid === sid
  }

  /** 로그아웃하지 않고 닫는다. 다음에 켤 때 이 세션을 다시 쓴다 */
  keep(): string | undefined {
    const sid = this.#sid
    this.#closed = true
    this.#sid = undefined
    this.#http.close()
    return sid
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

  /** 공유 폴더가 있는 볼륨의 공간 */
  async space(path: string): Promise<Space | undefined> {
    const name = path.split('/')[1]
    if (!name) return undefined
    const d = await this.#call('SYNO.FileStation.List', 2, 'list_share', { offset: 0, limit: 1000, additional: ['volume_status'] })
    const v = (d.shares as (RawFile & { additional?: { volume_status?: { totalspace?: number; freespace?: number } } })[]).find((s) => s.name === name)?.additional?.volume_status
    return space(v?.totalspace, v?.freespace)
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
    // 목록은 잘 보이는데 파일만 못 읽는 NAS와 프록시가 있다. 되는 방법을 찾으면 다음부터 그것을 먼저 쓴다
    let first: unknown
    for (const way of [this.#way, ...WAYS.filter((w) => w !== this.#way)]) {
      try {
        const d = await this.#read(way, path, job, range)
        this.#way = way
        return d
      } catch (e) {
        if (job.signal?.aborted || !(e instanceof SynologyError || e instanceof HttpError || e instanceof NotFileError)) throw e
        if (e instanceof SynologyError && e.api === 'SYNO.API.Auth') throw e
        first ??= e
      }
    }
    throw first
  }

  async #read(way: Way, path: string, job: Job, range?: { start: number; end?: number }): Promise<Download> {
    const res = await this.#withSession(async (sid) => {
      const res = await this.#file('SYNO.FileStation.Download', 'download', way, sid, { path: JSON.stringify([path]), mode: way === 'cookie' ? '"open"' : '"download"' }, job, range)
      return { res, body: await fileBody('SYNO.FileStation.Download', path, res) }
    })
    const { headers, statusCode } = res.res
    const length = headers['content-length'] === undefined ? undefined : Number(headers['content-length'])
    // 일부만 달라고 했는데 전체를 보내면 필요한 부분만 골라낸다
    if (range && statusCode === 200 && length) {
      if (range.start >= length) {
        res.body.destroy()
        throw new HttpError(416)
      }
      const end = Math.min(range.end ?? length - 1, length - 1)
      const body = range.start === 0 && end === length - 1 ? res.body : slice(res.body, range.start, end)
      return { body, size: end - range.start + 1, partial: true, range: `bytes ${range.start}-${end}/${length}` }
    }
    if (range?.start && statusCode === 200) {
      res.body.destroy()
      throw new NotFileError('NAS가 파일의 중간부터 보내지 못합니다')
    }
    return { body: res.body, size: length, partial: statusCode === 206, ...(headers['content-range'] ? { range: headers['content-range'] } : {}) }
  }

  async thumbnail(path: string, job: Job = {}): Promise<Download> {
    const api = 'SYNO.FileStation.Thumb'
    return this.#withSession(async (sid) => {
      const res = await this.#file(api, 'get', 'post', sid, { path: JSON.stringify(path), size: '"large"' }, job)
      const body = await fileBody(api, '', res)
      const length = res.headers['content-length']
      return { body, size: length === undefined ? undefined : Number(length), partial: false }
    })
  }

  /** 파일을 달라는 요청. 공백을 +로 적으면 그대로 +로 읽는 곳이 있어 %20으로 적는다 */
  #file(api: string, method: string, way: Way, sid: string, params: Record<string, string>, job: Job, range?: { start: number; end?: number }): Promise<IncomingMessage> {
    const q = new URLSearchParams({ api, version: String(this.#version(api, 2)), method, ...params, ...(way === 'cookie' ? {} : { _sid: sid }) }).toString().replaceAll('+', '%20')
    return this.#http.send({
      ...(way === 'post' ? { method: 'POST', path: this.#path(api), body: Buffer.from(q) } : { method: 'GET', path: `${this.#path(api)}?${q}` }),
      signal: job.signal, ...(job.patient ? { idleMs: 0 } : {}),
      headers: {
        'Accept-Encoding': 'identity', ...(way === 'post' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...(way === 'cookie' ? { Cookie: `id=${sid}` } : {}),
        ...(range ? { Range: `bytes=${range.start}-${range.end ?? ''}` } : {}),
      },
    })
  }

  async diagnose(): Promise<string[]> {
    const out = [`버전: ${['Auth', 'FileStation.List', 'FileStation.Download', 'FileStation.Thumb'].map((n) => `${n.split('.').pop()} ${this.apis[n === 'Auth' ? 'SYNO.API.Auth' : `SYNO.${n}`]?.maxVersion ?? '없음'}`).join(', ')}`]
    const why = (e: unknown) => (e instanceof SynologyError ? `오류 ${e.code}` : e instanceof HttpError ? `HTTP ${e.status}` : e instanceof NotFileError ? e.message : `연결 문제 ${(e as { code?: string }).code ?? ''}`)
    // 이미지가 있으면 이미지로, 없으면 아무 파일로 시험한다
    const image = /\.(jpe?g|png)$/i
    let file: FileItem | undefined
    const dirs = ['/']
    for (let n = 0; n < 60 && dirs.length && !(file && image.test(file.name)); n++) {
      try {
        const { items } = await this.list(dirs.shift()!, { limit: 300 })
        const files = items.filter((i) => !i.isDir && i.size > 0)
        file = files.find((i) => image.test(i.name)) ?? file ?? files[0]
        dirs.push(...items.filter((i) => i.isDir && !/^[@#]/.test(i.name)).map((i) => i.path))
      } catch (e) {
        out.push(`폴더 목록: ${why(e)}`)
      }
    }
    if (!file) return [...out, '시험할 파일을 찾지 못했습니다']
    out.push(`시험한 파일: ${image.test(file.name) ? '이미지' : '다른 종류'}, ${file.size}바이트`)
    for (const way of WAYS) {
      for (const range of [undefined, { start: 1, end: 10 }]) {
        const stop = new AbortController()
        const label = `${{ get: '주소로 요청', post: '본문으로 요청', cookie: '쿠키로 요청' }[way]}${range ? `, ${'일부만'}` : ''}`
        try {
          const path = file.path
          const line = await this.#withSession(async (sid) => {
            const res = await this.#file('SYNO.FileStation.Download', 'download', way, sid, { path: JSON.stringify([path]), mode: way === 'cookie' ? '"open"' : '"download"' }, { signal: stop.signal }, range)
            const h = res.headers
            const info = `HTTP ${res.statusCode}, ${h['content-type'] ?? '종류 없음'}, 크기 ${h['content-length'] ?? '없음'}, 첨부 표시 ${h['content-disposition'] ? '있음' : '없음'}`
            const body = await fileBody('SYNO.FileStation.Download', path, res).catch((e) => { throw e instanceof SynologyError && SESSION_ENDED.has(e.code) ? e : new NotFileError(`${info}, ${why(e)}`) })
            body.on('error', () => {}).destroy()
            return info
          })
          out.push(`${label}: 정상 (${line})`)
        } catch (e) {
          out.push(`${label}: 실패 (${why(e)})`)
        }
        stop.abort()
      }
    }
    try {
      const d = await this.thumbnail(file.path)
      d.body.on('error', () => {}).destroy()
      out.push('미리보기: 정상')
    } catch (e) {
      out.push(`미리보기: 실패 (${why(e)})`)
    }
    return out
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

const SMALL = 64 * 1024
/** 파일이면 본문을, 파일 대신 온 오류면 그 오류를 던진다 */
async function fileBody(api: string, path: string, res: IncomingMessage): Promise<Readable> {
  if (res.statusCode !== 200 && res.statusCode !== 206) {
    const head = /json/.test(res.headers['content-type'] ?? '') ? await text(res) : undefined
    res.on('error', () => {}).resume()
    const reply = head && parse(head)
    if (reply) unwrap(api, reply)
    throw res.statusCode === 404 && api.endsWith('Download') ? new SynologyError(api, 408) : new HttpError(res.statusCode ?? 0)
  }
  if (res.headers['content-disposition'] !== undefined) return res
  // 첨부 표시를 지우는 프록시가 있다. DSM의 오류와 프록시의 안내 페이지만 걸러 낸다
  const type = res.headers['content-type'] ?? ''
  if (/html/.test(type) && !/\.(html?|xhtml)$/i.test(path)) {
    res.on('error', () => {}).resume()
    throw new NotFileError('NAS 대신 다른 서버가 안내 페이지를 보냈습니다. 프록시 설정을 확인하세요')
  }
  if (Number(res.headers['content-length'] ?? 0) > SMALL) return res
  // 종류 표시는 믿지 않는다. '{'로 시작하면 DSM의 오류인지 앞부분을 보고, 아니면 그대로 이어서 보낸다
  const parts: Buffer[] = []
  let n = 0
  const it = res[Symbol.asyncIterator]() as AsyncIterator<Buffer>
  let ended = false
  while (n < SMALL) {
    const c = await it.next()
    if ((ended = !!c.done)) break
    parts.push(c.value)
    n += c.value.length
    if (parts[0]![0] !== 0x7b) break
  }
  const reply = ended ? parse(Buffer.concat(parts).toString('utf8')) : undefined
  if (reply) unwrap(api, reply)
  return Readable.from((async function* () {
    try {
      yield* parts
      for (let c = ended ? undefined : await it.next(); c && !c.done; c = await it.next()) yield c.value
    } finally {
      res.destroy()
    }
  })(), { objectMode: false })
}
async function text(res: IncomingMessage): Promise<string> {
  const parts: Buffer[] = []
  for await (const c of res) if (parts.push(c as Buffer) > 100) break
  return Buffer.concat(parts).toString('utf8')
}
/** DSM의 실패 응답일 때만 돌려준다. 내용이 JSON인 파일과 헷갈리지 않는다 */
function parse(s: string): Reply | undefined {
  try {
    const r = JSON.parse(s) as Reply
    return r?.success === false && typeof r.error?.code === 'number' ? r : undefined
  } catch {
    return undefined
  }
}
function slice(body: Readable, start: number, end: number): Readable {
  return Readable.from((async function* () {
    let at = 0
    for await (const c of body as AsyncIterable<Buffer>) {
      const part = c.subarray(Math.max(0, start - at), Math.max(0, end + 1 - at))
      at += c.length
      if (part.length) yield part
      if (at > end) return
    }
  })(), { objectMode: false })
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

