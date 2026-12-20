import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { chmod, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { hostname } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, powerMonitor, protocol, safeStorage, session, shell, Tray, type MenuItemConstructorOptions } from 'electron'
import type { Api, FileItem, Policy, Settings, State } from '../shared/api.ts'
import { parseAddress } from '../shared/address.ts'
import { canOpenOutside, SCHEME } from '../shared/open.ts'
import { NAS_COLORS, THEMES, themeKey } from '../shared/themes.ts'
import { Connections } from './connections.ts'
import { message } from './errors.ts'
import { Jobs } from './jobs.ts'
import { Store } from './store.ts'
import { downloadJob, localName, uploadJob } from './transfer.ts'
import { GITHUB, target, Updater } from './update.ts'
import { serveFile } from './viewer.ts'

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
const staged = new Map<string, { kind: 'upload'; paths: string[] } | { kind: 'download'; id: string; items: FileItem[]; folder: string }>()

// ---- 화면에 상태 보내기 ----

const state = (): State => ({ settings: store.data.settings, connections: connections.views(), jobs: jobs.views(), update: updater.view })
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
  const crypto = {
    encrypt: async (s: string) => {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('보안 저장소를 쓸 수 없습니다')
      return (await safeStorage.encryptStringAsync(s)).toString('base64')
    },
    decrypt: async (s: string) => (await safeStorage.decryptStringAsync(Buffer.from(s, 'base64'))).result,
  }
  connections = new Connections(store, crypto, `NAS Drive (${hostname()})`, changed)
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

  protocol.handle(SCHEME, (r) => serveFile(r, (id, run) => connections.use(id, run)))
  void cleanOpened()
  session.defaultSession.setPermissionRequestHandler((_w, _p, done) => done(false))
  nativeTheme.themeSource = store.data.settings.mode
  nativeTheme.on('updated', paintWindow)
  setMenu()
  setTray()
  ipcMain.handle('api', call)
  openWindow()
  void connections.startAll()

  void updater.clean().then(() => {
    if (!app.isPackaged && !test) return
    void updater.check(true)
    setInterval(() => void updater.check(true), 6 * 3600_000)
  })

  app.on('second-instance', openWindow)
  app.on('activate', openWindow)
  powerMonitor.on('resume', () => {
    for (const c of connections.views()) if (c.status === 'offline') void connections.reconnect(c.id)
  })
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
    webPreferences: { preload: join(root, 'preload', 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true /* PDF 보기 */, devTools: !app.isPackaged },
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
    const stay = dialog.showMessageBoxSync({ type: 'question', message: `전송 ${jobs.active}개가 진행 중입니다`, detail: '지금 종료하면 중단됩니다.', buttons: ['종료', '계속 전송'], defaultId: 1, cancelId: 1 })
    if (stay === 1) return
  }
  quitting = true
  jobs?.cancelAll()
  void Promise.all([logout(), cleanOpened()]).then(() => {
    closed = true
    app.quit()
  })
})

/** 로그아웃이 늦어도 종료는 막지 않는다 */
const logout = () => Promise.race([connections?.closeAll().catch(() => {}), new Promise((ok) => setTimeout(ok, 2000))])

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
      const r = await dialog.showMessageBox({ type: 'question', message: `전송 ${jobs.active}개가 진행 중입니다`, detail: '지금 업데이트하면 중단됩니다.', buttons: ['업데이트', '계속 전송'], defaultId: 1, cancelId: 1 })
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
  if (!tray || trayShown === key) return
  trayShown = key
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'NAS Drive 열기', click: openWindow },
    ...(key ? [{ label: `${next} 버전으로 업데이트`, click: () => { openWindow(); void runUpdate() } }] : []),
    { type: 'separator' }, { label: '종료', click: () => app.quit() },
  ]))
}

function setMenu(): void {
  if (!isMac) return Menu.setApplicationMenu(null)
  // 맥은 메뉴가 있어야 입력칸에서 ⌘C, ⌘V가 된다
  const template: MenuItemConstructorOptions[] = [
    { label: 'NAS Drive', submenu: [{ role: 'about', label: 'NAS Drive에 관하여' }, { type: 'separator' }, { role: 'hide', label: '가리기' }, { role: 'quit', label: '종료' }] },
    { label: '편집', submenu: [{ role: 'undo', label: '실행 취소' }, { role: 'redo', label: '다시 실행' }, { type: 'separator' }, { role: 'cut', label: '잘라내기' }, { role: 'copy', label: '복사' }, { role: 'paste', label: '붙여넣기' }, { role: 'selectAll', label: '모두 선택' }] },
    { label: '윈도우', submenu: [{ role: 'minimize', label: '최소화' }, { role: 'zoom', label: '확대/축소' }, { role: 'close', label: '닫기' }] },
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
const policyOf = (x: unknown): Policy => oneOf(x, 'error', 'overwrite', 'skip', 'keep')
const title = (names: string[]): string => names.length > 1 ? `${names[0]} 외 ${names.length - 1}개` : (names[0] ?? '')
const last = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
function stage(paths: string[]) {
  if (!paths.length) throw new Error('올릴 파일이 없습니다')
  const token = randomUUID()
  staged.set(token, { kind: 'upload', paths })
  return { token, names: paths.map((p) => basename(p).normalize('NFC')) }
}

const api: Api & { stagePaths(paths: string[]): Promise<{ token: string; names: string[] }> } = {
  state: async () => state(),
  async setSettings(p) {
    const s: Settings = store.data.settings
    if (p.skin !== undefined) s.skin = oneOf(p.skin, 'auto', 'win', 'mac')
    if (p.mode !== undefined) s.mode = oneOf(p.mode, 'system', 'light', 'dark')
    if (p.view !== undefined) s.view = oneOf(p.view, 'list', 'tile')
    if (p.closeToTray !== undefined) s.closeToTray = p.closeToTray === true
    nativeTheme.themeSource = s.mode
    paintWindow()
    changed()
    await store.save()
  },
  async connect(i) {
    const protocol = oneOf(i.protocol, 'http', 'https')
    const { host, port } = parseAddress(protocol, text(i.host), i.port)
    if (!text(i.account).trim()) throw new Error('계정을 입력하세요')
    return connections.connect({
      ...(i.id ? { id: text(i.id) } : {}), name: text(i.name), protocol, host, port, account: i.account.trim(), password: i.password ? text(i.password) : undefined,
      otp: i.otp ? text(i.otp).replace(/\s/g, '') : undefined, save: i.save === true, useOtp: i.useOtp === true, color: NAS_COLORS[Number(i.color)] ? Number(i.color) : undefined, remember: i.remember === true, approve: i.approve ? text(i.approve) : undefined,
    })
  },
  reconnect: (id) => connections.reconnect(text(id)),
  async removeConnection(id) {
    jobs.cancelAll(text(id))
    await connections.remove(id)
  },
  list: (id, path) => connections.listAll(text(id), text(path)),
  mkdir: (id, parent, name) => connections.use(text(id), (n) => n.mkdir(text(parent), text(name))),
  rename: (id, path, name) => connections.use(text(id), (n) => n.rename(text(path), text(name))),
  async existing(id, dest, names) {
    const there = new Set((await connections.listAll(text(id), text(dest))).map((i) => i.name.toLowerCase()))
    return texts(names).filter((n) => there.has(n.normalize('NFC').toLowerCase()))
  },
  async pickUpload(folder) {
    const r = await dialog.showOpenDialog(win!, { title: '업로드할 항목', buttonLabel: '업로드', properties: [folder ? 'openDirectory' : 'openFile', 'multiSelections'] })
    return r.canceled || !r.filePaths.length ? null : stage(r.filePaths)
  },
  async pickDownload(id, items) {
    const list = items.map((i): FileItem => ({ path: text(i.path), name: text(i.name), isDir: i.isDir === true, size: Number(i.size) || 0, mtime: Number(i.mtime) || 0 }))
    const r = await dialog.showOpenDialog(win!, { title: '저장할 폴더', buttonLabel: '여기에 저장', defaultPath: app.getPath('downloads'), properties: ['openDirectory', 'createDirectory'] })
    const folder = r.filePaths[0]
    if (r.canceled || !folder || !list.length) return null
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
    jobs.add('download', s.id, title(s.items.map((i) => i.name)), downloadJob(() => connections.provider(s.id), s.items, s.folder, policyOf(policy)))
  },
  async transfer(id, paths, dest, move, policy) {
    const list = texts(paths)
    const to = text(dest)
    const p = policyOf(policy)
    if (p === 'keep') throw new Error('잘못된 요청입니다')
    for (const x of list) {
      if (to === x || to.startsWith(`${x}/`)) throw new Error('폴더를 자기 안으로 옮기거나 복사할 수 없습니다')
      if (x.slice(0, x.lastIndexOf('/')) === to) throw new Error('같은 폴더에는 붙여넣을 수 없습니다')
    }
    connections.provider(text(id))
    jobs.add(move ? 'move' : 'copy', id, title(list.map(last)), ({ signal, progress }) => connections.provider(id).copyMove(list, to, move === true, p, { signal, onProgress: progress }))
  },
  async remove(id, paths) {
    const list = texts(paths)
    // 공유 폴더 자체는 지우지 않는다
    if (!list.length || list.some((p) => !/^\/[^/]+\/./.test(p))) throw new Error('공유 폴더는 삭제할 수 없습니다')
    connections.provider(text(id))
    jobs.add('delete', id, title(list.map(last)), ({ signal, progress }) => connections.provider(id).remove(list, { signal, onProgress: progress }))
  },
  async openOutside(id, i) {
    const item: FileItem = { path: text(i.path), name: text(i.name), isDir: false, size: Number(i.size) || 0, mtime: Number(i.mtime) || 0 }
    if (!canOpenOutside(item.name) || !canOpenOutside(item.path)) throw new Error('이 파일은 내려받아서 여세요')
    connections.provider(text(id))
    const folder = join(openFolder, randomUUID())
    jobs.add('download', id, item.name, async (c) => {
      await mkdir(folder, { recursive: true, mode: 0o700 })
      await downloadJob(() => connections.provider(id), [item], folder, 'overwrite')(c)
      const file = join(folder, localName(item.name))
      await chmod(file, 0o444) // 고쳐도 NAS에 저장되지 않으므로 읽기 전용으로 연다
      if (await shell.openPath(file)) throw new Error('이 파일을 열 수 있는 앱이 없습니다')
    })
  },
  cancelJob: async (id) => jobs.cancel(id),
  retryJob: async (id) => jobs.retry(id),
  clearJobs: async () => jobs.clear(),
  checkUpdate: () => updater.check(false),
  runUpdate,
  stagePaths: async (paths) => stage(texts(paths).filter(Boolean)),
}

async function call(e: Electron.IpcMainInvokeEvent, name: string, ...args: unknown[]): Promise<unknown> {
  // 우리 화면에서 온 요청만 받는다
  if (e.senderFrame?.url.split('#')[0] !== pathToFileURL(page).href || !Object.hasOwn(api, name)) return { error: '잘못된 요청입니다' }
  try {
    return { value: await (api[name as keyof typeof api] as (...a: unknown[]) => Promise<unknown>)(...args) }
  } catch (err) {
    return { error: message(err) }
  }
}
