// 내 컴퓨터의 폴더를 NAS와 같은 모양으로 보여 준다. 경로는 '/C:/사진'처럼 첫 칸이 드라이브나 자주 쓰는 폴더다.
import { createReadStream, createWriteStream, type BigIntStats } from 'node:fs'
import { chmod, lstat, mkdir, readdir, readlink, realpath, rename, rm, rmdir, stat, statfs, symlink, utimes } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { space, type Conflict, type Download, type FileItem, type FileList, type Job, type NasProvider, type Space } from './types.ts'
import { replace } from './replace.ts'

export type Root = { name: string; path: string }
const exists = (p: string) => lstat(p).then(() => true, () => false)
const taken = () => Object.assign(new Error(), { code: 'EEXIST' })
const gone = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'
/** 폴더를 못 지우는 것은 안에 남긴 것이 있다는 뜻이다 */
export const removeEmpty = (dir: string) => rmdir(dir).catch((e: NodeJS.ErrnoException) => { if (!['ENOTEMPTY', 'EEXIST', 'ENOENT', 'EPERM'].includes(e.code ?? '')) throw e })

/** 자주 쓰는 폴더와 드라이브 */
export async function systemRoots(places: string[], platform: string = process.platform, user = ''): Promise<Root[]> {
  const within = (p: string, ms = 1500) => Promise.race([stat(p).then((s) => s.isDirectory(), () => false), new Promise<boolean>((ok) => setTimeout(ok, ms, false).unref())]) // 끊긴 네트워크 드라이브는 오래 걸린다
  const disks: Root[] = []
  if (platform === 'win32') {
    const all = [...'CDEFGHIJKLMNOPQRSTUVWXYZAB'].map((l) => ({ name: `${l}:`, path: `${l}:\\` }))
    const on = await Promise.all(all.map((d) => within(d.path)))
    disks.push(...all.filter((_, i) => on[i]))
  } else {
    const mounts = platform === 'darwin' ? '/Volumes' : `/media/${user}`
    for (const n of (await readdir(mounts).catch(() => [])).sort()) if (!n.startsWith('.') && (await within(join(mounts, n)))) disks.push({ name: n.normalize('NFC'), path: await realpath(join(mounts, n)).catch(() => join(mounts, n)) })
    if (!disks.some((d) => d.path === '/')) disks.unshift({ name: platform === 'darwin' ? 'Macintosh HD' : 'File System', path: '/' })
  }
  const out: Root[] = []
  for (const r of [...places.map((path) => ({ name: basename(path).normalize('NFC'), path })), ...disks]) {
    let name = r.name || r.path
    for (let n = 2; out.some((x) => x.name === name); n++) name = `${r.name} (${n})`
    if (disks.includes(r) || (await within(r.path))) out.push({ name, path: r.path })
  }
  return out
}

export class LocalProvider implements NasProvider {
  #find: () => Promise<Root[]>
  #trash: (path: string) => Promise<void>
  #roots: Promise<Root[]> | undefined
  constructor(find: () => Promise<Root[]>, trash: (path: string) => Promise<void>) {
    this.#find = find
    this.#trash = trash
  }
  async connect(): Promise<void> {}
  async close(): Promise<void> {}

  /** 화면의 경로를 이 컴퓨터의 실제 경로로 바꾼다 */
  async real(path: string): Promise<string> {
    const [top, ...rest] = path.split('/').slice(1)
    const root = (await (this.#roots ??= this.#find())).find((r) => r.name === top)
    if (!root || rest.some((n) => !n || n === '.' || n === '..' || n.includes('\0') || (sep === '\\' && /[\\:]/.test(n)))) throw new Error('이 컴퓨터에서 파일을 찾을 수 없습니다')
    return join(root.path, ...rest)
  }

  async space(path: string): Promise<Space | undefined> {
    if (path === '/') return undefined
    const s = await statfs(await this.real(path))
    return space(s.blocks * s.bsize, s.bavail * s.bsize)
  }

  async list(path: string): Promise<FileList> {
    if (path === '/') {
      this.#roots = this.#find() // 그사이 꽂은 디스크도 보이게 한다
      const items = (await this.#roots).map((r): FileItem => ({ path: `/${r.name}`, name: r.name, isDir: true, size: 0, mtime: 0 }))
      return { total: items.length, items }
    }
    const dir = await this.real(path)
    const names = await readdir(dir)
    const items: FileItem[] = []
    for (let i = 0; i < names.length; i += 64) {
      const got = await Promise.all(names.slice(i, i + 64).map((n) => this.#item(join(dir, n), `${path}/${n}`).catch(() => undefined)))
      items.push(...got.filter((x) => x !== undefined))
    }
    return { total: items.length, items }
  }
  async #item(real: string, path: string): Promise<FileItem> {
    const s = await stat(real).catch(() => lstat(real)) // 끊어진 바로 가기
    return { path, name: path.slice(path.lastIndexOf('/') + 1).normalize('NFC'), isDir: s.isDirectory(), size: s.isDirectory() ? 0 : s.size, mtime: s.mtimeMs }
  }
  async stat(path: string): Promise<FileItem> {
    return this.#item(await this.real(path), path)
  }

  async mkdir(parent: string, name: string): Promise<void> {
    await mkdir(join(await this.real(parent), safe(name)))
  }
  async rename(path: string, name: string): Promise<void> {
    const from = await this.real(path)
    const to = join(dirname(from), safe(name))
    // 대소문자만 바꾸면 같은 파일로 보인다
    if ((await exists(to)) && !(await same(from, to))) throw taken()
    await rename(from, to)
  }
  async remove(paths: string[], job: Job = {}): Promise<void> {
    for (const [i, p] of paths.entries()) {
      job.signal?.throwIfAborted()
      const real = await this.real(p)
      if (await exists(real)) await this.#trash(real)
      job.onProgress?.(i + 1, paths.length)
    }
  }

  async copyMove(paths: string[], dest: string, move: boolean, conflict: Conflict, job: Job = {}): Promise<void> {
    const folder = await this.real(dest)
    const into = await realpath(folder)
    const tops: { from: string; to: string }[] = []
    for (const p of paths) {
      const from = await this.real(p)
      const to = join(folder, basename(from))
      const s = await lstat(from).catch((e) => { if (gone(e)) return undefined; throw e })
      if (!s) {
        if (move && (await exists(to))) continue // 다시 시도할 때 이미 옮긴 것
        throw Object.assign(new Error(), { code: 'ENOENT' })
      }
      // 다른 길로 들어온 같은 폴더일 수 있어 실제 위치로 견준다
      if ((await realpath(dirname(from))) === into) throw new Error('같은 폴더에는 붙여넣을 수 없습니다')
      if (s.isDirectory()) {
        const self = await realpath(from)
        if (into === self || into.startsWith(self.endsWith(sep) ? self : self + sep)) throw new Error('폴더를 자기 안으로 옮기거나 복사할 수 없습니다')
      }
      tops.push({ from, to })
    }
    if (conflict === 'error') for (const x of tops) if (await exists(x.to)) throw taken()

    const files: { from: string; to: string; size: number; mode: number; mtime: number; link: boolean }[] = []
    const dirs: string[] = []
    const walk = async (from: string, to: string): Promise<void> => {
      job.signal?.throwIfAborted()
      const s = await lstat(from)
      if (s.isDirectory()) {
        if (!(await stat(to).then((x) => x.isDirectory(), () => false))) await mkdir(to)
        dirs.push(from)
        for (const n of await readdir(from)) await walk(join(from, n), join(to, n))
      } else if (s.isFile() || s.isSymbolicLink()) files.push({ from, to, size: s.isFile() ? s.size : 0, mode: s.mode, mtime: s.mtimeMs, link: s.isSymbolicLink() })
    }
    for (const { from, to } of tops) {
      if (move && !(await exists(to))) {
        try {
          await rename(from, to) // 같은 디스크면 바로 끝난다
          continue
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
        }
      }
      await walk(from, to)
    }
    const total = files.reduce((n, f) => n + f.size, 0)
    let done = 0
    job.onProgress?.(0, total)
    for (const f of files) {
      job.signal?.throwIfAborted()
      if (await exists(f.to)) {
        if (await same(f.from, f.to)) throw new Error('같은 폴더에는 붙여넣을 수 없습니다')
        if (conflict === 'error') throw taken()
        if (conflict === 'skip') { done += f.size; continue }
        if ((await lstat(f.to)).isDirectory()) throw new Error('파일과 폴더의 이름이 같아 덮어쓸 수 없습니다')
      }
      const part = `${f.to}.nasdrive-part`
      try {
        if (f.link) await symlink(await readlink(f.from), part)
        else {
          let got = 0
          const count = new Transform({ transform(c: Buffer, _e, cb) { got += c.length; job.onProgress?.(done + Math.min(got, f.size), total); cb(null, c) } })
          await pipeline(createReadStream(f.from, { highWaterMark: 1 << 18 }), count, createWriteStream(part, { mode: 0o600 }), { signal: job.signal })
          await utimes(part, f.mtime / 1000, f.mtime / 1000).catch(() => {})
          await chmod(part, f.mode & 0o777).catch(() => {})
        }
        await replace(part, f.to)
      } catch (e) {
        await rm(part, { force: true })
        throw e
      }
      if (move) await rm(f.from, { force: true })
      job.onProgress?.((done += f.size), total)
    }
    if (move) for (const d of dirs.reverse()) await removeEmpty(d)
  }

  async download(path: string, job: Job = {}, range?: { start: number; end?: number }): Promise<Download> {
    const real = await this.real(path)
    const s = await stat(real)
    if (!s.isFile()) throw new Error('이 컴퓨터에서 파일을 찾을 수 없습니다')
    if (!range || range.start >= s.size) return { body: createReadStream(real, { signal: job.signal }), size: s.size, partial: false }
    const end = Math.min(range.end ?? s.size - 1, s.size - 1)
    return { body: createReadStream(real, { start: range.start, end, signal: job.signal }), size: end - range.start + 1, partial: true, range: `bytes ${range.start}-${end}/${s.size}` }
  }

  async upload(): Promise<void> {
    throw new Error('잘못된 요청입니다')
  }
  async thumbnail(): Promise<Download> {
    throw new Error('이 컴퓨터의 파일은 미리보기가 없습니다')
  }
  async diagnose(): Promise<string[]> {
    return []
  }
}

async function same(a: string, b: string): Promise<boolean> {
  const [x, y]: BigIntStats[] = await Promise.all([lstat(a, { bigint: true }), lstat(b, { bigint: true })])
  return x!.ino === y!.ino && x!.dev === y!.dev
}
function safe(name: string): string {
  if (!name || name === '.' || name === '..' || /[/\0]/.test(name) || (sep === '\\' && (/[<>:"\\|?*\x01-\x1f]/.test(name) || /[. ]$/.test(name)))) throw new Error('쓸 수 없는 이름입니다')
  return name
}
