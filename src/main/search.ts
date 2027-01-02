// NAS마다 파일 이름을 모아 둔 색인. 검색할 때 NAS에 묻지 않아 바로 나온다.
import { mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { Worker } from 'node:worker_threads'
import type { FileItem, NasProvider } from '../nas/types.ts'
import type { DupQuery, Duplicates, Found, IndexView } from '../shared/api.ts'
import { listAll } from './connections.ts'
import { message } from './errors.ts'
import { findIn, LIMIT, type Answer, type Ask, type Row } from './finder.ts'

export { LIMIT }

const DAY = 24 * 3600_000
/** NAS가 다른 일을 하는 데 방해되지 않도록 동시에 조금만 읽는다 */
const AT_ONCE = 2
/** 같은 파일 묶음은 비울 수 있는 크기가 큰 것부터 이만큼만 보여 준다 */
export const GROUPS = 10000
/** 휴지통과 NAS가 내부용으로 쓰는 폴더 */
const SKIP = new Set(['#recycle', '#snapshot', '@eaDir', '@tmp'])
/** 저장 방식이 바뀌면 올린다. 색인은 다시 만들 수 있으므로 옮기지 않고 버린다.
 *  2: 이름의 글자 색인(FTS5 trigram)을 더했다 */
const FORMAT = 2
/** 동시에 찾는 작업 스레드 수. 드라이브마다 나눠 찾는다 */
const FINDERS = 3
/** SQLITE_CORRUPT, SQLITE_NOTADB */
const damaged = (e: unknown) => [11, 26].includes(Number((e as { errcode?: number }).errcode) & 0xff)
const key = (s: string) => s.normalize('NFC').toLowerCase()

class Index {
  #db: DatabaseSync
  #insert: StatementSync
  #children: StatementSync
  #clear: StatementSync
  #below: StatementSync
  #dirsBelow: StatementSync
  #listed: StatementSync
  #known: StatementSync
  #inside: StatementSync
  /** 열었을 때의 값. 여기까지 읽혀야 쓸 수 있는 색인이다 */
  readonly start: { at: number; count: number }
  constructor(file: string) {
    this.#db = new DatabaseSync(file)
    try {
      // 다른 형식이면 버리고 새로 만든다. 예전 형식은 파일째 지워야 자리도 돌아온다
      const format = Number(this.#db.prepare('PRAGMA user_version').get()!.user_version)
      if (format !== FORMAT && this.#db.prepare("SELECT count(*) n FROM sqlite_master").get()!.n) throw new Error('format') // 밖으로 나가지 않는다. open()이 파일을 지우고 다시 만든다
      // REPLACE로 지운 줄도 글자 색인에서 빠지도록 트리거를 늘 부른다
      this.#db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA recursive_triggers=ON;
        CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, dir TEXT, name TEXT, key TEXT, isdir INT, size INT, mtime INT, gen INT);
        CREATE INDEX IF NOT EXISTS by_dir ON items(dir);
        CREATE VIRTUAL TABLE IF NOT EXISTS names USING fts5(key, content='items', content_rowid='id', tokenize='trigram', detail=none);
        CREATE TRIGGER IF NOT EXISTS items_in AFTER INSERT ON items BEGIN INSERT INTO names(rowid,key) VALUES(new.id,new.key); END;
        CREATE TRIGGER IF NOT EXISTS items_out AFTER DELETE ON items BEGIN INSERT INTO names(names,rowid,key) VALUES('delete',old.id,old.key); END;
        CREATE TRIGGER IF NOT EXISTS items_up AFTER UPDATE OF key ON items BEGIN INSERT INTO names(names,rowid,key) VALUES('delete',old.id,old.key); INSERT INTO names(rowid,key) VALUES(new.id,new.key); END;
        CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INT);
        CREATE TABLE IF NOT EXISTS dirs(dir TEXT PRIMARY KEY, at INT) WITHOUT ROWID;
        PRAGMA user_version=${FORMAT}`)
      this.#insert = this.#db.prepare('INSERT OR REPLACE INTO items(path,dir,name,key,isdir,size,mtime,gen) VALUES(?,?,?,?,?,?,?,?)')
      this.#children = this.#db.prepare('SELECT path FROM items WHERE dir=? AND isdir=1')
      this.#clear = this.#db.prepare('DELETE FROM items WHERE dir=?')
      this.#below = this.#db.prepare("DELETE FROM items WHERE path>=?||'/' AND path<?||'0'") // '0'은 '/' 바로 다음 글자
      this.#dirsBelow = this.#db.prepare("DELETE FROM dirs WHERE dir=? OR (dir>=?||'/' AND dir<?||'0')")
      this.#listed = this.#db.prepare('INSERT OR REPLACE INTO dirs VALUES(?,?)')
      this.#known = this.#db.prepare('SELECT at FROM dirs WHERE dir=?')
      this.#inside = this.#db.prepare('SELECT path,name,isdir,size,mtime FROM items WHERE dir=?')
      this.start = { at: this.get('at'), count: this.count }
    } catch (e) {
      this.#db.close() // Windows는 열려 있는 파일을 지우지 못한다
      throw e
    }
  }
  get(k: string): number {
    return Number(this.#db.prepare('SELECT v FROM meta WHERE k=?').get(k)?.v ?? 0)
  }
  set(k: string, v: number): void {
    this.#db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run(k, v)
  }
  get count(): number {
    return Number(this.#db.prepare('SELECT count(*) n FROM items').get()!.n)
  }
  /** 폴더 하나의 내용을 통째로 바꾼다. 없어진 하위 폴더는 그 아래까지 지운다 */
  put(dir: string, items: FileItem[], gen: number): void {
    const now = new Set(items.filter((i) => i.isDir).map((i) => i.path))
    this.#db.exec('BEGIN')
    try {
      for (const { path } of this.#children.all(dir) as { path: string }[]) if (!now.has(path)) { this.#below.run(path, path); this.#dirsBelow.run(path, path, path) }
      this.#clear.run(dir)
      for (const i of items) if (!SKIP.has(i.name)) this.#insert.run(i.path, dir, i.name, key(i.name), Number(i.isDir), i.size, i.mtime, gen)
      this.#listed.run(dir, Date.now())
      this.#db.exec('COMMIT')
    } catch (e) {
      this.#db.exec('ROLLBACK')
      throw e
    }
  }
  prune(gen: number): void {
    this.#db.prepare('DELETE FROM items WHERE gen<?').run(gen)
    this.#db.prepare("DELETE FROM dirs WHERE dir<>'/' AND dir NOT IN (SELECT path FROM items WHERE isdir=1)").run()
  }
  /** 지난번에 읽은 폴더의 내용. 읽은 적이 없으면 undefined */
  folder(dir: string): FileItem[] | undefined {
    if (!this.#known.get(dir)) return undefined
    return this.#inside.all(dir).map((r) => ({ path: String(r.path), name: String(r.name), isDir: !!r.isdir, size: Number(r.size), mtime: Number(r.mtime) }))
  }
  find(words: string[], hidden: boolean): Row[] {
    return findIn(this.#db, words, hidden)
  }
  /** 크기별 파일 수. 같은 크기가 둘 이상인 것만 같은 파일이 될 수 있다 */
  sizes(min: number, hidden: boolean): [number, number][] {
    const rows = this.#db.prepare(`SELECT size, count(*) n FROM items WHERE isdir=0 AND size>=?${hidden ? '' : " AND substr(name,1,1)<>'.'"} GROUP BY size`).all(min)
    return rows.map((r) => [Number(r.size), Number(r.n)])
  }
  /** 주어진 크기의 파일들 */
  sized(sizes: number[], hidden: boolean): (FileItem & { key: string })[] {
    this.#db.exec('CREATE TEMP TABLE IF NOT EXISTS want(size INTEGER PRIMARY KEY); DELETE FROM want; BEGIN')
    try {
      const add = this.#db.prepare('INSERT OR IGNORE INTO want VALUES(?)')
      for (const s of sizes) add.run(s)
      this.#db.exec('COMMIT')
    } catch (e) {
      this.#db.exec('ROLLBACK')
      throw e
    }
    const rows = this.#db.prepare(`SELECT i.path,i.name,i.key,i.size,i.mtime FROM items i JOIN want w ON i.size=w.size WHERE i.isdir=0${hidden ? '' : " AND substr(i.name,1,1)<>'.'"}`).all()
    this.#db.exec('DELETE FROM want')
    return rows.map((r) => ({ path: String(r.path), name: String(r.name), key: String(r.key), isDir: false, size: Number(r.size), mtime: Number(r.mtime) }))
  }
  /** 지운 항목과 그 아래를 뺀다 */
  gone(paths: string[]): void {
    this.#db.exec('BEGIN')
    try {
      const one = this.#db.prepare('DELETE FROM items WHERE path=?')
      for (const p of paths) { one.run(p); this.#below.run(p, p); this.#dirsBelow.run(p, p, p) }
      this.#db.exec('COMMIT')
    } catch (e) {
      this.#db.exec('ROLLBACK')
      throw e
    }
  }
  close(): void {
    this.#db.close()
  }
}

type Entry = { index: Index; view: IndexView; stop?: AbortController }

export class Search {
  #folder: string
  #provider: (id: string) => NasProvider
  #changed: () => void
  #entries = new Map<string, Promise<Entry>>()
  #views = new Map<string, IndexView>()
  /** 저절로 만드는 색인은 한 번에 한 NAS씩, 앱을 켜고 조금 지나서 한다. 화면의 목록 요청이 먼저다 */
  #chain: Promise<void> = Promise.resolve()
  #queued = new Set<string>()
  #from: number
  /** 찾기를 맡는 작업 스레드. 없으면 이 스레드에서 찾는다 */
  #finder?: () => Worker
  #pool: { worker: Worker; waiting: Map<number, (a: Answer) => void> }[] = []
  #asked = 0
  /** wait: 앱을 켠 뒤 저절로 색인을 만들기 시작할 때까지 (ms). finder: 찾기 스레드를 만든다 */
  constructor(folder: string, provider: (id: string) => NasProvider, changed: () => void, wait = 0, finder?: () => Worker) {
    this.#folder = folder
    this.#provider = provider
    this.#changed = changed
    this.#from = Date.now() + wait
    this.#finder = finder
  }

  /** n번째 찾기 스레드에 묻는다. 스레드가 죽으면 기다리던 것은 실패하고 다음에 새로 만든다 */
  #ask(n: number, m: Omit<Extract<Ask, { file: string }>, 'id'> | { close: string }): Promise<Answer> {
    let slot = this.#pool[n]
    if (!slot) {
      const worker = this.#finder!()
      worker.unref()
      const s = (slot = { worker, waiting: new Map<number, (a: Answer) => void>() })
      const fail = (error: string) => {
        if (this.#pool[n] === s) delete this.#pool[n]
        for (const done of s.waiting.values()) done({ id: 0, error })
        s.waiting.clear()
      }
      worker.on('message', (a: Answer) => { s.waiting.get(a.id)?.(a); s.waiting.delete(a.id) })
      worker.on('error', (e) => fail(e.message))
      worker.on('exit', () => fail('찾기를 멈췄습니다'))
      this.#pool[n] = slot
    }
    const id = ++this.#asked
    return new Promise((done) => {
      slot.waiting.set(id, done)
      slot.worker.postMessage({ ...m, id })
    })
  }
  /** 파일을 지우기 전에 찾기 스레드가 연 것을 닫는다. Windows는 열린 파일을 지우지 못한다 */
  async #release(id: string): Promise<void> {
    const file = this.#files(id)[0]!
    await Promise.all(this.#pool.map((_, n) => this.#ask(n, { close: file })))
  }

  view(id: string): IndexView {
    return this.#views.get(id) ?? { state: 'none', count: 0, at: 0 }
  }
  #set(id: string, e: Entry, v: Partial<IndexView>): void {
    e.view = { ...e.view, ...v }
    this.#views.set(id, e.view)
    this.#changed()
  }
  #files = (id: string) => ['', '-wal', '-shm'].map((x) => join(this.#folder, `${id}.db${x}`))
  open(id: string): Promise<Entry> {
    let p = this.#entries.get(id)
    if (!p) {
      p = (async () => {
        await mkdir(this.#folder, { recursive: true, mode: 0o700 })
        const load = () => new Index(this.#files(id)[0]!)
        let index: Index
        try {
          index = load()
        } catch {
          // 깨진 색인은 버리고 다시 만든다
          await Promise.all(this.#files(id).map((f) => rm(f, { force: true })))
          index = load()
        }
        const { at, count } = index.start
        const e: Entry = { index, view: { state: at ? 'ready' : 'none', count, at } }
        this.#views.set(id, e.view)
        this.#changed()
        return e
      })()
      this.#entries.set(id, p)
      p.catch(() => this.#entries.delete(id))
    }
    return p
  }

  /** 목록에 없는 NAS의 색인을 지운다. 지우는 중에 앱이 꺼졌으면 남아 있을 수 있다 */
  async tidy(ids: string[]): Promise<void> {
    for (const f of await readdir(this.#folder).catch(() => [])) if (/\.db(-wal|-shm)?$/.test(f) && !ids.includes(f.replace(/\.db.*$/, ''))) await rm(join(this.#folder, f), { force: true })
  }

  /** 하루가 지났거나 만든 적이 없으면 다시 읽는다 */
  async auto(id: string): Promise<void> {
    const e = await this.open(id)
    if (Date.now() - e.view.at <= DAY || e.stop || this.#queued.has(id)) return
    this.#queued.add(id)
    const run = this.#chain.then(async () => {
      try {
        const wait = this.#from - Date.now()
        if (wait > 0) await new Promise<void>((ok) => setTimeout(ok, wait).unref())
        if (this.#entries.has(id)) await this.build(id)
      } finally {
        this.#queued.delete(id)
      }
    })
    this.#chain = run.catch(() => {})
    return run
  }

  /** 색인에서 이름과 크기(또는 크기만)가 같은 파일을 찾는다. 여러 드라이브에 걸친 것도 찾는다 */
  async duplicates(q: DupQuery, hidden: boolean): Promise<Duplicates> {
    const ready: [string, Index][] = []
    for (const id of q.ids) {
      const e = await this.open(id).catch(() => undefined)
      if (e && e.view.at) ready.push([id, e.index])
    }
    const min = Math.max(1, q.min)
    const count = new Map<number, number>()
    for (const [, index] of ready) {
      for (const [size, n] of index.sizes(min, hidden)) count.set(size, (count.get(size) ?? 0) + n)
      await new Promise((ok) => setImmediate(ok)) // 큰 색인을 읽는 동안 다른 요청도 받는다
    }
    const sizes = [...count].filter(([, n]) => n > 1).map(([s]) => s)
    const groups = new Map<string, Found[]>()
    for (const [id, index] of ready) {
      for (const { key, ...i } of index.sized(sizes, hidden)) {
        const k = q.by === 'name' ? `${i.size}/${key}` : String(i.size)
        let g = groups.get(k)
        if (!g) groups.set(k, (g = []))
        g.push({ ...i, conn: id })
      }
      await new Promise((ok) => setImmediate(ok))
    }
    const by = new Intl.Collator('ko', { numeric: true })
    const all = [...groups.values()].filter((g) => g.length > 1).map((items) => ({ size: items[0]!.size, items: items.sort((a, b) => a.mtime - b.mtime || by.compare(a.path, b.path)) }))
    all.sort((a, b) => b.size * (b.items.length - 1) - a.size * (a.items.length - 1) || by.compare(a.items[0]!.name, b.items[0]!.name))
    let files = 0
    let wasted = 0
    for (const g of all) { files += g.items.length; wasted += g.size * (g.items.length - 1) }
    return { groups: all.slice(0, GROUPS), more: all.length > GROUPS, files, wasted }
  }

  /** 앱에서 지운 항목을 색인에서도 뺀다 */
  async gone(id: string, paths: string[]): Promise<void> {
    const e = await this.#entries.get(id)
    e?.index.gone(paths)
  }

  /** 지난번에 읽은 폴더의 내용. 연결되기 전이나 NAS가 답하기 전에 먼저 보여 준다 */
  async cached(id: string, dir: string): Promise<FileItem[] | undefined> {
    return (await this.open(id)).index.folder(dir)
  }

  async build(id: string): Promise<void> {
    const e = await this.open(id)
    if (e.stop) return
    const stop = (e.stop = new AbortController())
    const gen = e.index.get('gen') + 1
    e.index.set('gen', gen)
    this.#set(id, e, { state: 'building', error: undefined, folders: 0 })
    let folders = 0
    let shown = 0
    /** 이번에 읽은 항목 수. 만드는 동안 전체를 세면 큰 색인에서 매번 느리다 */
    let seen = 0
    try {
      const queue = ['/']
      const visit = async (dir: string) => {
        let items: FileItem[]
        try {
          items = await listAll(this.#provider(id), dir, stop.signal)
        } catch (err) {
          // 권한이 없는 폴더는 건너뛴다. 연결 문제면 멈춘다
          const denied = (err as Error).name === 'SynologyError' ? (err as { api?: string }).api !== 'SYNO.API.Auth' : [403, 404].includes((err as { status?: number }).status ?? 0)
          if (dir === '/' || !denied) throw err
          return
        }
        stop.signal.throwIfAborted()
        e.index.put(dir, items, gen)
        folders++
        seen += items.length
        for (const i of items) if (i.isDir && !SKIP.has(i.name)) queue.push(i.path)
        if (Date.now() - shown > 1000) {
          shown = Date.now()
          this.#set(id, e, { count: seen, folders })
        }
      }
      const active = new Set<Promise<void>>()
      while (queue.length || active.size) {
        while (queue.length && active.size < AT_ONCE) {
          const p: Promise<void> = visit(queue.pop()!).finally(() => active.delete(p))
          active.add(p)
        }
        try {
          await Promise.race(active)
        } catch (err) {
          stop.abort()
          await Promise.allSettled(active)
          throw err
        }
      }
      // 이번에 보지 못한 것은 지워졌거나 옮겨진 것이다
      e.index.prune(gen)
      const at = Date.now()
      e.index.set('at', at)
      this.#set(id, e, { state: 'ready', at, count: e.index.count, folders })
    } catch (err) {
      if (damaged(err)) await this.forget(id)
      else if (this.#entries.has(id)) this.#set(id, e, { state: e.view.at ? 'ready' : 'none', count: e.index.count, error: (err as Error).name === 'AbortError' ? '멈췄습니다' : message(err) })
    } finally {
      e.stop = undefined
    }
  }
  async stop(id: string): Promise<void> {
    (await this.#entries.get(id))?.stop?.abort()
  }
  /** 방금 본 폴더로 색인을 새롭게 한다 */
  /** 앱에서 본 폴더는 색인에 바로 반영하고, 다음에 열 때 먼저 보여 줄 수 있게 둔다 */
  async seen(id: string, dir: string, items: FileItem[]): Promise<void> {
    const e = await this.open(id)
    e.index.put(dir, items, e.index.get('gen'))
  }

  async find(q: string, ids: string[], hidden: boolean): Promise<{ items: Found[]; more: boolean }> {
    const words = key(q).split(/\s+/).filter(Boolean).slice(0, 8)
    if (!words.length) return { items: [], more: false }
    // 드라이브마다 다른 스레드에서 한꺼번에 찾는다
    const each = await Promise.all(ids.map(async (id, n): Promise<Found[]> => {
      try {
        const e = await this.open(id)
        // 색인을 만들기 전에는 본 폴더만 들어 있어 찾은 결과가 모자라다
        if (!e.view.at && !e.stop) return []
        let rows: Row[]
        if (!this.#finder) rows = e.index.find(words, hidden)
        else {
          const a = await this.#ask(n % FINDERS, { file: this.#files(id)[0]!, words, hidden })
          if (a.error !== undefined) throw Object.assign(new Error(a.error), { errcode: a.errcode })
          rows = a.rows!
        }
        return rows.map((i) => ({ ...i, conn: id }))
      } catch (e) {
        if (!damaged(e)) throw e
        await this.forget(id) // 깨진 색인은 버린다. 화면에 '색인 만들기'가 나온다
        return []
      }
    }))
    const all = each.flat()
    const rank = (i: Found) => { const n = key(i.name); return (n === words[0] ? 0 : n.startsWith(words[0]!) ? 1 : 2) * 2 + Number(!i.isDir) }
    const by = new Intl.Collator('ko', { numeric: true })
    const ranked = all.map((i) => [rank(i), i] as const).sort((a, b) => a[0] - b[0] || by.compare(a[1].name, b[1].name) || by.compare(a[1].path, b[1].path))
    return { items: ranked.slice(0, LIMIT).map((x) => x[1]), more: ranked.length > LIMIT }
  }

  async forget(id: string): Promise<void> {
    const p = this.#entries.get(id)
    this.#entries.delete(id)
    this.#views.delete(id)
    const e = await p?.catch(() => undefined)
    e?.stop?.abort()
    e?.index.close()
    await this.#release(id)
    await Promise.all(this.#files(id).map((f) => rm(f, { force: true })))
    this.#changed()
  }
  async close(): Promise<void> {
    for (const s of this.#pool) void s?.worker.terminate()
    this.#pool = []
    const all = [...this.#entries.values()]
    this.#entries.clear()
    for (const p of all) {
      const e = await p.catch(() => undefined)
      e?.stop?.abort()
      e?.index.close()
    }
  }
}
