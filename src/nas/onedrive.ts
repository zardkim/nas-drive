// OneDrive 개인 계정 (Microsoft Graph). 경로로 항목을 가리키고, 큰 파일은 나눠 올린다.
import { setTimeout as sleep } from 'node:timers/promises'
import { chunks, CloudProvider, common, download, nameOf, parentOf, rangeHeader, readAll, under, type CloudOptions } from './cloud.ts'
import { LoginError, network } from './oauth.ts'
import { space, type Space } from './types.ts'
import type { Conflict, Download, FileItem, FileList, Job, UploadSource } from './types.ts'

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
const SELECT = 'id,name,size,folder,file,package,remoteItem,specialFolder,fileSystemInfo,lastModifiedDateTime'

type Item = { id: string; name: string; size?: number; folder?: unknown; file?: unknown; package?: unknown; remoteItem?: unknown; specialFolder?: { name?: string }; fileSystemInfo?: { lastModifiedDateTime?: string }; lastModifiedDateTime?: string }

export class OneDriveProvider extends CloudProvider {
  #api: string
  #drive = ''

  constructor(o: CloudOptions) {
    super(o)
    this.#api = o.base ? `${o.base}/v1.0` : ONEDRIVE.api
  }

  async connect(): Promise<void> {
    // 두 요청은 서로 기다리지 않는다
    const [drive, me] = await Promise.all([
      this.json<{ id: string }>(`${this.#api}/me/drive?$select=id`),
      this.json<{ userPrincipalName?: string; mail?: string; displayName?: string }>(`${this.#api}/me?$select=userPrincipalName,mail,displayName`),
    ])
    this.#drive = drive.id
    this.account = me.mail || me.userPrincipalName || me.displayName || ''
  }

  async space(): Promise<Space | undefined> {
    const { quota: q } = await this.json<{ quota?: { total?: number; remaining?: number } }>(`${this.#api}/me/drive?$select=quota`)
    return space(q?.total, q?.remaining)
  }

  async list(path: string, options: { offset?: number } = {}): Promise<FileList> {
    const items: FileItem[] = []
    let next: string | undefined = `${this.#item(path)}/children?$top=999&$select=${SELECT}`
    while (next) {
      const r: { value: Item[]; '@odata.nextLink'?: string } = await this.json(next)
      for (const i of r.value) if (!hidden(i)) items.push(file(path, i))
      next = r['@odata.nextLink']
    }
    // 한 번에 모두 받는다. 나눠 달라고 해도 나머지를 돌려준다
    return { total: items.length, items: items.slice(options.offset ?? 0) }
  }

  async stat(path: string): Promise<FileItem> {
    if (path === '/') return { path: '/', name: '', isDir: true, size: 0, mtime: 0 }
    return file(parentOf(path), await this.json<Item>(`${this.#item(path)}?$select=${SELECT}`))
  }

  async mkdir(at: string, name: string): Promise<void> {
    await this.call(`${this.#item(at)}/children`, { method: 'POST', json: { name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' } })
  }

  async rename(path: string, name: string): Promise<void> {
    // 대소문자만 바꿀 때는 자기 자신이 찾아진다
    if (name.toLowerCase() !== nameOf(path).toLowerCase() && (await this.find(under(parentOf(path), name)))) throw common(409)
    await this.call(this.#item(path), { method: 'PATCH', json: { name } })
  }

  protected async trash(path: string, signal?: AbortSignal): Promise<void> {
    // 지운 항목은 OneDrive의 휴지통에 들어간다
    await this.call(this.#item(path), { method: 'DELETE', ...(signal ? { signal } : {}) })
  }

  async #parent(dest: string) {
    return { driveId: this.#drive, id: (await this.json<{ id: string }>(`${this.#item(dest)}?$select=id`)).id }
  }

  protected async moveInto(path: string, dest: string): Promise<void> {
    await this.call(this.#item(path), { method: 'PATCH', json: { parentReference: await this.#parent(dest) } })
  }

  protected async copyInto(path: string, dest: string, signal?: AbortSignal): Promise<void> {
    // 복사는 OneDrive가 따로 진행한다. 끝날 때까지 상태를 본다
    const res = await this.call(`${this.#item(path)}/copy`, { method: 'POST', json: { parentReference: await this.#parent(dest) }, ...(signal ? { signal } : {}) })
    const monitor = res.headers.get('location')
    if (!monitor) throw new Error('클라우드에서 복사하지 못했습니다')
    for (let wait = 300; ; wait = Math.min(wait * 2, 3000)) {
      await sleep(wait, undefined, { signal })
      const r = await fetch(monitor, { signal: AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]) }).catch((e) => { throw network(e) })
      // 끝나면 새 항목으로 보내는 경우도 있다
      if (r.redirected || r.status === 303) return
      const s = (await r.json().catch(() => ({}))) as { status?: string }
      if (s.status === 'completed') return
      if (s.status === 'failed' || !r.ok) throw new Error('클라우드에서 복사하지 못했습니다')
    }
  }

  async upload(dest: string, name: string, source: UploadSource, conflict: Conflict, job: Job = {}): Promise<void> {
    const path = under(dest, name)
    if ((await this.room(path, conflict)) === false) return
    const behavior = conflict === 'overwrite' ? 'replace' : 'fail'
    const mtime = source.mtime ? new Date(source.mtime).toISOString() : undefined
    const signal = job.signal ? { signal: job.signal } : {}
    if (source.size < SMALL) {
      const body = new Uint8Array(await readAll(source.open(), source.size))
      await this.call(`${this.#item(path)}/content?@microsoft.graph.conflictBehavior=${behavior}`, { method: 'PUT', body, headers: { 'Content-Type': 'application/octet-stream' }, ...signal })
      job.onProgress?.(source.size, source.size)
      // 한 번에 올릴 때는 날짜를 함께 보낼 수 없어 나중에 고친다
      if (mtime) await this.call(this.#item(path), { method: 'PATCH', json: { fileSystemInfo: { lastModifiedDateTime: mtime } } })
      return
    }
    const session = await this.json<{ uploadUrl: string }>(`${this.#item(path)}/createUploadSession`, {
      method: 'POST', json: { item: { '@microsoft.graph.conflictBehavior': behavior, ...(mtime ? { fileSystemInfo: { lastModifiedDateTime: mtime } } : {}) } },
    })
    try {
      for await (const { part, at } of chunks(source.open(), this.o.chunk ?? CHUNK, source.size)) {
        // 올릴 주소에는 토큰을 보내지 않는다
        await this.call(session.uploadUrl, { method: 'PUT', auth: false, headers: { 'Content-Range': `bytes ${at}-${at + part.length - 1}/${source.size}` }, body: new Uint8Array(part), stream: true, ...signal })
        job.onProgress?.(at + part.length, source.size)
      }
    } catch (e) {
      void fetch(session.uploadUrl, { method: 'DELETE' }).catch(() => {})
      throw e
    }
  }

  async download(path: string, job: Job = {}, range?: { start: number; end?: number }): Promise<Download> {
    return download(await this.call(`${this.#item(path)}/content`, { headers: rangeHeader(range), stream: true, ...(job.signal ? { signal: job.signal } : {}) }))
  }

  async thumbnail(path: string, job: Job = {}): Promise<Download> {
    return download(await this.call(`${this.#item(path)}/thumbnails/0/large/content`, { stream: true, ...(job.signal ? { signal: job.signal } : {}) }))
  }

  #item(path: string): string {
    if (path === '/') return `${this.#api}/me/drive/root`
    return `${this.#api}/me/drive/root:${path.split('/').map(encodeURIComponent).join('/')}:`
  }

  protected async failure(res: Response): Promise<Error> {
    const j = (await res.json().catch(() => ({}))) as { error?: { code?: string } }
    if (res.status === 401) return new LoginError('다시 로그인하세요')
    if (j.error?.code === 'nameAlreadyExists') return common(409)
    if (j.error?.code === 'quotaLimitReached') return common(507)
    return common(res.status)
  }
}

/** 공유받아 내 파일에 추가한 바로 가기는 다른 드라이브에 있어 경로로 다룰 수 없다. 개인 중요 보관소는 잠겨 있으면 열리지 않는다 */
const hidden = (i: Item) => !!i.remoteItem || i.specialFolder?.name?.toLowerCase() === 'vault'

function file(dir: string, i: Item): FileItem {
  const t = Date.parse(i.fileSystemInfo?.lastModifiedDateTime ?? i.lastModifiedDateTime ?? '')
  const isDir = !!(i.folder || i.package)
  return { path: under(dir, i.name), name: i.name, isDir, size: isDir ? 0 : (i.size ?? 0), mtime: Number.isFinite(t) ? t : 0 }
}
