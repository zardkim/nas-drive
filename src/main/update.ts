// 앱 업데이트. GitHub의 최신 릴리스를 확인하고, 이 컴퓨터용 파일을 받아 해시를 확인한 뒤 설치한다.
import { createHash } from 'node:crypto'
import { accessSync, constants, existsSync } from 'node:fs'
import { mkdir, open, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { UpdateView } from '../shared/api.ts'

export type Source = { latest: string; downloads: string; page: string }
const REPO = 'zardkim/nas-drive'
export const GITHUB: Source = {
  latest: `https://api.github.com/repos/${REPO}/releases/latest`,
  downloads: `https://github.com/${REPO}/releases/download/`,
  page: `https://github.com/${REPO}/releases/latest`,
}
export type Found = { version: string; name: string; url: string; size: number; sha256: string }
type Fetch = (url: string, init?: RequestInit) => Promise<Response>

const parse = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number)
export function newer(a: string, b: string): boolean {
  const [x, y] = [parse(a), parse(b)]
  if (!x || !y) return false
  const i = x.findIndex((n, k) => n !== y[k])
  return i >= 0 && x[i]! > y[i]!
}

/** 릴리스에서 이 컴퓨터용 새 버전을 고른다. 파일이 아직 안 올라왔으면 없는 것으로 본다 */
export function pick(release: unknown, current: string, platform: string, arch: string, source: Source): Found | undefined {
  const r = release as { tag_name?: unknown; assets?: { name?: unknown; browser_download_url?: unknown; size?: unknown; digest?: unknown }[] }
  if (typeof r?.tag_name !== 'string' || !newer(r.tag_name, current)) return
  const version = r.tag_name.replace(/^v/, '')
  const name = platform === 'darwin' ? `nas-drive-${version}-mac-${arch}.zip` : `nas-drive-${version}-x64.exe`
  const a = Array.isArray(r.assets) ? r.assets.find((x) => x.name === name) : undefined
  const sha256 = typeof a?.digest === 'string' ? /^sha256:([0-9a-f]{64})$/.exec(a.digest)?.[1] : undefined
  if (!a || !sha256 || typeof a.size !== 'number' || typeof a.browser_download_url !== 'string' || !a.browser_download_url.startsWith(source.downloads)) return
  return { version, name, url: a.browser_download_url, size: a.size, sha256 }
}

export async function download(f: Found, file: string, fetch: Fetch, progress: (done: number) => void, idleMs = 60_000): Promise<void> {
  const stop = new AbortController()
  let timer = setTimeout(() => stop.abort(), idleMs)
  const out = await open(file, 'w', 0o700)
  try {
    const res = await fetch(f.url, { signal: stop.signal })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const hash = createHash('sha256')
    let got = 0
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      clearTimeout(timer)
      timer = setTimeout(() => stop.abort(), idleMs)
      got += chunk.length
      if (got > f.size) break
      hash.update(chunk)
      await out.writeFile(chunk)
      progress(got)
    }
    if (got !== f.size || hash.digest('hex') !== f.sha256) throw new UserError('받은 파일이 올바르지 않아 설치하지 않았습니다. 다시 시도하세요')
    await out.sync()
  } finally {
    clearTimeout(timer)
    await out.close()
  }
}
class UserError extends Error {}

/** $1 앱의 pid, $2 받은 zip, $3 바꿀 앱. 실패하면 원래 앱을 되돌려 다시 연다 */
export const MAC_SWAP = `#!/bin/bash
exec >>"$HOME/Library/Logs/nas-drive-update.log" 2>&1
echo "$(date) $3"
for _ in $(seq 100); do kill -0 "$1" 2>/dev/null || break; sleep 0.3; done
if kill -0 "$1" 2>/dev/null; then echo "still running"; exit 1; fi
tmp=$(mktemp -d) || exit 1
new="$tmp/NAS Drive.app"
if ditto -x -k "$2" "$tmp" && [ -d "$new" ] && xattr -cr "$new" && codesign --force --deep -s - "$new"; then
  rm -rf "$3.old"
  if mv "$3" "$3.old" && mv "$new" "$3"; then rm -rf "$3.old"; echo "done"
  else echo "swap failed"; if [ -d "$3.old" ]; then rm -rf "$3"; mv "$3.old" "$3"; fi; fi
else echo "prepare failed"; fi
rm -rf "$tmp" "$2" "$0"
open "$3"
`

/** 스스로 바꿀 수 있는 설치인지. 아니면 내려받는 페이지를 연다 */
export function target(platform: string, exe: string): string | undefined {
  if (platform === 'win32') return existsSync(join(dirname(exe), 'Uninstall NAS Drive.exe')) ? exe : undefined // zip으로 푼 것은 설치본이 아니다
  if (platform !== 'darwin') return
  const bundle = resolve(exe, '..', '..', '..')
  if (!bundle.endsWith('.app') || bundle.includes('/AppTranslocation/')) return
  try {
    accessSync(dirname(bundle), constants.W_OK)
    accessSync(bundle, constants.W_OK)
    return bundle
  } catch {
    return
  }
}

export type UpdaterOptions = {
  current: string; platform: string; arch: string; folder: string; source: Source; fetch: Fetch
  /** 바꿀 설치본. 없으면 직접 내려받게 한다 */
  target?: string
  changed: () => void
}
export class Updater {
  view: UpdateView
  #o: UpdaterOptions
  #found?: Found
  #file?: string
  #checking?: Promise<void>
  constructor(o: UpdaterOptions) {
    this.#o = o
    this.view = { current: o.current, phase: 'idle', manual: !o.target }
  }
  #set(v: Partial<UpdateView>): void {
    this.view = { ...this.view, error: undefined, ...v }
    this.#o.changed()
  }

  /** 지난 업데이트에서 남은 파일을 지운다 */
  clean(): Promise<void> {
    return rm(this.#o.folder, { recursive: true, force: true }).catch(() => {})
  }

  /** quiet: 자동 확인. 실패해도 알리지 않는다 */
  check(quiet: boolean): Promise<void> {
    if (['downloading', 'ready', 'installing'].includes(this.view.phase)) return Promise.resolve()
    return (this.#checking ??= this.#check(quiet).finally(() => (this.#checking = undefined)))
  }
  async #check(quiet: boolean): Promise<void> {
    const { source, fetch, current, platform, arch } = this.#o
    const before = this.view
    if (!quiet) this.#set({ phase: 'checking' })
    try {
      const res = await fetch(source.latest, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) })
      // 404: 공개된 릴리스가 아직 없다
      if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`)
      this.#found = res.ok ? pick(await res.json(), current, platform, arch, source) : undefined
      this.#set(this.#found ? { phase: 'available', next: this.#found.version } : { phase: 'latest', next: undefined })
    } catch {
      if (quiet) this.#set({ phase: before.phase })
      else this.#set({ phase: this.#found ? 'available' : 'idle', error: '업데이트를 확인하지 못했습니다. 인터넷 연결을 확인하세요' })
    }
  }

  async download(): Promise<void> {
    const f = this.#found
    if (this.view.phase !== 'available' || !f) return
    this.#set({ phase: 'downloading', progress: 0 })
    const file = join(this.#o.folder, f.name)
    try {
      await mkdir(this.#o.folder, { recursive: true, mode: 0o700 })
      await download(f, file, this.#o.fetch, (done) => {
        const progress = Math.floor((done / f.size) * 100)
        if (progress !== this.view.progress) this.#set({ progress })
      })
      this.#file = file
      this.#set({ phase: 'ready', progress: undefined })
    } catch (e) {
      await rm(file, { force: true }).catch(() => {})
      const full = (e as NodeJS.ErrnoException).code === 'ENOSPC'
      this.#set({ phase: 'available', progress: undefined, error: full ? '이 컴퓨터에 남은 공간이 없습니다' : e instanceof UserError ? e.message : '업데이트를 내려받지 못했습니다. 다시 시도하세요' })
    }
  }

  installing(): void {
    this.#set({ phase: 'installing' })
  }
  failed(): void {
    this.#set({ phase: 'ready', error: '업데이트를 시작하지 못했습니다. 다시 시도하세요' })
  }
  /** 앱이 꺼진 뒤 파일을 바꾸고 다시 켜는 명령 */
  async command(pid: number): Promise<[string, string[]]> {
    if (!this.#file || !this.#o.target) throw new Error('받은 업데이트가 없습니다')
    if (this.#o.platform !== 'darwin') return [this.#file, ['/S', '--updated', '--force-run']]
    const script = join(this.#o.folder, 'swap.sh')
    await writeFile(script, MAC_SWAP, { mode: 0o700 })
    return ['/bin/bash', [script, String(pid), this.#file, this.#o.target]]
  }
}
