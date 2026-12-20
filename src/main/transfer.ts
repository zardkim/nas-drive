// 업로드와 다운로드. 폴더는 안의 파일을 하나씩 옮긴다. 다시 시도하면 끝난 파일은 건너뛴다.
import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, readdir, rename, rm, stat, utimes } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { FileItem, NasProvider } from '../nas/types.ts'
import type { Policy } from '../shared/api.ts'
import { listAll } from './connections.ts'
import type { JobContext } from './jobs.ts'

type GetNas = () => NasProvider

/** '사진.jpg' → '사진 (2).jpg' */
export function freeName(name: string, taken: Set<string>, isDir: boolean): string {
  const dot = isDir ? -1 : name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  for (let n = 1, next = name; ; next = `${stem} (${++n})${ext}`) if (!taken.has(next.toLowerCase())) return next
}

/** NAS의 이름을 이 컴퓨터에서 쓸 수 있게 바꾼다. 경로로 해석될 이름은 만들지 않는다 */
export function localName(name: string, platform: string = process.platform): string {
  let n = name.replace(/[/\x00]/g, '_')
  if (platform === 'win32') {
    n = n.replace(/[<>:"\\|?*\x01-\x1f]/g, '_').replace(/[. ]+$/, (m) => '_'.repeat(m.length))
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = `_${n}`
  }
  return n === '' || n === '.' || n === '..' ? '_' : n
}

export function uploadJob(nas: GetNas, dest: string, roots: string[], policy: Policy) {
  const finished = new Set<string>()
  let names: Map<string, string> | undefined
  return async ({ signal, progress }: JobContext): Promise<void> => {
    const p = nas()
    const files: { from: string; dir: string; name: string; size: number }[] = []
    const dirs: { parent: string; name: string }[] = []
    if (!names) {
      const found = new Map<string, string>()
      const taken = new Set(policy === 'keep' ? (await listAll(p, dest, signal)).map((i) => i.name.toLowerCase()) : [])
      for (const r of roots) {
        const name = basename(r).normalize('NFC')
        const free = policy === 'keep' ? freeName(name, taken, (await stat(r)).isDirectory()) : name
        taken.add(free.toLowerCase())
        found.set(r, free)
      }
      names = found
    }
    const walk = async (from: string, dir: string, name: string, top: boolean): Promise<void> => {
      signal.throwIfAborted()
      const s = await (top ? stat : lstat)(from)
      if (s.isDirectory()) {
        dirs.push({ parent: dir, name })
        for (const n of (await readdir(from)).sort()) await walk(join(from, n), `${dir}/${name}`, n.normalize('NFC'), false)
      } else if (s.isFile()) files.push({ from, dir, name, size: s.size })
      // 안쪽의 바로 가기(심볼릭 링크)는 폴더가 끝없이 이어질 수 있어 올리지 않는다
    }
    for (const r of roots) await walk(r, dest, names.get(r)!, true)

    for (const d of dirs) {
      signal.throwIfAborted()
      const path = `${d.parent}/${d.name}`
      if (finished.has(path)) continue
      try {
        await p.mkdir(d.parent, d.name)
      } catch (e) {
        // 이미 있는 폴더에는 안의 파일을 합친다
        if (!(await p.stat(path).then((i) => i.isDir, () => false))) throw e
      }
      finished.add(path)
    }
    const total = files.reduce((n, f) => n + f.size, 0)
    let done = 0
    progress(0, total)
    for (const f of files) {
      signal.throwIfAborted()
      const path = `${f.dir}/${f.name}`
      if (!finished.has(path)) {
        const s = await stat(f.from)
        await p.upload(f.dir, f.name, { size: s.size, mtime: s.mtimeMs, open: () => createReadStream(f.from, { highWaterMark: 1 << 18 }) },
          policy === 'keep' ? 'error' : policy, { signal, onProgress: (n) => progress(done + Math.min(n, f.size), total) })
        finished.add(path)
      }
      progress((done += f.size), total)
    }
  }
}

/** onSaved: 저장한 첫 항목의 위치 */
export function downloadJob(nas: GetNas, items: FileItem[], folder: string, policy: Policy, onSaved?: (path: string) => void) {
  const finished = new Set<string>()
  let names: Map<string, string> | undefined
  return async ({ signal, progress }: JobContext): Promise<void> => {
    const p = nas()
    if (!names) {
      const found = new Map<string, string>()
      // 서로 다른 이름이 바꾼 뒤 같아질 수 있어 이번에 쓴 이름도 피한다
      const taken = new Set(policy === 'keep' ? (await readdir(folder)).map((n) => n.toLowerCase()) : [])
      for (const i of items) {
        const free = freeName(localName(i.name), taken, i.isDir)
        taken.add(free.toLowerCase())
        found.set(i.path, free)
      }
      names = found
      onSaved?.(join(folder, found.values().next().value!))
    }
    const files: { item: FileItem; to: string }[] = []
    const walk = async (item: FileItem, to: string): Promise<void> => {
      if (!item.isDir) return void files.push({ item, to })
      await mkdir(to, { recursive: true })
      const used = new Set<string>()
      for (const c of await listAll(p, item.path, signal)) {
        const name = freeName(localName(c.name), used, c.isDir)
        used.add(name.toLowerCase())
        await walk(c, join(to, name))
      }
    }
    for (const i of items) await walk(i, join(folder, names.get(i.path)!))

    const total = files.reduce((n, f) => n + f.item.size, 0)
    let done = 0
    progress(0, total)
    for (const { item, to } of files) {
      signal.throwIfAborted()
      const exists = () => lstat(to).then(() => true, () => false)
      if (!finished.has(item.path) && !(policy === 'skip' && (await exists()))) {
        const part = `${to}.nasdrive-part`
        try {
          const d = await p.download(item.path, { signal })
          let got = 0
          const count = new Transform({ transform(c: Buffer, _e, cb) {
            got += c.length
            progress(done + Math.min(got, item.size), total)
            cb(null, c)
          } })
          await pipeline(d.body, count, createWriteStream(part), { signal })
          if (d.size !== undefined && got !== d.size) throw new Error('파일을 끝까지 받지 못했습니다')
          // 날짜를 적지 못하는 디스크도 있다. 파일은 다 받았으므로 실패로 보지 않는다
          if (item.mtime) await utimes(part, item.mtime / 1000, item.mtime / 1000).catch(() => {})
          if (policy !== 'overwrite' && (await exists())) throw Object.assign(new Error(), { code: 'EEXIST' })
          await rename(part, to)
        } catch (e) {
          await rm(part, { force: true })
          throw e
        }
        finished.add(item.path)
      }
      progress((done += item.size), total)
    }
  }
}
