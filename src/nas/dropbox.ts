// Dropbox 개인 계정 (API v2). 경로로 항목을 가리킨다. 큰 파일은 나눠 올린다.
import { chunks, CloudProvider, common, download, nameOf, parentOf, rangeHeader, under, type CloudOptions } from './cloud.ts'
import { LoginError } from './oauth.ts'
import { space, type Space } from './types.ts'
import type { Conflict, Download, FileItem, FileList, Job, UploadSource } from './types.ts'

export const DROPBOX = {
  authorize: 'https://www.dropbox.com/oauth2/authorize',
  token: 'https://api.dropboxapi.com/oauth2/token',
  api: 'https://api.dropboxapi.com/2',
  content: 'https://content.dropboxapi.com/2',
  // 권한은 Dropbox 앱 설정에서 고른다
  scope: '',
  extra: { token_access_type: 'offline' },
}
/** 나눠 올리는 크기. 4 MiB의 배수 */
const CHUNK = 8 * 1024 * 1024

type Meta = { '.tag': 'file' | 'folder' | 'deleted'; name: string; path_display?: string; size?: number; client_modified?: string; server_modified?: string }

/** 헤더에는 ASCII만 넣을 수 있다. 한글 경로는 \uXXXX로 바꾼다 */
const arg = (x: unknown) => JSON.stringify(x).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
/** Dropbox는 맨 위를 빈 글자로 쓴다 */
const dbx = (path: string) => (path === '/' ? '' : path)
/** 초 단위까지만 받는다 */
const when = (ms?: number) => (ms ? new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z') : undefined)

export class DropboxProvider extends CloudProvider {
  #api: string
  #content: string

  constructor(o: CloudOptions) {
    super(o)
    this.#api = o.base ? `${o.base}/2` : DROPBOX.api
    this.#content = o.base ? `${o.base}/content/2` : DROPBOX.content
  }

  #rpc<T>(route: string, body: unknown, signal?: AbortSignal): Promise<T> {
    // 인자가 없는 요청은 null을 보낸다
    return this.json<T>(`${this.#api}/${route}`, { method: 'POST', json: body ?? null, ...(signal ? { signal } : {}) })
  }

  async connect(): Promise<void> {
    const me = await this.#rpc<{ email?: string; name?: { display_name?: string } }>('users/get_current_account', null)
    this.account = me.email || me.name?.display_name || ''
  }

  async space(): Promise<Space | undefined> {
    // 팀 계정은 팀 전체의 할당량과 사용량이다
    const r = await this.#rpc<{ used?: number; allocation?: { allocated?: number; used?: number } }>('users/get_space_usage', null)
    const used = r.allocation?.used ?? r.used
    return space(r.allocation?.allocated, Number(r.allocation?.allocated) - Number(used))
  }

  async list(path: string, options: { offset?: number } = {}): Promise<FileList> {
    const items: FileItem[] = []
    let r = await this.#rpc<{ entries: Meta[]; cursor: string; has_more: boolean }>('files/list_folder', { path: dbx(path), limit: 2000 })
    for (;;) {
      for (const e of r.entries) if (e['.tag'] !== 'deleted') items.push(file(path, e))
      if (!r.has_more) break
      r = await this.#rpc('files/list_folder/continue', { cursor: r.cursor })
    }
    return { total: items.length, items: items.slice(options.offset ?? 0) }
  }

  async stat(path: string): Promise<FileItem> {
    if (path === '/') return { path: '/', name: '', isDir: true, size: 0, mtime: 0 }
    return file(parentOf(path), await this.#rpc<Meta>('files/get_metadata', { path }))
  }

  async mkdir(at: string, name: string): Promise<void> {
    await this.#rpc('files/create_folder_v2', { path: under(at, name), autorename: false })
  }

  async rename(path: string, name: string): Promise<void> {
    const to = under(parentOf(path), name)
    // 대소문자만 바꾸는 것은 Dropbox가 받지 않는다. 잠깐 다른 이름을 거친다
    if (to.toLowerCase() === path.toLowerCase() && to !== path) {
      const step = under(parentOf(path), `.${name}.nasdrive-rename`)
      await this.#rpc('files/move_v2', { from_path: path, to_path: step, autorename: false })
      return void (await this.#rpc('files/move_v2', { from_path: step, to_path: to, autorename: false }))
    }
    await this.#rpc('files/move_v2', { from_path: path, to_path: to, autorename: false })
  }

  protected async trash(path: string, signal?: AbortSignal): Promise<void> {
    // 지운 항목은 Dropbox에서 일정 기간 되살릴 수 있다
    await this.#rpc('files/delete_v2', { path }, signal)
  }

  protected async moveInto(path: string, dest: string, signal?: AbortSignal): Promise<void> {
    await this.#rpc('files/move_v2', { from_path: path, to_path: under(dest, nameOf(path)), autorename: false }, signal)
  }

  protected async copyInto(path: string, dest: string, signal?: AbortSignal): Promise<void> {
    await this.#rpc('files/copy_v2', { from_path: path, to_path: under(dest, nameOf(path)), autorename: false }, signal)
  }

  async upload(dest: string, name: string, source: UploadSource, conflict: Conflict, job: Job = {}): Promise<void> {
    const path = under(dest, name)
    if ((await this.room(path, conflict)) === false) return
    const commit = { path, mode: conflict === 'overwrite' ? 'overwrite' : 'add', autorename: false, mute: true, ...(source.mtime ? { client_modified: when(source.mtime) } : {}) }
    const send = (route: string, a: unknown, body: Buffer) => this.json<{ session_id?: string }>(`${this.#content}/${route}`, {
      method: 'POST', headers: { 'Dropbox-API-Arg': arg(a), 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(body), stream: true, ...(job.signal ? { signal: job.signal } : {}),
    })
    let session = ''
    let sent = 0
    for await (const { part, at } of chunks(source.open(), this.o.chunk ?? CHUNK, source.size)) {
      const last = at + part.length === source.size
      if (!session && last) await send('files/upload', commit, part) // 한 조각이면 한 번에 올린다
      else if (!session) session = (await send('files/upload_session/start', { close: false }, part)).session_id ?? ''
      else if (last) await send('files/upload_session/finish', { cursor: { session_id: session, offset: at }, commit }, part)
      else await send('files/upload_session/append_v2', { cursor: { session_id: session, offset: at }, close: false }, part)
      sent = at + part.length
      job.onProgress?.(sent, source.size)
    }
    if (source.size === 0) await send('files/upload', commit, Buffer.alloc(0))
  }

  async download(path: string, job: Job = {}, range?: { start: number; end?: number }): Promise<Download> {
    return download(await this.call(`${this.#content}/files/download`, { method: 'POST', headers: { 'Dropbox-API-Arg': arg({ path }), ...rangeHeader(range) }, stream: true, ...(job.signal ? { signal: job.signal } : {}) }))
  }

  async thumbnail(path: string, job: Job = {}): Promise<Download> {
    return download(await this.call(`${this.#content}/files/get_thumbnail_v2`, {
      method: 'POST', headers: { 'Dropbox-API-Arg': arg({ resource: { '.tag': 'path', path }, format: 'jpeg', size: 'w1024h768' }) }, stream: true, ...(job.signal ? { signal: job.signal } : {}),
    }))
  }

  protected async failure(res: Response): Promise<Error> {
    const text = await res.text().catch(() => '')
    let summary = ''
    try {
      summary = (JSON.parse(text) as { error_summary?: string }).error_summary ?? ''
    } catch {
      summary = text
    }
    if (res.status === 401) return new LoginError('다시 로그인하세요')
    if (res.status === 409) {
      if (/not_found/.test(summary)) return common(404)
      if (/conflict/.test(summary)) return common(409)
      if (/insufficient_space/.test(summary)) return common(507)
      if (/no_write_permission|restricted_content/.test(summary)) return common(403)
      return common(400)
    }
    return common(res.status)
  }
}

function file(dir: string, e: Meta): FileItem {
  const isDir = e['.tag'] === 'folder'
  const t = Date.parse(e.client_modified ?? e.server_modified ?? '')
  return { path: under(dir, e.name), name: e.name, isDir, size: isDir ? 0 : (e.size ?? 0), mtime: Number.isFinite(t) ? t : 0 }
}
