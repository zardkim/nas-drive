// 업로드와 다운로드. 폴더는 안의 파일을 하나씩 옮긴다. 다시 시도하면 끝난 파일은 건너뛴다.
import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, readdir, rm, stat, utimes } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { PassThrough, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { removeEmpty } from '../nas/local.ts'
import type { FileItem, NasProvider } from '../nas/types.ts'
import type { Policy } from '../shared/api.ts'
import { listAll } from './connections.ts'
import type { JobContext } from './jobs.ts'
import { replace } from '../nas/replace.ts'

type GetNas = () => NasProvider

/** 폴더 안의 경로. 클라우드는 맨 위(/)에도 넣을 수 있다 */
const under = (dir: string, name: string) => (dir === '/' ? `/${name}` : `${dir}/${name}`)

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

/** move: 모두 올린 뒤 이 컴퓨터의 원본을 지운다. 건너뛴 파일과 그사이 바뀐 파일은 남긴다 */
export function uploadJob(nas: GetNas, dest: string, roots: string[], policy: Policy, move = false) {
  const finished = new Set<string>()
  const sent: { from: string; size: number; mtime: number }[] = []
  const folders = new Set<string>()
  let uploaded = false
  let names: Map<string, string> | undefined
  const run = async ({ signal, progress }: JobContext): Promise<void> => {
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
        folders.add(from)
        for (const n of (await readdir(from)).sort()) await walk(join(from, n), under(dir, name), n.normalize('NFC'), false)
      } else if (s.isFile()) files.push({ from, dir, name, size: s.size })
      // 안쪽의 바로 가기(심볼릭 링크)는 폴더가 끝없이 이어질 수 있어 올리지 않는다
    }
    for (const r of roots) await walk(r, dest, names.get(r)!, true)

    for (const d of dirs) {
      signal.throwIfAborted()
      const path = under(d.parent, d.name)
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
      const path = under(f.dir, f.name)
      // NAS는 건너뛰어도 성공으로 답한다. 원본을 지울 때는 정말 올렸는지 알아야 한다
      const skip = move && policy === 'skip' && !finished.has(path) && (await p.stat(path).then(() => true, () => false))
      if (!finished.has(path) && !skip) {
        const s = await stat(f.from)
        await p.upload(f.dir, f.name, { size: s.size, mtime: s.mtimeMs, open: () => createReadStream(f.from, { highWaterMark: 1 << 18 }) },
          policy === 'keep' || (move && policy === 'skip') ? 'error' : policy, { signal, onProgress: (n) => progress(done + Math.min(n, f.size), total) })
        finished.add(path)
        sent.push({ from: f.from, size: s.size, mtime: s.mtimeMs })
      }
      progress((done += f.size), total)
    }
    uploaded = true
  }
  return async (c: JobContext): Promise<void> => {
    if (!uploaded) await run(c)
    if (!move) return
    for (const f of sent) {
      const s = await stat(f.from).catch(() => undefined)
      if (s && s.size === f.size && s.mtimeMs === f.mtime) await rm(f.from)
    }
    for (const d of [...folders].reverse()) await removeEmpty(d)
  }
}

/** onSaved: 저장한 첫 항목의 위치. move: 모두 받은 뒤 NAS의 원본을 지운다 */
export function downloadJob(nas: GetNas, items: FileItem[], folder: string, policy: Policy, onSaved?: (path: string) => void, move = false) {
  const finished = new Map<string, FileItem>()
  let received = false
  let names: Map<string, string> | undefined
  const run = async ({ signal, progress }: JobContext): Promise<void> => {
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
          await replace(part, to)
        } catch (e) {
          await rm(part, { force: true })
          throw e
        }
        finished.set(item.path, item)
      }
      progress((done += item.size), total)
    }
    received = true
  }
  return async (c: JobContext): Promise<void> => {
    if (!received) await run(c)
    if (move) await removeSource(nas(), items, finished, c.signal)
  }
}

/** 한 NAS에서 받는 대로 다른 NAS에 올린다. 이 컴퓨터의 디스크에는 쓰지 않는다.
 *  move: 모두 보낸 뒤 원본을 지운다. 건너뛴 파일과 그사이 바뀐 파일은 남긴다 */
export function relayJob(from: GetNas, items: FileItem[], to: GetNas, dest: string, policy: Policy, move = false) {
  const finished = new Map<string, FileItem>()
  const made = new Set<string>()
  let sent = false
  let names: Map<string, string> | undefined
  const run = async ({ signal, progress }: JobContext): Promise<void> => {
    const [a, b] = [from(), to()]
    if (!names) {
      const found = new Map<string, string>()
      const taken = new Set(policy === 'keep' ? (await listAll(b, dest, signal)).map((i) => i.name.toLowerCase()) : [])
      for (const i of items) {
        const free = policy === 'keep' ? freeName(i.name, taken, i.isDir) : i.name
        taken.add(free.toLowerCase())
        found.set(i.path, free)
      }
      names = found
    }
    const files: { item: FileItem; dir: string; name: string }[] = []
    const dirs: { parent: string; name: string }[] = []
    const walk = async (item: FileItem, dir: string, name: string): Promise<void> => {
      signal.throwIfAborted()
      if (!item.isDir) return void files.push({ item, dir, name })
      dirs.push({ parent: dir, name })
      for (const c of await listAll(a, item.path, signal)) await walk(c, under(dir, name), c.name)
    }
    for (const i of items) await walk(i, dest, names.get(i.path)!)
    for (const d of dirs) {
      signal.throwIfAborted()
      const path = under(d.parent, d.name)
      if (made.has(path)) continue
      try {
        await b.mkdir(d.parent, d.name)
      } catch (e) {
        // 이미 있는 폴더에는 안의 파일을 합친다
        if (!(await b.stat(path).then((i) => i.isDir, () => false))) throw e
      }
      made.add(path)
    }
    const total = files.reduce((n, f) => n + f.item.size, 0)
    let done = 0
    progress(0, total)
    for (const f of files) {
      signal.throwIfAborted()
      // 건너뛸 파일은 받지 않는다. 옮길 때는 원본도 남긴다
      const skip = policy === 'skip' && !finished.has(f.item.path) && (await b.stat(under(f.dir, f.name)).then(() => true, () => false))
      if (!finished.has(f.item.path) && !skip) {
        await b.upload(f.dir, f.name, { size: f.item.size, mtime: f.item.mtime, open: () => relay(a, f.item, signal) },
          policy === 'keep' ? 'error' : policy, { signal, onProgress: (n) => progress(done + Math.min(n, f.item.size), total) })
        finished.set(f.item.path, f.item)
      }
      progress((done += f.item.size), total)
    }
    sent = true
  }
  return async (c: JobContext): Promise<void> => {
    if (!sent) await run(c)
    if (move) await removeSource(from(), items, finished, c.signal)
  }
}

/** 원본 NAS에서 받는 흐름. 업로드가 다시 보내야 하면 처음부터 다시 받는다.
 *  목록의 크기와 다르면 실패시켜 반쪽 파일이 올라가지 않게 한다 */
function relay(p: NasProvider, item: FileItem, signal: AbortSignal): PassThrough {
  let got = 0
  const out = new PassThrough({ highWaterMark: 1 << 18 })
  const check = new Transform({
    transform(c: Buffer, _e, cb) {
      got += c.length
      cb(got > item.size ? new Error('파일이 그사이 바뀌었습니다') : null, c)
    },
    flush(cb) {
      cb(got === item.size ? null : new Error('파일을 끝까지 받지 못했습니다'))
    },
  })
  p.download(item.path, { signal })
    .then((d) => pipeline(d.body, check, out, { signal }))
    .catch((e: Error) => out.destroy(e))
  return out
}

/** 받는 동안 생기거나 바뀐 파일, 건너뛴 파일이 있으면 받은 파일만 지우고 폴더는 남긴다 */
async function removeSource(p: NasProvider, items: FileItem[], got: Map<string, FileItem>, signal: AbortSignal): Promise<void> {
  const safe: string[] = []
  let clean = true
  const look = async (i: FileItem): Promise<void> => {
    if (i.isDir) for (const c of await listAll(p, i.path, signal)) await look(c)
    else {
      const g = got.get(i.path)
      if (g && g.size === i.size && g.mtime === i.mtime) safe.push(i.path)
      else clean = false
    }
  }
  for (const i of items) await look(i.isDir ? i : await p.stat(i.path))
  const paths = clean ? items.map((i) => i.path) : safe
  for (let i = 0; i < paths.length; i += 200) await p.remove(paths.slice(i, i + 200), { signal })
}
