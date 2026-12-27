// Box 개인 계정 (API 2.0). 항목을 ID로 가리킨다. 20 MiB 이상은 나눠 올린다.
import { createHash, randomBytes } from 'node:crypto'
import { chunks, common, download, exists, IdCloud, missing, rangeHeader, readAll, under, type CloudOptions, type Entry } from './cloud.ts'
import { LoginError } from './oauth.ts'
import { space, type Space } from './types.ts'
import type { Conflict, Download, Job, UploadSource } from './types.ts'

export const BOX = {
  authorize: 'https://account.box.com/api/oauth2/authorize',
  token: 'https://api.box.com/oauth2/token',
  api: 'https://api.box.com/2.0',
  upload: 'https://upload.box.com/api/2.0',
  scope: '',
  extra: {},
}
/** 이보다 크면 나눠 올린다. Box가 정한 최소값 */
const SMALL = 20 * 1024 * 1024
const FIELDS = 'id,type,name,size,modified_at,content_modified_at'

type Item = { id: string; type: 'file' | 'folder' | 'web_link'; name: string; size?: number; modified_at?: string; content_modified_at?: string }
const kind = (e: Entry) => (e.isDir ? 'folders' : 'files')
/** Box는 초 단위 시각을 받는다 */
const when = (ms?: number) => (ms ? new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z') : undefined)

export class BoxProvider extends IdCloud {
  protected rootId = '0'
  #api: string
  #upload: string

  constructor(o: CloudOptions) {
    super(o)
    this.#api = o.base ? `${o.base}/2.0` : BOX.api
    this.#upload = o.base ? `${o.base}/upload/2.0` : BOX.upload
  }

  async connect(): Promise<void> {
    const me = await this.json<{ login?: string; name?: string }>(`${this.#api}/users/me?fields=login,name`)
    this.account = me.login || me.name || ''
  }

  async space(): Promise<Space | undefined> {
    const me = await this.json<{ space_amount?: number; space_used?: number }>(`${this.#api}/users/me?fields=space_amount,space_used`)
    return space(me.space_amount, Number(me.space_amount) - Number(me.space_used))
  }

  protected async children(id: string): Promise<Omit<Entry, 'path'>[]> {
    const out: Omit<Entry, 'path'>[] = []
    // 달라는 것보다 적게 줄 수 있다. 받은 만큼 넘긴다
    for (let offset = 0; ;) {
      const r = await this.json<{ entries: Item[]; total_count: number }>(`${this.#api}/folders/${id}/items?fields=${FIELDS}&limit=1000&offset=${offset}`)
      for (const i of r.entries) if (i.type !== 'web_link') out.push(entry(i))
      offset += r.entries.length
      if (!r.entries.length || offset >= r.total_count) return out
    }
  }

  async mkdir(at: string, name: string): Promise<void> {
    const dir = await this.resolve(at)
    this.forget()
    await this.call(`${this.#api}/folders`, { method: 'POST', json: { name, parent: { id: dir.id } } })
  }

  async rename(path: string, name: string): Promise<void> {
    const e = await this.resolve(path)
    this.forget()
    await this.call(`${this.#api}/${kind(e)}/${e.id}`, { method: 'PUT', json: { name } })
  }

  protected async trash(path: string, signal?: AbortSignal): Promise<void> {
    // 지운 항목은 Box의 휴지통에 들어간다
    const e = await this.resolve(path)
    this.forget()
    await this.call(`${this.#api}/${kind(e)}/${e.id}${e.isDir ? '?recursive=true' : ''}`, { method: 'DELETE', ...(signal ? { signal } : {}) })
  }

  protected async moveInto(path: string, dest: string, signal?: AbortSignal): Promise<void> {
    const [e, d] = [await this.resolve(path), await this.resolve(dest)]
    this.forget()
    await this.call(`${this.#api}/${kind(e)}/${e.id}`, { method: 'PUT', json: { parent: { id: d.id } }, ...(signal ? { signal } : {}) })
  }

  protected async copyInto(path: string, dest: string, signal?: AbortSignal): Promise<void> {
    const [e, d] = [await this.resolve(path), await this.resolve(dest)]
    this.forget()
    await this.call(`${this.#api}/${kind(e)}/${e.id}/copy`, { method: 'POST', json: { parent: { id: d.id } }, ...(signal ? { signal } : {}) })
  }

  async upload(dest: string, name: string, source: UploadSource, conflict: Conflict, job: Job = {}): Promise<void> {
    const there = await this.room(under(dest, name), conflict)
    if (there === false) return
    if (there?.isDir) throw exists()
    const dir = await this.resolve(dest)
    // 같은 이름의 파일을 덮어쓸 때는 그 파일의 새 버전으로 올린다
    const old = there ? (await this.resolve(there.path)).id : undefined
    const modified = when(source.mtime)
    const signal = job.signal ? { signal: job.signal } : {}
    this.forget()
    // 시험할 때는 기준을 낮춘다
    if (source.size < (this.o.chunk ?? SMALL)) {
      const data = await readAll(source.open(), source.size)
      const boundary = `nasdrive${randomBytes(12).toString('hex')}`
      const attributes = old ? { ...(modified ? { content_modified_at: modified } : {}) } : { name, parent: { id: dir.id }, ...(modified ? { content_modified_at: modified } : {}) }
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="attributes"\r\n\r\n${JSON.stringify(attributes)}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="file"\r\nContent-Type: application/octet-stream\r\n\r\n`),
        data, Buffer.from(`\r\n--${boundary}--\r\n`),
      ])
      await this.call(`${this.#upload}/files/${old ? `${old}/` : ''}content`, { method: 'POST', headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` }, body: new Uint8Array(body), stream: true, ...signal })
      job.onProgress?.(source.size, source.size)
      return
    }
    const session = await this.json<{ id: string; part_size: number }>(`${this.#upload}/files/${old ? `${old}/` : ''}upload_sessions`, {
      method: 'POST', json: old ? { file_size: source.size } : { folder_id: dir.id, file_size: source.size, file_name: name },
    })
    const whole = createHash('sha1')
    const parts: unknown[] = []
    try {
      for await (const { part, at } of chunks(source.open(), session.part_size, source.size)) {
        whole.update(part)
        const r = await this.json<{ part: unknown }>(`${this.#upload}/files/upload_sessions/${session.id}`, {
          method: 'PUT', body: new Uint8Array(part), stream: true, ...signal,
          headers: { 'Content-Type': 'application/octet-stream', 'Content-Range': `bytes ${at}-${at + part.length - 1}/${source.size}`, Digest: `sha=${createHash('sha1').update(part).digest('base64')}` },
        })
        parts.push(r.part)
        job.onProgress?.(at + part.length, source.size)
      }
      const digest = whole.digest('base64')
      // 조각을 모으는 동안은 202로 답한다. 잠시 뒤 다시 보낸다
      for (let n = 0; ; n++) {
        const r = await this.call(`${this.#upload}/files/upload_sessions/${session.id}/commit`, { method: 'POST', json: { parts, attributes: modified ? { content_modified_at: modified } : {} }, headers: { Digest: `sha=${digest}` }, ...signal })
        if (r.status !== 202) return
        if (n > 30) throw new Error('클라우드가 잠시 응답하지 않습니다. 나중에 다시 시도하세요')
        await new Promise((ok) => setTimeout(ok, Math.min(Number(r.headers.get('retry-after')) || 1, 10) * 1000))
      }
    } catch (e) {
      void this.call(`${this.#upload}/files/upload_sessions/${session.id}`, { method: 'DELETE' }).catch(() => {})
      throw e
    }
  }

  async download(path: string, job: Job = {}, range?: { start: number; end?: number }): Promise<Download> {
    const e = await this.resolve(path)
    if (e.isDir) throw missing()
    return download(await this.call(`${this.#api}/files/${e.id}/content`, { headers: rangeHeader(range), stream: true, ...(job.signal ? { signal: job.signal } : {}) }))
  }

  async thumbnail(path: string, job: Job = {}): Promise<Download> {
    const e = await this.resolve(path)
    const r = await this.call(`${this.#api}/files/${e.id}/thumbnail.jpg?min_height=320&min_width=320`, { stream: true, ...(job.signal ? { signal: job.signal } : {}) })
    // 아직 만들지 못했으면 다른 답을 준다
    if (r.status !== 200) throw missing()
    return download(r)
  }

  protected async failure(res: Response): Promise<Error> {
    const j = (await res.json().catch(() => ({}))) as { code?: string }
    if (res.status === 401) return new LoginError('다시 로그인하세요')
    if (j.code === 'item_name_in_use') return common(409)
    if (j.code === 'storage_limit_exceeded') return common(507)
    return common(res.status)
  }
}

function entry(i: Item): Omit<Entry, 'path'> {
  const isDir = i.type === 'folder'
  const t = Date.parse(i.content_modified_at ?? i.modified_at ?? '')
  return { id: i.id, name: i.name, isDir, size: isDir ? 0 : (i.size ?? 0), mtime: Number.isFinite(t) ? t : 0 }
}
