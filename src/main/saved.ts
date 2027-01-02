// 중복 파일 찾기의 결과를 파일로 남긴다. 한 번에 다 정리하지 못해도 나중에 불러와 이어서 한다
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DupQuery, Duplicates, SavedDup } from '../shared/api.ts'
import { replace } from '../nas/replace.ts'

/** 이보다 많으면 오래된 것부터 지운다 */
export const KEEP = 20
type File = Duplicates & { at: number; query: DupQuery }

export class SavedResults {
  #folder: string
  /** 같은 파일을 동시에 고쳐 쓰지 않는다 */
  #chain: Promise<unknown> = Promise.resolve()
  constructor(folder: string) {
    this.#folder = folder
  }

  #path(id: string): string {
    if (!/^\d+$/.test(id)) throw new Error('잘못된 요청입니다')
    return join(this.#folder, `${id}.json`)
  }
  #queue<T>(run: () => Promise<T>): Promise<T> {
    const p = this.#chain.then(run, run)
    this.#chain = p.catch(() => {})
    return p
  }
  async #write(id: string, f: File): Promise<void> {
    await mkdir(this.#folder, { recursive: true })
    const tmp = `${this.#path(id)}.tmp`
    await writeFile(tmp, JSON.stringify(f))
    await replace(tmp, this.#path(id))
  }
  async #read(id: string): Promise<File> {
    const path = this.#path(id)
    try {
      return JSON.parse(await readFile(path, 'utf8')) as File
    } catch {
      throw new Error('저장한 결과를 찾을 수 없습니다')
    }
  }
  static #summary(id: string, f: File): SavedDup {
    return { id, at: f.at, query: f.query, groups: f.groups.length, files: f.files, wasted: f.wasted }
  }

  /** 새 결과를 남기고 그 id(남긴 시각)를 돌려준다. 같은 밀리초에 두 번 남겨도 겹치지 않는다 */
  save(query: DupQuery, d: Duplicates, now = Date.now()): Promise<string> {
    return this.#queue(async () => {
      const have = await this.#ids()
      // 시계가 뒤로 가도 새것이 늘 가장 크다
      const at = Math.max(now, ...have.map((x) => Number(x) + 1))
      const id = String(at)
      await this.#write(id, { ...d, saved: undefined, at, query })
      for (const old of [...have, id].sort((a, b) => Number(b) - Number(a)).slice(KEEP)) await rm(this.#path(old), { force: true })
      return id
    })
  }

  async #ids(): Promise<string[]> {
    const names = await readdir(this.#folder).catch(() => [] as string[])
    return names.flatMap((n) => { const m = /^(\d+)\.json$/.exec(n); return m ? [m[1]!] : [] })
  }

  /** 새것부터 */
  list(): Promise<SavedDup[]> {
    return this.#queue(async () => {
      const ids = (await this.#ids()).sort((a, b) => Number(b) - Number(a))
      const all = await Promise.all(ids.map(async (id) => { try { return SavedResults.#summary(id, await this.#read(id)) } catch { return undefined } }))
      return all.filter((x) => x !== undefined)
    })
  }

  open(id: string): Promise<Duplicates & { at: number; query: DupQuery }> {
    return this.#queue(async () => ({ ...(await this.#read(id)), saved: id }))
  }

  /** 지운 파일을 결과에서 뺀다. 하나만 남은 묶음도 뺀다 */
  prune(id: string, gone: { conn: string; path: string }[]): Promise<void> {
    return this.#queue(async () => {
      const f = await this.#read(id)
      const out = new Set(gone.map((g) => `${g.conn}\n${g.path}`))
      const groups = f.groups.map((g) => ({ ...g, items: g.items.filter((i) => !out.has(`${i.conn}\n${i.path}`)) })).filter((g) => g.items.length > 1)
      let files = 0
      let wasted = 0
      for (const g of groups) { files += g.items.length; wasted += g.size * (g.items.length - 1) }
      await this.#write(id, { ...f, groups, files, wasted })
    })
  }

  remove(id: string): Promise<void> {
    return this.#queue(() => rm(this.#path(id), { force: true }))
  }
}
