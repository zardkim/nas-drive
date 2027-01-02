import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { arch, hostname, release, userInfo } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, powerMonitor, protocol, safeStorage, session, shell, Tray, type MenuItemConstructorOptions } from 'electron'
import { LOCAL } from '../shared/api.ts'
import type { Api, Command, FileItem, License, Policy, Settings, State } from '../shared/api.ts'
import { parseAddress, portIn } from '../shared/address.ts'
import { isCloud, isSetupLink, SETUP_LINKS } from '../shared/cloud.ts'
import { canOpenOutside, fileUrl, openKind, SCHEME } from '../shared/open.ts'
import { NAS_COLORS, THEMES, themeKey } from '../shared/themes.ts'
import { LocalProvider, systemRoots } from '../nas/local.ts'
import { Connections } from './connections.ts'
import { docPreview } from './docs.ts'
import { archiveKind, listArchive } from './archive.ts'
import { discover } from './mdns.ts'
import { message } from './errors.ts'
import { Jobs } from './jobs.ts'
import { Media } from './media.ts'
import { pack, read } from './portable.ts'
import { Search } from './search.ts'
import { SavedResults } from './saved.ts'

/** 찾기 스레드의 코드. scripts/build.ts가 넣는다 */
declare const FINDER_SOURCE: string
import { Store } from './store.ts'
import { downloadJob, localName, relayJob, uploadJob } from './transfer.ts'
import { GITHUB, target, Updater } from './update.ts'
import { serveFile } from './viewer.ts'
import { getLang, pickLang, setLang, t, tr } from '../shared/i18n.ts'
import { FFMPEG } from '../shared/ffmpeg.ts'

const isMac = process.platform === 'darwin'
const root = join(import.meta.dirname, '..')
const page = join(root, 'renderer', 'index.html')
const BAR = 42

// 보기 화면이 NAS의 파일을 읽는 주소. 준비되기 전에 한 번만 등록할 수 있다
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }])

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

let win: BrowserWindow | undefined
let tray: Tray | undefined
let quitting = false
const openFolder = join(app.getPath('temp'), 'nas-drive-open')
/** 기본 앱으로 열려고 받은 사본. 쓰는 중이라 못 지우면 다음에 지운다 */
const cleanOpened = () => rm(openFolder, { recursive: true, force: true }).catch(() => {})
let store: Store
let connections: Connections
let jobs: Jobs
let updater: Updater
let media: Media
let ffmpeg: string
let search: Search
let savedDups: SavedResults
const staged = new Map<string, { kind: 'upload'; paths: string[] } | { kind: 'download'; id: string; items: FileItem[]; folder: string } | { kind: 'import'; file: ReturnType<typeof read> }>()

// ---- 화면에 상태 보내기 ----

const said = <T extends { error?: string }>(x: T): T => (x.error ? { ...x, error: tr(x.error) } : x)
const state = (): State => ({ lang: getLang(), settings: store.data.settings, connections: connections.views().map((c) => said({ ...c, index: said(search.view(c.id)) })), jobs: jobs.views().map(said), update: said(updater.view), autoStart: autoStart(), downloads: downloads() })
/** OS가 정한 다운로드 폴더. 사용자가 다른 곳으로 옮겨 놓았으면 그곳이다 */
const downloads = (): string => { try { return app.getPath('downloads') } catch { return '' } }
const readLang = () => setLang(pickLang(store.data.settings.language, app.getPreferredSystemLanguages()[0] ?? app.getLocale()))
let local: LocalProvider
let timer: NodeJS.Timeout | undefined
/** 전송 중에는 변경이 잦아 0.1초에 한 번만 보낸다 */
function changed(): void {
  timer ??= setTimeout(() => {
    timer = undefined
    if (win && !win.isDestroyed()) win.webContents.send('state', state())
  }, 100)
}

async function start(): Promise<void> {
  store = new Store(join(app.getPath('userData'), 'config.json'))
  await store.load()
  readLang()
  const crypto = {
    encrypt: async (s: string) => {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('보안 저장소를 쓸 수 없습니다')
      return (await safeStorage.encryptStringAsync(s)).toString('base64')
    },
    decrypt: async (s: string) => (await safeStorage.decryptStringAsync(Buffer.from(s, 'base64'))).result,
  }
  connections = new Connections(store, crypto, `NAS Drive (${hostname()})`, changed, (id) => { if (store.data.settings.autoIndex) void search.auto(id).catch(() => {}) })
  // 개발 중에만 시험용 폴더를 쓴다
  const places = !app.isPackaged && process.env.NAS_DRIVE_TEST_FOLDER ? [process.env.NAS_DRIVE_TEST_FOLDER] : (['home', 'desktop', 'documents', 'downloads'] as const).flatMap((n) => { try { return [app.getPath(n)] } catch { return [] } })
  if (!app.isPackaged && process.env.NAS_DRIVE_TEST_CLOUD) connections.cloudTest = process.env.NAS_DRIVE_TEST_CLOUD
  local = connections.local = new LocalProvider(() => systemRoots(places, process.platform, userInfo().username), (path) => shell.trashItem(path))
  // 켜자마자 여러 NAS의 색인을 한꺼번에 만들면 화면의 목록이 늦어진다
  search = new Search(join(app.getPath('userData'), 'index'), (id) => connections.provider(id), changed, app.isPackaged ? 60_000 : 0, () => new Worker(FINDER_SOURCE, { eval: true }))
  savedDups = new SavedResults(join(app.getPath('userData'), 'duplicates'))
  ffmpeg = app.isPackaged ? join(process.resourcesPath, 'ffmpeg') : join(root, '..', 'vendor', 'ffmpeg', `${process.platform}-${process.arch}`)
  media = new Media(join(ffmpeg, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'), (id, run) => connections.use(id, run))
  jobs = new Jobs(changed)
  // 개발 중에만 시험용 주소로 바꿀 수 있다. 설치본은 항상 GitHub를 본다
  const test = app.isPackaged ? undefined : process.env.NAS_DRIVE_TEST_UPDATE
  updater = new Updater({
    current: app.getVersion(), platform: process.platform, arch: process.arch, folder: join(app.getPath('userData'), 'update'),
    source: test ? { latest: `${test}/latest`, downloads: `${test}/`, page: test } : GITHUB,
    fetch: (url, init) => net.fetch(url, init),
    target: test ? app.getPath('exe') : app.isPackaged ? target(process.platform, app.getPath('exe')) : undefined,
    changed: () => {
      changed()
      trayMenu()
    },
  })

  protocol.handle(SCHEME, async (r) => {
    const u = new URL(r.url)
    if (u.searchParams.has('still')) return (await localThumb(u)) ?? media.still(r)
    return u.searchParams.has('play') ? media.stream(r) : serveFile(r, (id, run) => connections.use(id, run))
  })
  void cleanOpened()
  session.defaultSession.setPermissionRequestHandler((_w, p, done) => done(p === 'fullscreen'))
  session.defaultSession.setPermissionCheckHandler(() => false)
  nativeTheme.themeSource = store.data.settings.mode
  nativeTheme.on('updated', paintWindow)
  setMenu()
  setTray()
  ipcMain.handle('api', call)
  // 자동 시작이면 트레이에서 기다린다
  // 창을 먼저 띄우고, 화면을 다 그린 뒤에 드라이브에 연결한다. 연결과 색인 열기가 창을 그리는 일과 겹치면 창이 늦게 뜬다
  if (!process.argv.includes('--hidden') || !tray) {
    openWindow()
    setTimeout(startDrives, 5000) // 화면이 알려 주지 못해도 연결은 한다
  } else startDrives()
  setInterval(() => {
    if (store.data.settings.autoIndex) for (const c of connections.views()) if (c.status === 'connected') void search.auto(c.id).catch(() => {})
  }, 3600_000)

  void updater.clean().then(() => {
    if (!app.isPackaged && !test) return
    const check = () => void (store.data.settings.autoUpdate && updater.check(true))
    check()
    setInterval(check, 6 * 3600_000)
  })

  app.on('second-instance', openWindow)
  app.on('activate', openWindow)
  // 잠에서 깨거나 네트워크가 돌아오면 끊긴 것을 바로 다시 연결한다
  powerMonitor.on('resume', () => connections.retryNow())
  powerMonitor.on('unlock-screen', () => connections.retryNow())
  let online = net.isOnline()
  setInterval(() => {
    const now = net.isOnline()
    if (now && !online) connections.retryNow()
    online = now
  }, 3000).unref()
}

let drivesStarted = false
/** 저장된 드라이브에 연결하고 색인을 연다. 한 번만 한다 */
function startDrives(): void {
  if (drivesStarted) return
  drivesStarted = true
  void connections.startAll()
  void search.tidy(store.data.connections.map((c) => c.id)).catch(() => {}).then(() => { for (const c of store.data.connections) void search.open(c.id).catch(() => {}) })
}

/** 내 컴퓨터의 이미지와 영상은 Windows와 Mac이 만드는 미리보기를 쓴다. HEIC도 된다 */
async function localThumb(u: URL): Promise<Response | undefined> {
  if (u.hostname !== LOCAL || process.platform === 'linux' || openKind(u.pathname) === 'audio') return
  try {
    const i = await nativeImage.createThumbnailFromPath(await local.real(decodeURIComponent(u.pathname)), { width: 640, height: 640 })
    return i.isEmpty() ? undefined : new Response(new Uint8Array(i.toPNG()), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } })
  } catch {}
}

// ---- 자동 시작 (Windows) ----

const LOGIN = { name: 'NAS Drive', args: ['--hidden'] }
/** 작업 관리자에서 끌 수도 있으므로 저장하지 않고 Windows에 물어본다 */
function autoStart(): boolean | undefined {
  if (process.platform !== 'win32' || !app.isPackaged) return
  const s = app.getLoginItemSettings({ args: LOGIN.args })
  // openAtLogin은 우리가 정한 등록 이름을 보지 않아 늘 false다
  return s.launchItems.some((i) => i.name === LOGIN.name && i.enabled)
}

// ---- 창 ----

function theme() {
  return THEMES[themeKey(store.data.settings.skin, nativeTheme.shouldUseDarkColors, process.platform)]
}
function paintWindow(): void {
  if (!win || win.isDestroyed()) return
  const t = theme()
  win.setBackgroundColor(t.surface)
  if (!isMac) win.setTitleBarOverlay({ color: t.bar, symbolColor: t.text, height: BAR })
}
/** 메뉴 막대와 트레이에서 설정이나 도움말을 연다 */
function openPage(name: Command): void {
  openWindow()
  const w = win!.webContents
  if (w.isLoading()) w.once('did-finish-load', () => setTimeout(() => w.send('command', name), 500))
  else w.send('command', name)
}
function openWindow(): void {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    return
  }
  const t = theme()
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 860, minHeight: 520, title: 'NAS Drive', backgroundColor: t.surface, show: false,
    icon: isMac ? undefined : join(root, 'icons', 'icon.png'),
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 14 } } : { titleBarOverlay: { color: t.bar, symbolColor: t.text, height: BAR } }),
    webPreferences: { preload: join(root, 'preload', 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false /* 켜면 사전을 Google에서 내려받는다 */, plugins: true /* PDF 보기 */, devTools: !app.isPackaged },
  })
  win.once('ready-to-show', () => win?.show())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.on('close', (e) => {
    if (quitting) return
    if (isMac || store.data.settings.closeToTray) {
      e.preventDefault()
      win?.hide()
    } else {
      e.preventDefault()
      app.quit()
    }
  })
  void win.loadFile(page)
}

app.on('window-all-closed', () => {})
let closed = false
app.on('before-quit', (e) => {
  if (closed) return
  e.preventDefault()
  if (quitting) return
  if (jobs?.active) {
    const stay = dialog.showMessageBoxSync({ type: 'question', message: t('전송 {0}개가 진행 중입니다', jobs.active), detail: t('지금 종료하면 중단됩니다.'), buttons: [t('종료'), t('계속 전송')], defaultId: 1, cancelId: 1 })
    if (stay === 1) return
  }
  quitting = true
  jobs?.cancelAll()
  media?.close()
  void Promise.all([search?.close().catch(() => {}), logout(), cleanOpened()]).then(() => {
    closed = true
    app.quit()
  })
})

/** 로그아웃이 늦어도 종료는 막지 않는다 */
const logout = () => Promise.race([connections?.closeAll(true).catch(() => {}), new Promise((ok) => setTimeout(ok, 2000))])

// ---- 업데이트 ----

/** 받기부터 다시 시작까지. 받는 동안 전송이 시작됐으면 멈추고 한 번 더 묻는다 */
async function runUpdate(): Promise<void> {
  const { phase, manual } = updater.view
  if (manual) return phase === 'available' ? shell.openExternal(GITHUB.page) : undefined
  if (phase === 'available') {
    await updater.download()
    if (updater.view.phase === 'ready' && !jobs.active) await installUpdate()
  } else if (phase === 'ready') {
    if (jobs.active) {
      const r = await dialog.showMessageBox({ type: 'question', message: t('전송 {0}개가 진행 중입니다', jobs.active), detail: t('지금 업데이트하면 중단됩니다.'), buttons: [t('업데이트'), t('계속 전송')], defaultId: 1, cancelId: 1 })
      if (r.response === 1) return
    }
    await installUpdate()
  }
}
async function installUpdate(): Promise<void> {
  if (quitting || updater.view.phase !== 'ready') return
  quitting = true
  updater.installing()
  jobs.cancelAll()
  media.close()
  await search.close().catch(() => {})
  await logout()
  try {
    const [file, args] = await updater.command(process.pid)
    const child = spawn(file, args, { detached: true, stdio: 'ignore' })
    await once(child, 'spawn') // 실행하지 못하면 여기서 오류가 난다
    child.unref()
    closed = true
    app.quit()
  } catch {
    quitting = false
    updater.failed()
    void connections.startAll()
  }
}

function setTray(): void {
  const image = nativeImage.createFromPath(join(root, 'icons', isMac ? 'trayTemplate.png' : 'tray.png'))
  tray = new Tray(image)
  tray.setToolTip('NAS Drive')
  trayMenu()
  if (!isMac) tray.on('click', openWindow)
}

let trayShown: string | undefined
function trayMenu(): void {
  const { phase, next } = updater.view
  const key = phase === 'available' || phase === 'ready' ? `${phase}${next}` : ''
  if (!tray || trayShown === getLang() + key) return
  trayShown = getLang() + key
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('NAS Drive 열기'), click: openWindow },
    ...(key ? [{ label: t('{0} 버전으로 업데이트', next), click: () => { openWindow(); void runUpdate() } }] : []),
    { label: t('설정…'), click: () => openPage('settings') }, { label: t('도움말'), click: () => openPage('help') }, { type: 'separator' }, { label: t('종료'), click: () => app.quit() },
  ]))
}

function setMenu(): void {
  if (!isMac) return Menu.setApplicationMenu(null)
  // 맥은 메뉴가 있어야 입력칸에서 ⌘C, ⌘V가 된다
  const template: MenuItemConstructorOptions[] = [
    { label: 'NAS Drive', submenu: [{ role: 'about', label: t('NAS Drive에 관하여') }, { type: 'separator' }, { id: 'settings', label: t('설정…'), accelerator: 'Cmd+,', click: () => openPage('settings') }, { type: 'separator' }, { role: 'hide', label: t('가리기') }, { role: 'quit', label: t('종료') }] },
    { label: t('편집'), submenu: [{ role: 'undo', label: t('실행 취소') }, { role: 'redo', label: t('다시 실행') }, { type: 'separator' }, { role: 'cut', label: t('잘라내기') }, { role: 'copy', label: t('복사') }, { role: 'paste', label: t('붙여넣기') }, { role: 'selectAll', label: t('모두 선택') }] },
    { label: t('윈도우'), submenu: [{ role: 'minimize', label: t('최소화') }, { role: 'zoom', label: t('확대/축소') }, { role: 'close', label: t('닫기') }] },
    { role: 'help', label: t('도움말'), submenu: [{ label: t('NAS Drive 도움말'), accelerator: 'F1', click: () => openPage('help') }] },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// ---- 화면의 요청 ----

const text = (x: unknown): string => {
  if (typeof x !== 'string' || x.length > 8192) throw new Error('잘못된 요청입니다')
  return x
}
const texts = (x: unknown): string[] => {
  if (!Array.isArray(x)) throw new Error('잘못된 요청입니다')
  return x.map(text)
}
const oneOf = <T extends string>(x: unknown, ...all: T[]): T => {
  if (!all.includes(x as T)) throw new Error('잘못된 요청입니다')
  return x as T
}
const bool = (x: unknown): boolean => x === true
const spots = (x: unknown, max: number) => {
  if (!Array.isArray(x)) throw new Error('잘못된 요청입니다')
  return x.slice(0, max).map((t: { conn: unknown; path: unknown }) => ({ conn: text(t.conn), path: text(t.path) }))
}
const SETTING: { [K in keyof Settings]: (x: unknown) => Settings[K] } = {
  language: (x) => oneOf(x, 'auto', 'ko', 'en'), infoWidth: (x) => Math.round(Math.max(180, Math.min(900, Number(x) || 232))),
  skin: (x) => oneOf(x, 'auto', 'win', 'mac'), mode: (x) => oneOf(x, 'system', 'light', 'dark'), view: (x) => oneOf(x, 'list', 'tile'), closeToTray: bool,
  startTabs: (x) => oneOf(x, 'local', 'nas', 'last'), openWith: (x) => oneOf(x, 'double', 'single'), treeFollow: bool, showExt: bool, showHidden: bool, foldersFirst: bool, checkboxes: bool, compact: bool,
  relativeDate: bool, infoPane: bool, openIn: (x) => oneOf(x, 'app', 'outside'), confirmDelete: bool, warnExt: bool, autoUpdate: bool, sortKey: (x) => oneOf(x, 'name', 'mtime', 'kind', 'size'), sortDesc: bool, searchIn: (x) => oneOf(x, 'folder', 'nas', 'all'), autoIndex: bool,
  // 폴더는 고르는 창으로만 정한다. 화면에서는 기본 폴더나 매번 묻기로만 바꿀 수 있다
  downloadFolder: (x) => oneOf(x, '', 'ask'),
  lastTabs: (x) => spots(x, 50), favorites: (x) => spots(x, 200),
  split: bool, leftPane: bool, splitAt: (x) => spots(x, 1), splitRatio: (x) => Math.round(Math.max(20, Math.min(80, Number(x) || 50))),
}
let peek: AbortController | undefined
let signing: AbortController | undefined
/** 지울 수 있고 옮길 수 있는 경로. NAS는 공유 폴더 자체를, 내 컴퓨터는 드라이브 자체를 건드리지 않는다 */
const movable = (id: string, path: string) => (connections.views().find((c) => c.id === id)?.cloud ? /^\/[^/]+/ : /^\/[^/]+\/./).test(path)
/** 파일을 넣을 수 있는 폴더 */
const into = (id: string, path: string) => path.startsWith('/') && (path === '/' ? !!connections.views().find((c) => c.id === id)?.cloud : movable(id, `${path}/x`))
const policyOf = (x: unknown): Policy => oneOf(x, 'error', 'overwrite', 'skip', 'keep')
const title = (names: string[]): string => names.length > 1 ? t('{0} 외 {1}개', names[0], names.length - 1) : (names[0] ?? '')
const last = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
function stage(paths: string[]) {
  if (!paths.length) throw new Error('올릴 파일이 없습니다')
  const token = randomUUID()
  staged.set(token, { kind: 'upload', paths })
  return { token, names: paths.map((p) => basename(p).normalize('NFC')) }
}

/** 받을 폴더. 매번 묻기로 했으면 빈 글자 */
const chosenFolder = () => { const f = store.data.settings.downloadFolder; return f === 'ask' ? '' : f || downloads() }
async function pickFolder(title: string, buttonLabel: string): Promise<string | undefined> {
  const r = await dialog.showOpenDialog(win!, { title, buttonLabel, defaultPath: chosenFolder() || downloads(), properties: ['openDirectory', 'createDirectory'] })
  return r.canceled ? undefined : r.filePaths[0]
}

const api: Api & { stagePaths(paths: string[]): Promise<{ token: string; names: string[] }> } = {
  state: async () => state(),
  // 그린 화면이 보일 틈을 조금 준다
  shown: async () => void setTimeout(startDrives, 100),
  async setSettings(p) {
    const s: Settings = store.data.settings
    for (const k of Object.keys(p)) {
      if (!Object.hasOwn(SETTING, k)) throw new Error('잘못된 요청입니다')
      const key = k as keyof typeof SETTING
      Object.assign(s, { [key]: SETTING[key](p[key]) })
    }
    nativeTheme.themeSource = s.mode
    if ('language' in p) {
      readLang()
      setMenu()
      trayMenu()
    }
    paintWindow()
    changed()
    await store.save()
  },
  async connect(i) {
    const protocol = oneOf(i.protocol, 'http', 'https', 'quickconnect')
    const { host, port } = parseAddress(protocol, text(i.host), i.port)
    if (!text(i.account).trim()) throw new Error('계정을 입력하세요')
    const old = connections.views().find((c) => c.id === i.id)
    const r = await connections.connect({
      ...(i.id ? { id: text(i.id) } : {}), name: text(i.name), protocol, host, port, ...(protocol === 'https' && portIn(i.host) === undefined ? { ports: [443, 5001] } : {}), account: i.account.trim(), password: i.password ? text(i.password) : undefined,
      otp: i.otp ? text(i.otp).replace(/\s/g, '') : undefined, save: i.save === true, useOtp: i.useOtp === true, color: NAS_COLORS[Number(i.color)] ? Number(i.color) : undefined, remember: i.remember === true, approve: i.approve ? text(i.approve) : undefined,
    })
    if (!r.ok) return { ...r, message: tr(r.message) }
    // 다른 NAS나 계정으로 바꿨으면 전에 모은 파일 이름을 보여 주지 않는다
    const now = connections.views().find((c) => c.id === r.id)
    if (old && now && (old.host !== now.host || old.port !== now.port || old.account !== now.account)) {
      await search.forget(r.id)
      if (store.data.settings.autoIndex) void search.auto(r.id).catch(() => {})
    }
    return r
  },
  async cloudLogin(i) {
    if (!isCloud(i.kind)) throw new Error('잘못된 요청입니다')
    const clientId = text(i.clientId).trim()
    if (!/^[\w.-]{8,200}$/.test(clientId)) throw new Error('클라이언트 ID를 확인하세요')
    const id = i.id ? text(i.id) : undefined
    const old = connections.views().find((c) => c.id === id)
    signing?.abort()
    const ctl = (signing = new AbortController())
    try {
      const r = await connections.cloud({
        ...(id ? { id } : {}), kind: i.kind, name: text(i.name), clientId, ...(i.clientSecret ? { clientSecret: text(i.clientSecret).trim() } : {}),
        color: NAS_COLORS[Number(i.color)] ? Number(i.color) : undefined, login: i.login === true,
      }, async (url) => { if (url.startsWith('https://') || connections.cloudTest) await shell.openExternal(url) }, { title: 'NAS Drive', ok: t('로그인했습니다. 이 창을 닫고 NAS Drive로 돌아가세요.'), fail: t('로그인하지 못했습니다. NAS Drive에서 다시 시도하세요.') }, ctl.signal)
      if (i.login === true) { win?.show(); win?.focus() }
      if (!r.ok) return { ...r, message: tr(r.message) }
      // 다른 계정으로 다시 로그인했으면 전에 모은 파일 이름을 보여 주지 않는다
      const now = connections.views().find((c) => c.id === r.id)
      if (old && now && old.account !== now.account) {
        await search.forget(r.id)
        if (store.data.settings.autoIndex) void search.auto(r.id).catch(() => {})
      }
      return r
    } finally {
      if (signing === ctl) signing = undefined
    }
  },
  cancelLogin: async () => signing?.abort(),
  reconnect: (id) => connections.reconnect(text(id)),
  async removeConnection(id) {
    jobs.cancelAll(text(id))
    await connections.remove(id)
    const s = store.data.settings
    s.favorites = s.favorites.filter((f) => f.conn !== id)
    s.lastTabs = s.lastTabs.filter((f) => f.conn !== id)
    s.splitAt = s.splitAt.filter((f) => f.conn !== id)
    changed()
    await store.save()
    await search.forget(id)
  },
  async cached(id, path) {
    if (text(id) === LOCAL) return null
    return (await search.cached(text(id), text(path)).catch(() => undefined)) ?? null
  },
  async list(id, path) {
    const items = await connections.listAll(text(id), text(path))
    if (id !== LOCAL) void search.seen(id, path, items).catch(() => {})
    return items
  },
  mkdir: (id, parent, name) => connections.use(text(id), (n) => n.mkdir(text(parent), text(name))),
  async rename(id, path, name) {
    await connections.use(text(id), (n) => n.rename(text(path), text(name)))
    // 이름을 바꾼 폴더와 그 안의 즐겨찾기가 따라가게 한다
    const s = store.data.settings
    const to = path.slice(0, path.lastIndexOf('/') + 1) + name
    const inside = (p: string) => p === path || p.startsWith(`${path}/`)
    if (!s.favorites.some((f) => f.conn === id && inside(f.path))) return
    s.favorites = s.favorites.map((f) => (f.conn === id && inside(f.path) ? { conn: id, path: to + f.path.slice(path.length) } : f))
    changed()
    await store.save()
  },
  async existing(id, dest, names) {
    const there = new Set((await connections.listAll(text(id), text(dest))).map((i) => i.name.toLowerCase()))
    return texts(names).filter((n) => there.has((id === LOCAL ? localName(n) : n).normalize('NFC').toLowerCase()))
  },
  async pickUpload(folder) {
    const r = await dialog.showOpenDialog(win!, { title: t('업로드할 항목'), buttonLabel: t('업로드'), properties: [folder ? 'openDirectory' : 'openFile', 'multiSelections'] })
    return r.canceled || !r.filePaths.length ? null : stage(r.filePaths)
  },
  async pickDownload(id, items) {
    const list = items.map((i): FileItem => ({ path: text(i.path), name: text(i.name), isDir: i.isDir === true, size: Number(i.size) || 0, mtime: Number(i.mtime) || 0 }))
    const set = chosenFolder()
    // 그 폴더가 없으면(빼 놓은 디스크 등) 다시 묻는다
    const folder = set && (await stat(set).catch(() => undefined))?.isDirectory() ? set : await pickFolder(t('저장할 폴더'), t('여기에 저장'))
    if (!folder || !list.length) return null
    const token = randomUUID()
    staged.set(token, { kind: 'download', id: text(id), items: list, folder })
    const there = new Set((await readdir(folder)).map((n) => n.normalize('NFC').toLowerCase()))
    return { token, conflicts: list.map((i) => localName(i.name)).filter((n) => there.has(n.toLowerCase())) }
  },
  async upload(token, id, dest, policy) {
    const s = staged.get(text(token))
    staged.delete(token)
    if (s?.kind !== 'upload') throw new Error('파일을 다시 선택하세요')
    for (const p of s.paths) await stat(p)
    connections.provider(text(id))
    jobs.add('upload', id, title(s.paths.map((p) => basename(p).normalize('NFC'))), uploadJob(() => connections.provider(id), text(dest), s.paths, policyOf(policy)))
  },
  async download(token, policy) {
    const s = staged.get(text(token))
    staged.delete(token)
    if (s?.kind !== 'download') throw new Error('저장할 폴더를 다시 선택하세요')
    let saved: string | undefined
    const make = (p: Policy) => downloadJob(() => connections.provider(s.id), s.items, s.folder, p, (path) => { saved = path })
    // 다시 받을 때는 전에 받은 파일을 고쳤을 수 있으므로 덮어쓰지 않는다
    jobs.add('download', s.id, title(s.items.map((i) => i.name)), make(policyOf(policy)), { again: () => make('keep'), saved: () => saved })
  },
  async transfer(id, paths, other, dest, move, policy) {
    const list = texts(paths)
    const to = text(dest)
    const p = policyOf(policy)
    // 공유 폴더나 드라이브 자체는 옮기지 않는다
    if (!list.length || list.some((x) => !movable(id, x)) || !into(other, to)) throw new Error('잘못된 요청입니다')
    const name = title(list.map(last))
    if (text(id) !== text(other)) {
      connections.provider(id)
      connections.provider(other)
      if (id === LOCAL) {
        const files = await Promise.all(list.map((x) => local.real(x)))
        for (const f of files) await stat(f)
        jobs.add(move === true ? 'move' : 'upload', other, name, uploadJob(() => connections.provider(other), to, files, p, move === true))
      } else if (other === LOCAL) {
        const items = await connections.use(id, (n) => Promise.all(list.map((x) => n.stat(x))))
        const folder = await local.real(to)
        let saved: string | undefined
        const make = (x: Policy) => downloadJob(() => connections.provider(id), items, folder, x, (path) => { saved = path }, move === true)
        jobs.add(move === true ? 'move' : 'download', id, name, make(p), { saved: () => saved, ...(move === true ? {} : { again: () => make('keep') }) })
      } else {
        // NAS에서 NAS로: 이 컴퓨터를 거쳐 받는 대로 올린다
        const items = await connections.use(id, (n) => Promise.all(list.map((x) => n.stat(x))))
        jobs.add(move === true ? 'move' : 'copy', other, name, relayJob(() => connections.provider(id), items, () => connections.provider(other), to, p, move === true))
      }
      return
    }
    if (p === 'keep') throw new Error('잘못된 요청입니다')
    for (const x of list) {
      if (to === x || to.startsWith(`${x}/`)) throw new Error('폴더를 자기 안으로 옮기거나 복사할 수 없습니다')
      if (x.slice(0, x.lastIndexOf('/')) === to) throw new Error('같은 폴더에는 붙여넣을 수 없습니다')
    }
    connections.provider(text(id))
    jobs.add(move ? 'move' : 'copy', id, name, ({ signal, progress }) => connections.provider(id).copyMove(list, to, move === true, p, { signal, onProgress: progress }))
  },
  async remove(id, paths) {
    const list = texts(paths)
    // 공유 폴더 자체는 지우지 않는다
    if (!list.length || list.some((p) => !movable(id, p))) throw new Error('공유 폴더는 삭제할 수 없습니다')
    connections.provider(text(id))
    jobs.add('delete', id, title(list.map(last)), async ({ signal, progress }) => {
      await connections.provider(id).remove(list, { signal, onProgress: progress })
      void search.gone(id, list).catch(() => {})
    })
  },
  async openOutside(id, i) {
    const item: FileItem = { path: text(i.path), name: text(i.name), isDir: false, size: Number(i.size) || 0, mtime: Number(i.mtime) || 0 }
    if (!canOpenOutside(item.name) || !canOpenOutside(item.path)) throw new Error('이 파일은 내려받아서 여세요')
    connections.provider(text(id))
    if (id === LOCAL) {
      if (await shell.openPath(await local.real(item.path))) throw new Error('이 파일을 열 수 있는 앱이 없습니다')
      return
    }
    const folder = join(openFolder, randomUUID())
    jobs.add('download', id, item.name, async (c) => {
      await mkdir(folder, { recursive: true, mode: 0o700 })
      await downloadJob(() => connections.provider(id), [item], folder, 'overwrite')(c)
      const file = join(folder, localName(item.name))
      // 인터넷에서 받은 파일로 표시한다. Office가 매크로를 막고 제한된 보기로 연다
      if (process.platform === 'win32') await writeFile(`${file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {})
      await chmod(file, 0o444) // 고쳐도 NAS에 저장되지 않으므로 읽기 전용으로 연다
      if (await shell.openPath(file)) throw new Error('이 파일을 열 수 있는 앱이 없습니다')
    })
  },
  reveal: async (path) => shell.showItemInFolder(await local.real(text(path))),
  realPath: (path) => local.real(text(path)),
  copyText: async (s) => clipboard.writeText(text(s)),
  cancelJob: async (id) => jobs.cancel(id),
  retryJob: async (id) => jobs.retry(id),
  removeJob: async (id) => jobs.remove(id),
  async revealJob(id) {
    const path = jobs.saved(id)
    if (!path || !existsSync(path)) throw new Error('받은 파일이 그 자리에 없습니다')
    shell.showItemInFolder(path)
  },
  clearJobs: async () => jobs.clear(),
  async search(q, id) {
    const ids = connections.views().map((c) => c.id).filter((x) => id === undefined || x === id)
    return search.find(text(q), ids, store.data.settings.showHidden)
  },
  async duplicates(q) {
    const by = q?.by === 'size' ? 'size' : 'name'
    const known = new Set(connections.views().map((c) => c.id))
    const ids = Array.isArray(q?.ids) ? texts(q.ids).filter((x) => known.has(x)) : []
    const min = Number.isFinite(q?.min) ? Number(q.min) : 1 << 20
    const found = await search.duplicates({ by, min, ids }, store.data.settings.showHidden)
    // 너무 많아 한 번에 정리하지 못할 수 있으니 늘 남겨 둔다
    const saved = await savedDups.save({ by, min, ids }, found).catch(() => undefined)
    return { ...found, saved }
  },
  savedDuplicates: () => savedDups.list(),
  openDuplicates: (id) => savedDups.open(text(id)),
  async pruneDuplicates(id, gone) {
    const list = Array.isArray(gone) ? gone.filter((g) => typeof g?.conn === 'string' && typeof g.path === 'string').map((g) => ({ conn: g.conn, path: g.path })) : []
    await savedDups.prune(text(id), list)
  },
  forgetDuplicates: (id) => savedDups.remove(text(id)),
  async buildIndex(id) {
    if (text(id) === LOCAL) throw new Error('잘못된 요청입니다')
    connections.provider(id)
    void search.build(id).catch(() => {})
  },
  stopIndex: (id) => search.stop(text(id)),
  async media(id, path, hevc) {
    if (!['video', 'audio'].includes(openKind(text(path)) ?? '')) throw new Error('잘못된 요청입니다')
    connections.provider(text(id))
    return media.probe(fileUrl(id, path, 0), hevc === true)
  },
  discoverNas: () => discover(),
  async space(id, path) {
    // 공간을 못 읽었다고 연결을 끊김으로 보지 않는다
    const nas = connections.provider(text(id))
    return (await nas.space?.(text(path)).catch(() => undefined)) ?? null
  },
  async mediaInfo(id, path) {
    if (!['video', 'audio'].includes(openKind(text(path)) ?? '')) throw new Error('잘못된 요청입니다')
    connections.provider(text(id))
    return (await media.info(fileUrl(id, path, 0))) ?? null
  },
  async docPreview(id, path, size) {
    if (openKind(text(path)) !== 'app') throw new Error('잘못된 요청입니다')
    peek?.abort()
    const { signal } = (peek = new AbortController())
    return docPreview(last(path), Math.max(0, Number(size) || 0), (start, length) => connections.use(text(id), async (n) => {
      const d = await n.download(path, { signal }, { start, end: start + length - 1 })
      const parts: Buffer[] = []
      let got = 0
      for await (const c of d.body) { // 일부만 달라는 요청을 무시하는 NAS도 필요한 만큼만 읽는다
        parts.push(c as Buffer)
        if ((got += (c as Buffer).length) >= length) break
      }
      return Buffer.concat(parts).subarray(0, length)
    })).then((r) => (r.note ? { ...r, note: tr(r.note) } : r))
  },
  async archive(id, path, size) {
    if (!archiveKind(text(path))) throw new Error('잘못된 요청입니다')
    peek?.abort()
    const { signal } = (peek = new AbortController())
    const p = text(path)
    const part = (start: number, length: number) => connections.use(text(id), async (n) => {
      const d = await n.download(p, { signal }, { start, end: start + length - 1 })
      const parts: Buffer[] = []
      let got = 0
      for await (const c of d.body) {
        parts.push(c as Buffer)
        if ((got += (c as Buffer).length) >= length) break
      }
      return Buffer.concat(parts).subarray(0, length)
    })
    const whole = (end: number) => connections.use(text(id), async (n) => (await n.download(p, { signal }, { start: 0, end })).body as AsyncIterable<Buffer>)
    const r = await listArchive(last(p), Math.max(0, Number(size) || 0), part, whole)
    return r.note ? { ...r, note: tr(r.note) } : r
  },
  async diagnose(id) {
    const c = connections.views().find((x) => x.id === text(id))
    const lines = await connections.use(id, (n) => n.diagnose())
    const { took, reused } = connections.timing(text(id))
    const timing = took === undefined ? [] : [t('연결에 걸린 시간: {0}초, {1}', (took / 1000).toFixed(2), reused ? t('지난 세션을 다시 씀') : t('새로 로그인함'))]
    return [t('NAS Drive {0}, {1}, {2} 연결', app.getVersion(), process.platform, c?.protocol), ...timing, ...lines.map(tr)].join('\n')
  },
  async about() {
    const licenses = JSON.parse(await readFile(join(root, 'licenses.json'), 'utf8')) as License[]
    const text = await readFile(join(ffmpeg, 'LICENSE.txt'), 'utf8').catch(() => '')
    const os = isMac ? `macOS ${process.getSystemVersion()}` : process.platform === 'win32' ? `Windows ${Number(release().split('.')[2]) >= 22000 ? 11 : 10} (${release()})` : `Linux ${release()}`
    return { os: `${os}, ${arch()}`, electron: process.versions.electron!, chromium: process.versions.chrome!, licenses: [...licenses, { name: 'FFmpeg', version: FFMPEG, license: 'GPL', text }] }
  },
  async openLink(to) {
    const site = 'https://github.com/zardkim/nas-drive'
    const links = { source: site, wiki: `${site}/wiki`, issues: `${site}/issues`, changes: `${site}/releases/tag/v${app.getVersion()}` }
    // 클라우드 앱을 등록하는 화면 (도움말)
    if (isSetupLink(to)) return shell.openExternal(SETUP_LINKS[to])
    const link = oneOf(to, 'source', 'wiki', 'issues', 'changes', 'chromium')
    if (link !== 'chromium') return shell.openExternal(links[link])
    // Windows는 실행 파일 옆에, Mac은 앱 안의 Resources에 있다
    const file = [process.resourcesPath, dirname(app.getPath('exe'))].map((d) => join(d, 'LICENSES.chromium.html')).find(existsSync)
    if (!file || (await shell.openPath(file))) throw new Error('라이선스 파일을 열지 못했습니다')
  },
  checkUpdate: () => updater.check(false),
  async setAutoStart(on) {
    if (autoStart() === undefined) throw new Error('이 컴퓨터에서는 쓸 수 없습니다')
    app.setLoginItemSettings({ openAtLogin: on === true, enabled: on === true, ...LOGIN })
    changed()
    if (autoStart() !== (on === true)) throw new Error('자동 시작을 바꾸지 못했습니다. Windows 설정의 시작 앱에서 확인하세요')
  },
  async pickDownloadFolder() {
    const folder = await pickFolder(t('다운로드 폴더'), t('선택'))
    if (!folder) return
    store.data.settings.downloadFolder = folder
    changed()
    await store.save()
  },
  async exportNas(passphrase) {
    if (passphrase !== undefined && text(passphrase).length < 8) throw new Error('파일 암호는 8자 이상으로 정하세요')
    const day = new Intl.DateTimeFormat('sv-SE').format(Date.now())
    const r = await dialog.showSaveDialog(win!, { title: t('NAS 설정 내보내기'), defaultPath: join(app.getPath('documents'), `nas-drive-${day}.json`), filters: [{ name: t('NAS Drive 설정'), extensions: ['json'] }] })
    if (r.canceled || !r.filePath) return false
    await writeFile(r.filePath, await pack(await connections.exportList(passphrase !== undefined), passphrase), { mode: 0o600 })
    return true
  },
  async pickImport() {
    const r = await dialog.showOpenDialog(win!, { title: t('NAS 설정 가져오기'), buttonLabel: t('가져오기'), properties: ['openFile'], filters: [{ name: t('NAS Drive 설정'), extensions: ['json'] }] })
    const path = r.filePaths[0]
    if (r.canceled || !path) return null
    if ((await stat(path)).size > 1024 * 1024) throw new Error('NAS Drive에서 내보낸 파일이 아닙니다')
    const file = read(await readFile(path, 'utf8'))
    const token = randomUUID()
    staged.set(token, { kind: 'import', file })
    return { token, name: basename(path), locked: file.locked }
  },
  async importNas(token, passphrase) {
    const s = staged.get(text(token))
    if (s?.kind !== 'import') throw new Error('파일을 다시 선택하세요')
    const r = await connections.importList(await s.file.open(passphrase === undefined ? undefined : text(passphrase)))
    staged.delete(token) // 암호가 틀리면 다시 입력할 수 있게 남겨 둔다
    return r
  },
  runUpdate,
  stagePaths: async (paths) => stage(texts(paths).filter(Boolean)),
}

async function call(e: Electron.IpcMainInvokeEvent, name: string, ...args: unknown[]): Promise<unknown> {
  // 우리 화면에서 온 요청만 받는다
  if (e.senderFrame?.url.split('#')[0] !== pathToFileURL(page).href || !Object.hasOwn(api, name)) return { error: t('잘못된 요청입니다') }
  try {
    return { value: await (api[name as keyof typeof api] as (...a: unknown[]) => Promise<unknown>)(...args) }
  } catch (err) {
    return { error: tr(message(err)) }
  }
}
