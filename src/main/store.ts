// 설정과 NAS 목록. 비밀번호와 기기 값은 OS 보안 저장소의 키로 암호화한 값만 파일에 적는다.
import { mkdir, open, readFile, rename } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Protocol } from '../shared/address.ts'
import type { Settings } from '../shared/api.ts'
import type { CloudKind } from '../shared/cloud.ts'
import { replace } from '../nas/replace.ts'

/** 클라우드는 host와 port가 비어 있고 account는 로그인한 계정이다 */
/** quick: QuickConnect로 지난번에 바로 닿은 주소. 다음에는 안내 서버에 묻지 않고 먼저 시험한다 */
export type Saved = { id: string; name: string; cloud?: CloudKind; quick?: { host: string; port: number; protocol?: 'https' | 'http' }; clientId?: string; host: string; port: number; account: string; protocol?: Protocol; useOtp?: boolean; color?: number; fingerprint?: string; save: boolean; remember: boolean; secret?: string
  /** DSM이 알려 준 API 목록. 켤 때 묻지 않고 바로 로그인한다 */
  apis?: Record<string, { path: string; minVersion: number; maxVersion: number }>
  /** 앱을 끌 때 남겨 둔 세션(암호화). 켤 때 한 번 쓰고 지운다 */
  session?: string }
type Data = { settings: Settings; connections: Saved[] }
export const DEFAULTS: Settings = {
  language: 'auto', infoWidth: 232,
  skin: 'auto', mode: 'system', view: 'list', closeToTray: true,
  startTabs: 'local', openWith: 'double', treeFollow: true, showExt: true, showHidden: false, foldersFirst: true, checkboxes: false, compact: false, relativeDate: false, infoPane: true,
  openIn: 'app', downloadFolder: '', confirmDelete: true, warnExt: true, autoUpdate: true, sortKey: 'name', sortDesc: false, searchIn: 'nas', autoIndex: true, lastTabs: [], favorites: [], split: false, leftPane: true, splitAt: [], splitRatio: 50,
}

/** 모르는 설정과 종류가 다른 값은 버리고 기본값을 쓴다 */
function clean(x: unknown): Data {
  const d = x as Partial<Data>
  if (!d || typeof d !== 'object') throw new Error()
  const settings = { ...DEFAULTS }
  for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    const v = d.settings?.[k]
    if (typeof v === typeof DEFAULTS[k] && Array.isArray(v) === Array.isArray(DEFAULTS[k])) Object.assign(settings, { [k]: v })
  }
  // 0.0.20까지의 'first'(첫 번째 NAS)는 기본값이었다. 이제 기본은 내 컴퓨터다
  if (!['local', 'nas', 'last'].includes(settings.startTabs)) settings.startTabs = DEFAULTS.startTabs
  const connections = (Array.isArray(d.connections) ? d.connections : []).filter((c) => typeof c?.id === 'string' && /^[\w-]+$/.test(c.id) && typeof c.host === 'string' && typeof c.account === 'string')
  return { settings, connections }
}

export class Store {
  data: Data = { settings: { ...DEFAULTS }, connections: [] }
  #file: string
  #writing: Promise<void> = Promise.resolve()
  constructor(file: string) {
    this.#file = file
  }

  async load(): Promise<void> {
    for (const file of [this.#file, `${this.#file}.bak`]) {
      let text: string
      try {
        text = await readFile(file, 'utf8')
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw e
      }
      try {
        this.data = clean(JSON.parse(text))
        return
      } catch {
        // 깨진 파일은 덮어쓰지 않고 옆에 남기고, 똑같이 적어 둔 사본에서 되살린다
        await rename(file, `${file}.broken`)
      }
    }
  }

  /** 쓰다가 꺼져도 이전 파일이 남도록 새 파일에 쓰고 바꾼다 */
  save(): Promise<void> {
    const run = async () => {
      await mkdir(dirname(this.#file), { recursive: true })
      const text = JSON.stringify(this.data, null, 2)
      // 사본도 같은 내용으로 바꾼다. 지운 NAS의 비밀번호가 사본에 남지 않는다
      for (const file of [this.#file, `${this.#file}.bak`]) {
        const tmp = `${file}.tmp`
        const f = await open(tmp, 'w', 0o600)
        try {
          await f.writeFile(text)
          await f.sync() // 이름을 바꾼 뒤 전원이 나가도 빈 파일이 되지 않는다
        } finally {
          await f.close()
        }
        await replace(tmp, file)
      }
    }
    this.#writing = this.#writing.then(run, run)
    return this.#writing
  }
}
