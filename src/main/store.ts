// 설정과 NAS 목록. 비밀번호와 기기 값은 OS 보안 저장소의 키로 암호화한 값만 파일에 적는다.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Protocol } from '../shared/address.ts'
import type { Settings } from '../shared/api.ts'
import { replace } from '../nas/replace.ts'

export type Saved = { id: string; name: string; host: string; port: number; account: string; protocol?: Protocol; useOtp?: boolean; color?: number; fingerprint?: string; save: boolean; remember: boolean; secret?: string }
type Data = { settings: Settings; connections: Saved[] }
export const DEFAULTS: Settings = {
  language: 'auto', infoWidth: 232,
  skin: 'auto', mode: 'system', view: 'list', closeToTray: true,
  startTabs: 'first', openWith: 'double', treeFollow: true, showExt: true, showHidden: false, foldersFirst: true, checkboxes: false, compact: false, relativeDate: false, infoPane: true,
  openIn: 'app', downloadFolder: '', confirmDelete: true, warnExt: true, autoUpdate: true, sortKey: 'name', sortDesc: false, searchIn: 'nas', autoIndex: true, lastTabs: [], favorites: [],
}

export class Store {
  data: Data = { settings: { ...DEFAULTS }, connections: [] }
  #file: string
  #writing: Promise<void> = Promise.resolve()
  constructor(file: string) {
    this.#file = file
  }

  async load(): Promise<void> {
    let text: string
    try {
      text = await readFile(this.#file, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return
      throw e
    }
    try {
      const d = JSON.parse(text) as Partial<Data>
      this.data = { settings: { ...DEFAULTS, ...d.settings }, connections: Array.isArray(d.connections) ? d.connections : [] }
    } catch {
      // 깨진 파일은 덮어쓰지 않고 옆에 남긴다
      await rename(this.#file, `${this.#file}.broken-${Date.now()}`)
    }
  }

  /** 쓰다가 꺼져도 이전 파일이 남도록 새 파일에 쓰고 바꾼다 */
  save(): Promise<void> {
    const run = async () => {
      await mkdir(dirname(this.#file), { recursive: true })
      const tmp = `${this.#file}.tmp`
      await writeFile(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 })
      await replace(tmp, this.#file)
    }
    this.#writing = this.#writing.then(run, run)
    return this.#writing
  }
}
