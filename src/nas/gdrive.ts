// Google Drive 개인 계정 (Drive API v3). 항목을 ID로 가리키고, 한 폴더에 같은 이름이 여럿 있을 수 있다.
// Google 문서, 시트, 슬라이드는 Office 파일로 바꿔 받는다.
import { chunks, common, download, exists, IdCloud, missing, nameOf, parentOf, rangeHeader, under, type CloudOptions, type Entry } from './cloud.ts'
import { LoginError, network } from './oauth.ts'
import { space, type Space } from './types.ts'
import type { Conflict, Download, Job, UploadSource } from './types.ts'

export const GOOGLE = {
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  api: 'https://www.googleapis.com/drive/v3',
  upload: 'https://www.googleapis.com/upload/drive/v3',
  scope: 'https://www.googleapis.com/auth/drive',
  // refresh 토큰을 받으려면 매번 동의 화면을 거쳐야 한다
  extra: { access_type: 'offline', prompt: 'consent' },
}
/** 나눠 올리는 크기. 256 KiB의 배수 */
const CHUNK = 8 * 1024 * 1024
const FOLDER = 'application/vnd.google-apps.folder'
/** Google 문서는 내용이 없어 이 형식으로 바꿔 받는다 */
const EXPORT: Record<string, [ext: string, mime: string]> = {
  'application/vnd.google-apps.document': ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  'application/vnd.google-apps.spreadsheet': ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  'application/vnd.google-apps.presentation': ['.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  'application/vnd.google-apps.drawing': ['.png', 'image/png'],
}
type File = { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string }

export class GoogleDriveProvider extends IdCloud {
  protected rootId = 'root'
  #api: string
  #upload: string

  constructor(o: CloudOptions) {
    super(o)
    this.#api = o.base ? `${o.base}/drive/v3` : GOOGLE.api
    this.#upload = o.base ? `${o.base}/upload/drive/v3` : GOOGLE.upload
  }

  async connect(): Promise<void> {
    const me = await this.json<{ user?: { emailAddress?: string; displayName?: string } }>(`${this.#api}/about?fields=user(emailAddress,displayName)`)
    this.account = me.user?.emailAddress || me.user?.displayName || ''
  }

  async space(): Promise<Space | undefined> {
    // 한도가 없는 계정은 limit이 없다
    const { storageQuota: q } = await this.json<{ storageQuota?: { limit?: string; usage?: string } }>(`${this.#api}/about?fields=storageQuota(limit,usage)`)
    return space(q?.limit, Number(q?.limit) - Number(q?.usage))
  }

  protected async children(id: string): Promise<Omit<Entry, 'path'>[]> {
    const out: Omit<Entry, 'path'>[] = []
    let token = ''
    do {
      const q = new URLSearchParams({ q: `'${id.replace(/['\\]/g, '\\$&')}' in parents and trashed = false`, fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime)', pageSize: '1000', ...(token ? { pageToken: token } : {}) })
      const r = await this.json<{ files: File[]; nextPageToken?: string }>(`${this.#api}/files?${q}`)
      for (const f of r.files) {
        const e = entry(f)
        if (e) out.push(e)
      }
      token = r.nextPageToken ?? ''
    } while (token)
    return out
  }

  async mkdir(at: string, name: string): Promise<void> {
    // Google Drive는 같은 이름을 막지 않는다. 다른 NAS처럼 먼저 막는다
    if (await this.find(under(at, name))) throw exists()
    const dir = await this.resolve(at)
    this.forget()
    await this.call(`${this.#api}/files`, { method: 'POST', json: { name, mimeType: FOLDER, parents: [dir.id] } })
  }

  async rename(path: string, name: string): Promise<void> {
    if (name.toLowerCase() !== nameOf(path).toLowerCase() && (await this.find(under(parentOf(path), name)))) throw exists()
    const e = await this.resolve(path)
    this.forget()
    // 바꿔 받는 문서는 붙여 보여 준 확장자를 떼고 저장한다
    const ext = e.mime ? EXPORT[e.mime]?.[0] : undefined
    await this.call(`${this.#api}/files/${e.id}`, { method: 'PATCH', json: { name: ext && name.endsWith(ext) ? name.slice(0, -ext.length) : name } })
  }

  protected async trash(path: string, signal?: AbortSignal): Promise<void> {
    // 휴지통으로 보낸다. Google Drive에서 30일 동안 되살릴 수 있다
    const e = await this.resolve(path)
    this.forget()
    await this.call(`${this.#api}/files/${e.id}`, { method: 'PATCH', json: { trashed: true }, ...(signal ? { signal } : {}) })
  }

  protected async moveInto(path: string, dest: string, signal?: AbortSignal): Promise<void> {
    const [e, from, to] = [await this.resolve(path), await this.resolve(parentOf(path)), await this.resolve(dest)]
    this.forget()
    await this.call(`${this.#api}/files/${e.id}?addParents=${encodeURIComponent(to.id)}&removeParents=${encodeURIComponent(from.id)}`, { method: 'PATCH', json: {}, ...(signal ? { signal } : {}) })
  }

  protected async copyInto(path: string, dest: string, signal?: AbortSignal): Promise<void> {
    const [e, to] = [await this.resolve(path), await this.resolve(dest)]
    this.forget()
    if (!e.isDir) return void (await this.call(`${this.#api}/files/${e.id}/copy`, { method: 'POST', json: { parents: [to.id] }, ...(signal ? { signal } : {}) }))
    // 폴더는 복사할 수 없어 새로 만들고 안의 것을 하나씩 복사한다
    await this.call(`${this.#api}/files`, { method: 'POST', json: { name: e.name, mimeType: FOLDER, parents: [to.id] } })
    const target = under(dest, e.name)
    for (const c of (await this.list(path)).items) await this.copyInto(c.path, target, signal)
  }

  async upload(dest: string, name: string, source: UploadSource, conflict: Conflict, job: Job = {}): Promise<void> {
    const there = await this.room(under(dest, name), conflict)
    if (there === false) return
    if (there?.isDir) throw exists()
    const dir = await this.resolve(dest)
    const old = there ? await this.resolve(there.path) : undefined
    if (old?.mime) throw exists() // Google 문서는 덮어쓰지 않는다
    const modifiedTime = source.mtime ? new Date(source.mtime).toISOString() : undefined
    this.forget()
    // 덮어쓸 때는 같은 파일의 내용만 바꾼다
    const start = await this.call(old ? `${this.#upload}/files/${old.id}?uploadType=resumable` : `${this.#upload}/files?uploadType=resumable`, {
      method: old ? 'PATCH' : 'POST', json: old ? { ...(modifiedTime ? { modifiedTime } : {}) } : { name, parents: [dir.id], ...(modifiedTime ? { modifiedTime } : {}) },
      headers: { 'X-Upload-Content-Length': String(source.size) },
    })
    const session = start.headers.get('location')
    if (!session) throw new Error('클라우드가 요청을 거절했습니다')
    const put = async (body: Uint8Array<ArrayBuffer>, range: string) => {
      let r: Response
      try {
        r = await fetch(session, { method: 'PUT', headers: { 'Content-Range': range }, body, redirect: 'manual', ...(job.signal ? { signal: job.signal } : {}) })
      } catch (e) {
        throw network(e)
      }
      // 308: 이 조각을 받았고 다음 조각을 기다린다
      if (!r.ok && r.status !== 308) throw await this.failure(r)
    }
    if (source.size === 0) return put(new Uint8Array(0), 'bytes */0')
    for await (const { part, at } of chunks(source.open(), this.o.chunk ?? CHUNK, source.size)) {
      await put(new Uint8Array(part), `bytes ${at}-${at + part.length - 1}/${source.size}`)
      job.onProgress?.(at + part.length, source.size)
    }
  }

  async download(path: string, job: Job = {}, range?: { start: number; end?: number }): Promise<Download> {
    const e = await this.resolve(path)
    if (e.isDir) throw missing()
    const signal = job.signal ? { signal: job.signal } : {}
    const as = e.mime ? EXPORT[e.mime] : undefined
    // 바꿔 받는 문서는 일부만 받을 수 없다. 처음부터 준다
    if (as) return download(await this.call(`${this.#api}/files/${e.id}/export?mimeType=${encodeURIComponent(as[1])}`, { stream: true, ...signal }))
    return download(await this.call(`${this.#api}/files/${e.id}?alt=media`, { headers: rangeHeader(range), stream: true, ...signal }))
  }

  async thumbnail(path: string, job: Job = {}): Promise<Download> {
    const e = await this.resolve(path)
    const link = (await this.json<{ thumbnailLink?: string }>(`${this.#api}/files/${e.id}?fields=thumbnailLink`)).thumbnailLink
    if (!link) throw missing()
    // 크게 달라고 주소 끝의 크기를 바꾼다
    return download(await this.call(link.replace(/=s\d+$/, '=s1024'), { stream: true, ...(job.signal ? { signal: job.signal } : {}) }))
  }

  protected async busy(res: Response): Promise<boolean> {
    if (res.status === 429 || res.status === 503) return true
    if (res.status !== 403) return false
    const j = (await res.clone().json().catch(() => ({}))) as { error?: { errors?: { reason?: string }[] } }
    return !!j.error?.errors?.some((x) => /rateLimitExceeded/.test(x.reason ?? ''))
  }

  protected async failure(res: Response): Promise<Error> {
    const j = (await res.json().catch(() => ({}))) as { error?: { errors?: { reason?: string }[] } }
    if (res.status === 401) return new LoginError('다시 로그인하세요')
    if (j.error?.errors?.some((x) => x.reason === 'storageQuotaExceeded')) return common(507)
    return common(res.status)
  }
}

function entry(f: File): Omit<Entry, 'path'> | undefined {
  const t = Date.parse(f.modifiedTime ?? '')
  const mtime = Number.isFinite(t) ? t : 0
  if (f.mimeType === FOLDER) return { id: f.id, name: f.name, isDir: true, size: 0, mtime }
  if (!f.mimeType.startsWith('application/vnd.google-apps.')) return { id: f.id, name: f.name, isDir: false, size: Number(f.size ?? 0), mtime }
  // 설문지, 바로 가기 같은 것은 파일로 받을 수 없어 보여 주지 않는다
  const as = EXPORT[f.mimeType]
  if (!as) return undefined
  return { id: f.id, name: f.name.endsWith(as[0]) ? f.name : f.name + as[0], isDir: false, size: 0, mtime, mime: f.mimeType }
}
