// 화면과 메인 프로세스가 주고받는 것. 비밀번호 원문과 세션은 화면으로 보내지 않는다.
import type { FileItem } from '../nas/types.ts'
import type { Lang } from './i18n.ts'
import type { SetupLink } from './cloud.ts'
import type { Protocol } from './address.ts'
import type { CloudKind } from './cloud.ts'
export type { FileItem }
/** 내 컴퓨터. NAS의 id와 같은 자리에 쓴다 */
export const LOCAL = 'local'

/** 메뉴 막대와 트레이에서 여는 화면 */
export type Command = 'settings' | 'help'
/** 탭과 즐겨찾기가 가리키는 폴더 */
export type Place = { conn: string; path: string }

export type Settings = {
  language: 'auto' | Lang
  skin: 'auto' | 'win' | 'mac'
  mode: 'system' | 'light' | 'dark'
  view: 'list' | 'tile'
  closeToTray: boolean
  /** local: 내 컴퓨터, nas: 첫 번째 드라이브, last: 지난번 탭 */
  startTabs: 'local' | 'nas' | 'last'
  openWith: 'double' | 'single'
  treeFollow: boolean
  showExt: boolean
  showHidden: boolean
  foldersFirst: boolean
  checkboxes: boolean
  compact: boolean
  relativeDate: boolean
  infoPane: boolean
  infoWidth: number
  openIn: 'app' | 'outside'
  /** 비어 있으면 OS의 다운로드 폴더, ask면 받을 때마다 묻는다 */
  downloadFolder: string
  confirmDelete: boolean
  warnExt: boolean
  autoUpdate: boolean
  sortKey: 'name' | 'mtime' | 'kind' | 'size'
  sortDesc: boolean
  /** 검색할 범위. folder는 보고 있는 폴더만 */
  searchIn: 'folder' | 'nas' | 'all'
  autoIndex: boolean
  lastTabs: Place[]
  favorites: Place[]
  /** 목록을 왼쪽과 오른쪽 두 칸으로 나눠 본다 */
  split: boolean
  /** 사이드바를 펼쳐 보인다. 접으면 드라이브 아이콘만 남는다 */
  leftPane: boolean
  /** 오른쪽 칸이 보던 곳. 비어 있으면 처음 나눌 때 다른 드라이브를 연다 */
  splitAt: Place[]
  /** 왼쪽 칸의 너비. 목록 전체의 백분율 */
  splitRatio: number
}
export type ConnectionStatus = 'connecting' | 'connected' | 'offline' | 'login'
export type ConnectionView = {
  id: string; name: string; protocol: Protocol; host: string; port: number; account: string
  save: boolean; useOtp: boolean; remember: boolean; color: number; status: ConnectionStatus; error?: string; index: IndexView
  /** 클라우드면 서비스와 등록한 앱의 클라이언트 ID. account는 로그인한 계정 */
  cloud?: CloudKind; clientId?: string
}
/** at: 마지막으로 다 읽은 시각. 0이면 아직 없다 */
export type IndexView = { state: 'none' | 'building' | 'ready'; count: number; at: number; folders?: number; error?: string }
export type Found = FileItem & { conn: string }
/** by: name은 이름과 크기가, size는 크기만 같으면 같은 파일로 본다 */
export type DupQuery = { by: 'name' | 'size'; min: number; ids: string[] }
/** wasted: 하나만 남기면 비울 수 있는 크기 */
export type Duplicates = { groups: { size: number; items: Found[] }[]; more: boolean; files: number; wasted: number; /** 저장한 결과의 id */ saved?: string }
/** 저장해 둔 중복 찾기 결과. 수는 아직 남은 것이다 */
export type SavedDup = { id: string; at: number; query: DupQuery; groups: number; files: number; wasted: number }
export type MediaPlan = { mode: 'direct' | 'copy' | 'encode'; duration: number; video?: string; audio?: string }
/** 정보 창에 보여 줄 문서의 앞부분. note는 보여 줄 수 없는 이유 */
export type DocPreview = { text?: string; rows?: string[][]; image?: string; note?: string }
/** 압축 파일 안의 항목. path는 '/'로 나눈 상대 경로. packed: 압축된 크기. locked: 암호가 걸림 */
export type ArchiveEntry = { path: string; isDir: boolean; size: number; packed: number; mtime: number; locked?: boolean }
/** more: 많아서 앞의 것만 읽었다. note: 목록을 볼 수 없는 이유 */
export type ArchiveList = { format: string; entries: ArchiveEntry[]; more: boolean; note?: string }
export type MediaInfo = {
  duration: number; container: string; /** kb/s */ bitrate: number
  video?: { codec: string; profile: string; width: number; height: number; fps: number; bits: number; hdr: string }
  audio?: { codec: string; rate: number; channels: string; bitrate: number; count: number }
  /** 음악 파일에 든 앨범 그림 */
  cover: boolean
  tags: Partial<Record<'title' | 'artist' | 'album' | 'album_artist' | 'date' | 'genre' | 'track', string>>
}
export type ConnectionInput = {
  id?: string; name: string; protocol: Protocol; host: string; port: number; account: string
  /** 포트를 적지 않았을 때 DSM이 있는지 차례로 볼 포트 */
  ports?: number[]
  /** 비워 두면 저장된 비밀번호를 쓴다 */
  password?: string; save: boolean; color?: number
  /** remember: 이 기기에서는 OTP를 다시 묻지 않는다 */
  useOtp: boolean; otp?: string; remember: boolean
  /** 사용자가 승인한 인증서 지문 */
  approve?: string
}
/** login이 false면 이름과 색만 바꾼다. 비밀키는 비워 두면 저장된 것을 쓴다 */
export type Nearby = { name: string; host: string; http?: number; https?: number; model?: string }
export type CloudInput = { id?: string; kind: CloudKind; name: string; color?: number; clientId: string; clientSecret?: string; login: boolean }
export type Certificate = { fingerprint: string; subject: string; validTo: string; changed: boolean }
export type ConnectResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'otp' | 'login' | 'error'; message: string }
  | { ok: false; reason: 'certificate'; message: string; certificate: Certificate }

export type Policy = 'error' | 'overwrite' | 'skip' | 'keep'
export type JobKind = 'upload' | 'download' | 'copy' | 'move' | 'delete'
export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'canceled'
export type JobView = { id: number; kind: JobKind; connection: string; title: string; status: JobStatus; done: number; total: number; error?: string; /** 초당 바이트 */ speed?: number; /** 다시 받을 수 있다 */ again: boolean; /** 저장한 위치를 열 수 있다 */ saved: boolean }
/** 고른 파일은 번호로만 가리킨다 */
export type Staged = { token: string; names: string[] }
export type UpdateView = {
  current: string
  /** ready: 다 받았고 진행 중인 전송 때문에 기다린다 */
  phase: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'installing'
  next?: string; progress?: number; error?: string
  /** 스스로 바꿀 수 없어 내려받는 페이지를 연다 */
  manual: boolean
}
export type State = { lang: Lang; settings: Settings; connections: ConnectionView[]; jobs: JobView[]; update: UpdateView; /** 지원하지 않는 OS면 없다 */ autoStart?: boolean; /** OS의 다운로드 폴더 */ downloads: string }

/** 설정 > 정보 */
export type License = { name: string; version: string; license: string; text: string }
export type About = { os: string; electron: string; chromium: string; licenses: License[] }
export type Link = 'source' | 'wiki' | 'issues' | 'changes' | 'chromium' | SetupLink

export type Api = {
  state(): Promise<State>
  /** 화면을 처음 그렸다. 그 뒤에 드라이브에 연결한다 */
  shown(): Promise<void>
  setSettings(patch: Partial<Settings>): Promise<void>
  connect(input: ConnectionInput): Promise<ConnectResult>
  /** 기본 브라우저에서 로그인한다. 로그인을 마치거나 취소할 때까지 기다린다 */
  cloudLogin(input: CloudInput): Promise<ConnectResult>
  cancelLogin(): Promise<void>
  reconnect(id: string): Promise<void>
  removeConnection(id: string): Promise<void>
  list(id: string, path: string): Promise<FileItem[]>
  /** 지난번에 읽어 둔 폴더 내용. 연결 전에도 쓸 수 있다. 없으면 null */
  cached(id: string, path: string): Promise<FileItem[] | null>
  mkdir(id: string, parent: string, name: string): Promise<void>
  rename(id: string, path: string, name: string): Promise<void>
  existing(id: string, dest: string, names: string[]): Promise<string[]>
  pickUpload(folder: boolean): Promise<Staged | null>
  pickDownload(id: string, items: FileItem[]): Promise<{ token: string; conflicts: string[] } | null>
  upload(token: string, id: string, dest: string, policy: Policy): Promise<void>
  download(token: string, policy: Policy): Promise<void>
  /** 한 NAS 안에서, 또는 NAS와 내 컴퓨터 사이에서 복사하거나 옮긴다 */
  transfer(from: string, paths: string[], to: string, dest: string, move: boolean, policy: Policy): Promise<void>
  remove(id: string, paths: string[]): Promise<void>
  /** 읽기 전용 사본을 받아 컴퓨터의 기본 앱으로 연다 */
  openOutside(id: string, item: FileItem): Promise<void>
  /** 내 컴퓨터의 파일을 탐색기나 Finder에서 보여 준다 */
  reveal(path: string): Promise<void>
  /** 내 컴퓨터의 실제 경로 (C:\\사진) */
  realPath(path: string): Promise<string>
  copyText(text: string): Promise<void>
  cancelJob(id: number): Promise<void>
  retryJob(id: number): Promise<void>
  /** 끝난 항목을 목록에서만 지운다 */
  removeJob(id: number): Promise<void>
  revealJob(id: number): Promise<void>
  clearJobs(): Promise<void>
  /** 색인에서 찾는다. id가 없으면 모든 NAS */
  search(q: string, id?: string): Promise<{ items: Found[]; more: boolean }>
  buildIndex(id: string): Promise<void>
  /** 색인에서 같은 파일을 찾는다. 색인이 없는 드라이브는 건너뛴다 */
  /** 찾은 결과는 저장하고, 그 id를 saved에 넣어 돌려준다 */
  duplicates(q: DupQuery): Promise<Duplicates>
  savedDuplicates(): Promise<SavedDup[]>
  openDuplicates(id: string): Promise<Duplicates & { at: number; query: DupQuery }>
  /** 지운 파일을 저장한 결과에서 뺀다 */
  pruneDuplicates(id: string, gone: { conn: string; path: string }[]): Promise<void>
  forgetDuplicates(id: string): Promise<void>
  /** 압축 파일 안의 목록 */
  archive(id: string, path: string, size: number): Promise<ArchiveList>
  stopIndex(id: string): Promise<void>
  /** 영상이나 음악을 어떻게 재생할지. hevc: 이 컴퓨터가 HEVC를 풀 수 있는지 */
  media(id: string, path: string, hevc: boolean): Promise<MediaPlan>
  mediaInfo(id: string, path: string): Promise<MediaInfo | null>
  /** 앞의 요청은 멈춘다 */
  docPreview(id: string, path: string, size: number): Promise<DocPreview>
  diagnose(id: string): Promise<string>
  /** 같은 네트워크에서 Bonjour로 알리는 Synology NAS */
  discoverNas(): Promise<Nearby[]>
  /** path가 있는 저장소의 전체와 남은 공간(바이트). 모르면 null */
  space(id: string, path: string): Promise<{ total: number; free: number } | null>
  about(): Promise<About>
  /** 정해 둔 페이지만 연다 */
  openLink(to: Link): Promise<void>
  checkUpdate(): Promise<void>
  setAutoStart(on: boolean): Promise<void>
  pickDownloadFolder(): Promise<void>
  /** 암호를 주면 비밀번호까지 넣어 잠근다. 취소하면 false */
  exportNas(passphrase?: string): Promise<boolean>
  pickImport(): Promise<{ token: string; name: string; locked: boolean } | null>
  importNas(token: string, passphrase?: string): Promise<{ added: number; skipped: number }>
  runUpdate(): Promise<void>
}
/** preload가 화면에 내주는 것 */
export type Bridge = Api & {
  platform: string
  stageFiles(files: File[]): Promise<Staged>
  /** 메뉴 막대와 트레이에서 고른 것 */
  onCommand(listener: (name: Command) => void): () => void
  onState(listener: (s: State) => void): () => void
}
