import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { LOCAL } from '../shared/api.ts'
import type { ConnectionView, FileItem, Found, JobView, Place, Policy, Settings, Staged, State } from '../shared/api.ts'
import { archiveKind, canOpenOutside, fileUrl, openKind } from '../shared/open.ts'
import { THEMES, themeKey } from '../shared/themes.ts'
import { ConfirmDialog, ConflictDialog, ConnectDialog, NameDialog, UpdateButton } from './dialogs.tsx'
import { Files } from './Files.tsx'
import { date, isHidden, kind, nameOf, parentOf, size, sorted, type SortKey } from './format.ts'
import { FileIcon, Icon, Logo, type IconName } from './icons.tsx'
import { FileInfo } from './Preview.tsx'
import { HelpPage, type HelpPageName } from './Help.tsx'
import { Results } from './Results.tsx'
import { SettingsPage } from './Settings.tsx'
import { localView, placeAddress, PlaceIcon, Sidebar, STATUS, tabTint } from './Sidebar.tsx'
import { Tooltips } from './Tooltip.tsx'
import { KIND, percent, Transfers } from './Transfers.tsx'
import { ArchiveDialog } from './Archive.tsx'
import { ToolsPage, toolList, type Tool } from './Tools.tsx'
import { count, Empty, IconButton, Notice, PopupMenu, Segmented, useMedia, type DropProps, type MenuItem, type NoticeKind } from './ui.tsx'
import { Viewer, type Viewing } from './Viewer.tsx'
import { setLang, t } from '../shared/i18n.ts'

const nas = window.nas
const mac = nas.platform === 'darwin'
type Tab = { key: number; at: Place; back: Place[]; next: Place[] }
type Clip = { conn: string; paths: string[]; move: boolean }
/** 앱 안에서 끄는 항목의 표시. 다른 프로그램에서 끌어 온 파일과 구별한다 */
const DRAG = 'application/x-nas-drive'
let nextTab = 1
/** 0은 왼쪽(한 칸일 때는 그 칸), 1은 오른쪽 칸 */
type Side = 0 | 1
/** 오른쪽 칸의 키. 탭의 키는 1부터 쓴다 */
const RIGHT = 0
type Pane = ReturnType<typeof usePane>

/** 한 칸의 목록과 선택. 두 칸으로 보면 칸마다 따로 갖는다. on이 아니면 읽지 않는다 */
function usePane(at: Place, key: number, on: boolean, places: ConnectionView[], settings: Settings, version: number, notify: (kind: NoticeKind, text: string) => void) {
  const { conn, path } = at
  const connection = places.find((c) => c.id === conn)
  const isLocal = conn === LOCAL
  const online = connection?.status === 'connected'
  const hidden = useRef(settings.showHidden)
  hidden.current = settings.showHidden
  // 사람이 누른 새로 고침만 도는 그림과 알림으로 알려 준다. 금방 끝나도 알아볼 수 있게 잠깐은 돌린다
  const asked = useRef('')
  const [turning, setTurning] = useState<'' | 'busy' | 'done'>('')
  /** stale: 지난번에 읽어 둔 목록. NAS의 답이 오면 바꾼다 */
  const [loaded, setLoaded] = useState<{ at: string; items: FileItem[]; error?: string; stale?: boolean }>()
  const here = `${conn}:${path}`
  useEffect(() => {
    // 연결되기 전이나 NAS가 답하기 전에도 지난번 목록을 먼저 보여 준다
    if (!on) return
    let live = true
    const at = `${conn}:${path}`
    void nas.cached(conn, path).then((items) => {
      if (live && items) setLoaded((cur) => (cur?.at === at && !cur.stale ? cur : { at, items, stale: true }))
    }, () => {})
    return () => void (live = false)
  }, [conn, path, on])
  useEffect(() => {
    if (!online || !on) return
    let live = true
    let timer = 0
    const at = `${conn}:${path}`
    const mine = asked.current === at
    if (!mine) { asked.current = ''; setTurning('') }
    const start = performance.now()
    const end = (next: { at: string; items: FileItem[]; error?: string }) => {
      if (!live) return
      setLoaded(next)
      if (mine) timer = window.setTimeout(() => {
        asked.current = ''
        setTurning(next.error ? '' : 'done')
        if (next.error) notify('error', t('새로 고치지 못했습니다. {0}', next.error))
        else notify('success', t('새로 고쳤습니다. 항목 {0}개', count(next.items.filter((i) => hidden.current || !isHidden(i.name)).length)))
        timer = window.setTimeout(() => setTurning(''), 1500)
      }, Math.max(0, 600 - (performance.now() - start)))
    }
    nas.list(conn, path).then((items) => end({ at, items }), (e: Error) => end({ at, items: [], error: e.message }))
    return () => { live = false; clearTimeout(timer) }
  }, [conn, path, online, on, version])
  /** 검색 칸에 친 글자. 이 폴더에서 찾을 때는 바로 거른다 */
  const [filter, setFilter] = useState('')
  /** 색인에서 찾을 말. 엔터나 찾기 단추를 눌러야 정해진다. 칠 때마다 찾으면 큰 색인에서 느리다 */
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(new Set<string>())
  const [cursor, setCursor] = useState(-1)
  const anchor = useRef(0)
  const columns = useRef(1)
  const onColumns = useCallback((n: number) => void (columns.current = n), [])
  useEffect(() => {
    setFilter('')
    setQuery('')
    setSelected(new Set())
    setCursor(-1)
  }, [here, key])
  const fresh = loaded?.at === here && !loaded.stale && online
  // 연결하는 중이거나 읽는 중이면 지난번 목록을 보여 준다. 끊겼거나 로그인이 필요하면 보여 주지 않는다
  const stale = loaded?.at === here && !!loaded.stale && (online || connection?.status === 'connecting')
  const ready = fresh || stale
  // 내 컴퓨터는 색인을 만들지 않으므로 보고 있는 폴더에서만 찾는다
  const searchIn = isLocal && settings.searchIn === 'nas' ? 'folder' : settings.searchIn
  const searching = searchIn !== 'folder' && !!query.trim()
  const [foundCount, setFoundCount] = useState(0)
  const items = useMemo(() => {
    // 검색 결과를 보는 동안 뒤에 가려진 항목이 지워지거나 옮겨지지 않게 한다
    if (!ready || searching) return []
    const f = searchIn === 'folder' ? filter.trim().normalize('NFC').toLowerCase() : ''
    const shown = loaded!.items.filter((i) => (settings.showHidden || !isHidden(i.name)) && (!f || i.name.normalize('NFC').toLowerCase().includes(f)))
    return sorted(shown, settings.sortKey, settings.sortDesc, settings.foldersFirst)
  }, [ready, searching, searchIn, loaded, filter, settings.showHidden, settings.sortKey, settings.sortDesc, settings.foldersFirst])
  // '위치 열기'로 온 항목을 골라 둔다
  const want = useRef('')
  // 이미 그 폴더에 있으면 목록이 바뀌지 않으므로 따로 알린다
  const [wanted, setWanted] = useState(0)
  useEffect(() => {
    const at = want.current ? items.findIndex((i) => i.path === want.current) : -1
    if (at < 0) return
    want.current = ''
    anchor.current = at
    setSelected(new Set([items[at]!.path]))
    setCursor(at)
  }, [items, wanted])
  // 보이지 않는 항목을 지우거나 옮기지 않도록, 지금 보이는 것 중 선택된 것만 작업한다
  const picked = useMemo(() => items.filter((i) => selected.has(i.path)), [items, selected])
  return { conn, path, connection, isLocal, online, here, loaded, fresh, stale, ready, items, picked, selected, setSelected, cursor, setCursor, anchor, columns, onColumns, filter, setFilter, query, setQuery, searchIn, searching, foundCount, setFoundCount, want, setWanted, turning, setTurning, asked }
}

/** 그 칸의 항목을 고른다. Shift는 범위, Ctrl은 하나씩 더하고 뺀다 */
const pickIn = (q: Pane) => (index: number, { ctrl, shift }: { ctrl: boolean; shift: boolean }) => {
  const i = q.items[index]
  if (!i) return
  if (shift) {
    const [a, b] = [Math.min(q.anchor.current, index), Math.max(q.anchor.current, index)]
    q.setSelected(new Set(q.items.slice(a, b + 1).map((x) => x.path)))
  } else {
    q.anchor.current = index
    q.setSelected((s) => {
      if (!ctrl) return new Set([i.path])
      const n = new Set(s)
      if (!n.delete(i.path)) n.add(i.path)
      return n
    })
  }
  q.setCursor(index)
}

/** 저장소의 남은 공간. 전송이 끝날 때마다 다시 읽는다. NAS는 공유 폴더마다 볼륨이 다를 수 있다 */
function Room({ conn, scope, busy }: { conn: string; scope: string; busy: number }) {
  const [room, setRoom] = useState<{ total: number; free: number }>()
  useEffect(() => {
    let live = true
    setRoom(undefined)
    void window.nas.space(conn, scope).then((r) => { if (live) setRoom(r ?? undefined) }, () => {})
    return () => { live = false }
  }, [conn, scope, busy])
  if (!room) return null
  const used = room.total - room.free
  return (
    <div className="room">
      <div className="bar" role="meter" aria-label={t('사용한 공간')} aria-valuemin={0} aria-valuemax={room.total} aria-valuenow={used} aria-valuetext={t('{0} 중 {1} 사용', size(room.total), size(used))}><span style={{ width: `${Math.round((used / room.total) * 1000) / 10}%` }} className={room.free / room.total < 0.1 ? 'low' : ''} /></div>
      <p>{t('{0} 남음, 전체 {1}', size(room.free), size(room.total))}</p>
    </div>
  )
}

export function App({ first }: { first: State }) {
  const [state, setState] = useState(first)
  // 아직 저장 중인 설정은 그 전에 보낸 옛 상태로 되돌리지 않는다
  const saving = useRef<Partial<Settings>[]>([])
  const receive = (s: State) => setState({ ...s, settings: Object.assign({}, s.settings, ...saving.current) as Settings })
  useEffect(() => nas.onState(receive), [])
  const { settings, connections, jobs, update, lang } = state
  setLang(lang) // 아래를 그리기 전에 정한다
  useEffect(() => void (document.documentElement.lang = lang), [lang])
  /** NAS와 내 컴퓨터 */
  const places = useMemo(() => [localView(), ...connections], [connections, lang])
  const known = (id: string) => id === LOCAL || connections.some((c) => c.id === id)

  // ---- 테마 ----
  const systemDark = useMedia('(prefers-color-scheme: dark)')
  // 좁은 창에서는 정보 창을 숨겨 두고, 단추를 누르면 그때만 보여 준다. 보이지 않는 미리보기를 읽지 않도록 아예 만들지 않는다
  const roomy = useMedia('(min-width: 1081px)')
  const [forced, setForced] = useState(false)
  useEffect(() => setForced(false), [roomy])
  const pane = roomy ? settings.infoPane : forced
  const dark = settings.mode === 'system' ? systemDark : settings.mode === 'dark'
  const key = themeKey(settings.skin, dark, nas.platform)
  const theme = THEMES[key]
  const rowHeight = parseInt(theme.rowH) - (settings.compact ? 8 : 0)
  useEffect(() => {
    const s = document.documentElement.style
    for (const [k, v] of Object.entries(theme)) s.setProperty(`--${k}`, v)
    s.setProperty('--rowH', `${rowHeight}px`)
    s.colorScheme = key.endsWith('dark') ? 'dark' : 'light'
  }, [theme, key, rowHeight])

  // ---- 알림 ----
  const [notice, setNotice] = useState<{ id: number; kind: NoticeKind; text: string }>()
  const notify = useCallback((kind: NoticeKind, text: string) => setNotice((n) => ({ id: (n?.id ?? 0) + 1, kind, text })), [])

  // ---- 탭과 위치 ----
  const [tabs, setTabs] = useState<Tab[]>(() => {
    const last = first.settings.startTabs === 'last' ? first.settings.lastTabs.filter((x) => x.conn === LOCAL || first.connections.some((c) => c.id === x.conn)) : []
    // 드라이브가 하나도 없으면 추가하라는 화면을 먼저 보인다
    const nas = first.connections[0]?.id ?? ''
    return (last.length ? last : [{ conn: first.settings.startTabs === 'nas' || !nas ? nas : LOCAL, path: '/' }]).map((at) => ({ key: nextTab++, at, back: [], next: [] }))
  })
  // 지난번 탭 복원에 쓴다. 폴더를 옮길 때마다 쓰지 않고 잠시 모은다
  const lastTabs = JSON.stringify(tabs.filter((t) => t.at.conn).map((t) => t.at))
  useEffect(() => {
    if (settings.startTabs !== 'last') return
    const t = setTimeout(() => void nas.setSettings({ lastTabs: JSON.parse(lastTabs) as Place[] }).catch(() => {}), 500)
    return () => clearTimeout(t)
  }, [lastTabs, settings.startTabs])
  const [active, setActive] = useState(tabs[0]!.key)
  /** 탭 줄의 탭. 두 칸으로 볼 때는 왼쪽 칸이 보여 준다 */
  const front = tabs.find((t) => t.key === active) ?? tabs[0]!
  // ---- 두 칸 보기 ----
  // 오른쪽 칸은 탭이 없고 위치 하나만 갖는다. 처음 나눌 때는 왼쪽과 다른 드라이브를 연다
  const [other, setOther] = useState<Tab>(() => {
    const saved = first.settings.splitAt.find((x) => x.conn === LOCAL || first.connections.some((c) => c.id === x.conn))
    const at = saved ?? { conn: first.connections.find((c) => c.id !== tabs[0]!.at.conn)?.id ?? tabs[0]!.at.conn, path: '/' }
    return { key: RIGHT, at, back: [], next: [] }
  })
  const split = settings.split
  const [side, setSide] = useState<Side>(0)
  /** 지금 일하는 칸. 주소 줄, 명령, 정보 창, 키보드가 이 칸을 다룬다 */
  const s: Side = split ? side : 0
  const tab = s ? other : front
  const splitAt = JSON.stringify(other.at)
  useEffect(() => {
    if (!other.at.conn) return
    const t = setTimeout(() => void nas.setSettings({ splitAt: [JSON.parse(splitAt) as Place] }).catch(() => {}), 500)
    return () => clearTimeout(t)
  }, [splitAt])

  // ---- 목록 ----
  const [version, setVersion] = useState(0)
  const refresh = useCallback(() => setVersion((v) => v + 1), [])
  const panes = [usePane(front.at, front.key, true, places, settings, version, notify), usePane(other.at, RIGHT, split, places, settings, version, notify)] as const
  const P = panes[s]
  /** 반대쪽 칸. 한 칸으로 볼 때는 없다 */
  const far = split ? panes[s ? 0 : 1] : undefined
  const { conn, path, connection, isLocal, online, here, loaded, fresh, stale, ready, items, picked, selected, setSelected, cursor, setCursor, anchor, columns, filter, setFilter, query, setQuery, searchIn, searching, foundCount, want, setWanted, turning, setTurning, asked } = P

  const change = (f: (t: Tab) => Tab, key = tab.key) => (key === RIGHT ? setOther(f) : setTabs((l) => l.map((t) => (t.key === key ? f(t) : t))))
  const go = (at: Place, key?: number) => change((t) => (t.at.conn === at.conn && t.at.path === at.path ? t : { ...t, at, back: [...t.back, t.at].slice(-100), next: [] }), key)
  /** NAS마다 탭을 따로 쓴다. 이미 열린 탭이 있으면 그 탭으로 간다. path가 없으면 보던 폴더를 유지한다.
   *  오른쪽 칸은 탭이 없으므로 그 칸에서 바로 간다 */
  const goNas = (id: string, path?: string) => {
    if (s || id === conn || !connection) return go({ conn: id, path: path ?? '/' })
    const t = tabs.find((x) => x.at.conn === id)
    if (!t) return addTab({ conn: id, path: path ?? '/' })
    setActive(t.key)
    if (path) go({ conn: id, path }, t.key)
  }
  const goBack = () => change((t) => (t.back.length ? { ...t, at: t.back.at(-1)!, back: t.back.slice(0, -1), next: [t.at, ...t.next] } : t))
  const goNext = () => change((t) => (t.next.length ? { ...t, at: t.next[0]!, next: t.next.slice(1), back: [...t.back, t.at] } : t))
  const goUp = () => path !== '/' && go({ conn, path: parentOf(path) })
  /** 새 탭은 탭 줄에 생기므로 왼쪽 칸에서 연다 */
  const addTab = (at = tab.at) => {
    const t: Tab = { key: nextTab++, at, back: [], next: [] }
    setTabs((l) => [...l, t])
    setActive(t.key)
    setSide(0)
  }
  const closeTab = (k: number) => {
    const i = tabs.findIndex((t) => t.key === k)
    setTabs((l) => l.filter((t) => t.key !== k))
    if (k === front.key) setActive((tabs[i + 1] ?? tabs[i - 1])!.key)
  }
  // 지운 NAS를 보던 탭은 닫는다. 남은 탭이 없으면 첫 NAS를 연다
  useEffect(() => {
    if (!connections.length) return
    if (!known(other.at.conn)) setOther({ key: RIGHT, at: { conn: connections[0]!.id, path: '/' }, back: [], next: [] })
    if (tabs.every((x) => known(x.at.conn))) return
    const left = tabs.filter((x) => known(x.at.conn))
    if (!left.length) left.push({ ...tabs[0]!, at: { conn: connections[0]!.id, path: '/' }, back: [], next: [] })
    setTabs(left)
    setActive((k) => (left.some((t) => t.key === k) ? k : left[0]!.key))
  }, [connections, tabs, other])
  /** 두 칸 보기를 켜고 끈다. 끄면 왼쪽 칸만 남는다 */
  const toggleSplit = () => {
    if (split) setSide(0)
    setSettings({ split: !split })
  }

  const reload = () => {
    if (connection?.status === 'offline') return attempt(() => nas.reconnect(conn))
    if (!online) return
    asked.current = here
    setTurning('busy')
    refresh()
  }
  const pick = pickIn(P)

  // 끝난 작업이 있으면 목록을 새로 읽는다
  const ended = jobs.filter((j) => (j.kind !== 'download' || panes.some((x) => x.isLocal)) && (j.status === 'done' || j.status === 'error' || j.status === 'canceled')).map((j) => `${j.id}${j.status}`).join()
  useEffect(() => { if (ended) refresh() }, [ended, refresh])

  // ---- 알림과 대화상자 ----
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(undefined), notice.kind === 'error' ? 12_000 : 6000)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => { if (update.error) notify('error', update.error) }, [update.error])
  // 전송 목록을 열어 두지 않아도 다운로드의 결과를 알 수 있게 한다
  const before = useRef(new Map<number, string>())
  useEffect(() => {
    for (const j of jobs) {
      const was = before.current.get(j.id)
      if (was === j.status) continue
      before.current.set(j.id, j.status)
      if (j.status === 'error') notify('error', t('{0} {1} 실패: {2}', j.title, t(KIND[j.kind][0]), j.error))
      else if (j.status === 'done' && j.saved) notify('success', j.kind === 'move' ? t('{0}을(를) 옮겼습니다', j.title) : t('{0}을(를) 다운로드했습니다', j.title))
    }
  }, [jobs])
  const attempt = (run: () => Promise<unknown>) => void run().catch((e: Error) => notify('error', e.message))
  /** 누른 즉시 바뀌어 보이도록 화면을 먼저 바꾸고 저장한다 */
  const favorite = (at: Place) => settings.favorites.findIndex((f) => f.conn === at.conn && f.path === at.path)
  const star = (at: Place) => setSettings({ favorites: favorite(at) < 0 ? [...settings.favorites, at] : settings.favorites.filter((_, i) => i !== favorite(at)) })
  const setSettings = (p: Partial<Settings>) => {
    setState((s) => ({ ...s, settings: { ...s.settings, ...p } }))
    saving.current.push(p)
    attempt(() => nas.setSettings(p).finally(() => { saving.current = saving.current.filter((x) => x !== p) }))
  }
  const [dialog, setDialog] = useState<ReactNode>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [tool, setTool] = useState<Tool>()
  /** 드라이브 추가 창에서 열면 그 서비스의 등록 방법부터 보인다 */
  const [helpAt, setHelpAt] = useState<HelpPageName>('start')
  const close = () => setDialog(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[]; label?: string }>()
  const [panel, setPanel] = useState(false)
  useEffect(() => nas.onCommand((name) => { setSettingsOpen(name === 'settings'); setHelpOpen(name === 'help') }), [])
  const main = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)

  const openConnect = (edit?: ConnectionView) => setDialog(<ConnectDialog edit={edit} onHelp={(k) => { setHelpAt(k === 'nas' ? 'start' : k); setHelpOpen(true) }} others={connections.filter((c) => c.id !== edit?.id)} dark={dark} onClose={close} onDone={(id) => attempt(async () => {
    // 새 NAS가 목록에 들어온 뒤에 이동해야 한다. 먼저 이동하면 없는 NAS로 보고 되돌린다
    receive(await nas.state())
    close()
    if (!edit) goNas(id)
    refresh()
  })} />)
  const confirm = (title: string, text: string, action: string, onYes: () => void) => setDialog(<ConfirmDialog title={title} text={text} action={action} danger onYes={onYes} onClose={close} />)
  const askPolicy = (names: string[], keep: boolean, run: (p: Policy) => void) => names.length ? setDialog(<ConflictDialog names={names} keep={keep} onPick={run} onClose={close} />) : run('error')

  // ---- 작업 ----
  const [clip, setClip] = useState<Clip>()
  const [viewing, setViewing] = useState<Viewing>()
  // 클라우드는 맨 위에도 파일을 넣는다. NAS는 공유 폴더 안에서부터 쓴다
  const writable = online && (path !== '/' || !!connection?.cloud)
  const uploadable = writable && !isLocal
  const copyPath = (at = path, from = conn) => attempt(async () => {
    await nas.copyText(from === LOCAL && at !== '/' ? await nas.realPath(at) : at)
    notify('success', t('경로를 복사했습니다'))
  })
  const uploadStaged = async (s: Staged | null, to: Place = { conn, path }) => {
    if (!s) return
    askPolicy(await nas.existing(to.conn, to.path, s.names), true, (p) => attempt(() => nas.upload(s.token, to.conn, to.path, p)))
  }
  /** 붙여넣기와 끌어 놓기: 같은 이름이 있으면 어떻게 할지 묻고 보낸다 */
  const send = (from: string, paths: string[], to: Place, move: boolean, sent?: () => void) => attempt(async () => {
    askPolicy(await nas.existing(to.conn, to.path, paths.map(nameOf)), from !== to.conn, (p) => attempt(async () => {
      await nas.transfer(from, paths, to.conn, to.path, move, p)
      sent?.()
    }))
  })
  const act = {
    newFolder: () => setDialog(<NameDialog title={t('새 폴더')} initial={t('새 폴더')} action={t('만들기')} isDir onClose={close} onSubmit={async (n) => { await nas.mkdir(conn, path, n); refresh() }} />),
    upload: () => attempt(async () => uploadStaged(await nas.pickUpload(false))),
    uploadFolder: () => attempt(async () => uploadStaged(await nas.pickUpload(true))),
    download: (list = picked, from = conn) => attempt(async () => {
      if (from === LOCAL) return list[0] && nas.reveal(list[0].path)
      const s = await nas.pickDownload(from, list)
      if (s) askPolicy(s.conflicts, true, (p) => attempt(() => nas.download(s.token, p)))
    }),
    copy: (move: boolean) => setClip({ conn, paths: picked.map((i) => i.path), move }),
    paste: () => clip && send(clip.conn, clip.paths, { conn, path }, clip.move, () => clip.move && setClip(undefined)),
    rename: () => {
      const i = picked[0]
      if (i) setDialog(<NameDialog title={t('이름 변경')} warnExt={settings.warnExt} initial={i.name} action={t('변경')} isDir={i.isDir} onClose={close} onSubmit={async (n) => { await nas.rename(conn, i.path, n); refresh() }} />)
    },
    remove: () => {
      const list = picked.map((i) => i.path)
      const run = () => attempt(() => nas.remove(conn, list))
      if (!settings.confirmDelete) return run()
      const what = picked.length === 1 ? t('\'{0}\'을(를)', picked[0]!.name) : t('{0}개 항목을', picked.length)
      confirm(t('삭제할까요?'), isLocal ? t('{0} 이 컴퓨터의 휴지통으로 옮깁니다.', what) : t('{0} {1}에서 삭제합니다. NAS의 휴지통이 꺼져 있으면 되돌릴 수 없습니다.', what, connection!.name), t('삭제'), run)
    },
    open: (i: FileItem, newTab = false, from = conn, all = items) => {
      if (i.isDir) return newTab ? addTab({ conn: from, path: i.path }) : goNas(from, i.path)
      const k = openKind(i.name)
      if (k === 'app' || (settings.openIn === 'outside' && canOpenOutside(i.name))) return act.outside(i, from)
      if (!k && archiveKind(i.name) && archiveKind(i.name) !== 'other') return act.archive(i, from)
      if (!k) return act.download([i], from)
      setViewing({ conn: from, item: i, list: all.filter((x) => !x.isDir && openKind(x.name) === k) })
    },
    archive: (i: FileItem, from = conn) => setDialog(<ArchiveDialog conn={from} item={i} relative={settings.relativeDate} onClose={close} onDownload={() => { close(); act.download([i], from) }} />),
    outside: (i: FileItem, from = conn) => attempt(async () => {
      await nas.openOutside(from, i)
      if (from !== LOCAL) notify('info', t('{0}을(를) 받아서 기본 앱으로 엽니다. 읽기 전용 사본입니다', i.name))
    }),
  }
  const can = { one: writable && picked.length === 1, some: writable && picked.length > 0, paste: writable && !!clip, far: false }
  // ---- 반대쪽 칸으로 ----
  const farWritable = !!far && far.online && (far.path !== '/' || !!far.connection?.cloud)
  const farBlocked = !far || !can.some || !farWritable ? undefined : picked.find((i) => far.conn === conn && (far.path === i.path || far.path.startsWith(`${i.path}/`) || parentOf(i.path) === far.path))
  can.far = can.some && farWritable && !farBlocked
  /** Total Commander처럼 고른 항목을 반대쪽 칸의 폴더로 복사하거나 옮긴다. 실수로 누를 수 있으니 한 번 묻는다 */
  const toOther = (move: boolean) => {
    if (!far || !can.far) return
    const list = picked.map((i) => i.path)
    const to = { conn: far.conn, path: far.path }
    const what = picked.length === 1 ? t('\'{0}\'을(를)', picked[0]!.name) : t('{0}개 항목을', picked.length)
    const where = `${far.connection?.name ?? ''} ${far.path}`
    setDialog(<ConfirmDialog title={move ? t('반대쪽 칸으로 옮길까요?') : t('반대쪽 칸에 복사할까요?')} text={move ? t('{0} {1}(으)로 옮깁니다.', what, where) : t('{0} {1}에 복사합니다.', what, where)}
      action={move ? t('옮기기') : t('복사')} onClose={close} onYes={() => send(conn, list, to, move, () => move && setSelected(new Set()))} />)
  }
  const K = (win: string, m: string) => (mac ? m : win)
  // 쓸 수 없을 때는 왜 그런지도 알려 준다
  const why = { some: !writable ? t('공유 폴더를 먼저 여세요') : t('항목을 먼저 고르세요'), here: !online ? t('연결돼 있지 않습니다') : t('공유 폴더를 먼저 여세요') }
  const tip = (text: string, on: boolean, reason: string) => (on ? text : `${text}\n${reason}`)
  const whyFar = !can.some ? why.some : !farWritable ? t('반대쪽 칸에서 폴더를 먼저 여세요') : t('같은 폴더나 그 안으로는 보낼 수 없습니다')
  const commands: [string, IconName, boolean, () => void, string][] = [
    [t('새 폴더'), 'newFolder', writable, act.newFolder, tip(t('이 폴더 안에 새 폴더를 만듭니다'), writable, why.here)],
    [t('업로드'), 'upload', uploadable, act.upload, tip(t('컴퓨터의 파일을 이 폴더에 올립니다'), uploadable, isLocal ? t('NAS의 폴더에서 쓸 수 있습니다') : why.here)],
    [t('다운로드'), 'download', can.some && !isLocal, () => act.download(), tip(t('고른 항목을 컴퓨터에 받습니다'), can.some && !isLocal, isLocal ? t('NAS의 폴더에서 쓸 수 있습니다') : why.some)],
    [t('복사'), 'copy', can.some, () => act.copy(false), tip(`${t('고른 항목을 복사합니다')} (${K('Ctrl+C', '⌘C')})`, can.some, why.some)],
    [t('붙여넣기'), 'paste', can.paste, act.paste, tip(`${t('복사하거나 잘라낸 항목을 이 폴더에 넣습니다')} (${K('Ctrl+V', '⌘V')})`, can.paste, writable ? t('복사하거나 잘라낸 항목이 없습니다') : why.here)],
    [t('이름 변경'), 'rename', can.one, act.rename, tip(`${t('고른 항목의 이름을 바꿉니다')} (F2)`, can.one, picked.length > 1 ? t('한 항목만 고르세요') : why.some)],
    [t('삭제'), 'remove', can.some, act.remove, tip(`${t('고른 항목을 삭제합니다')} (${K('Delete', '⌘⌫')})`, can.some, why.some)],
    ...(far ? [
      [t('반대쪽에 복사'), 'copyTo', can.far, () => toOther(false), tip(`${t('고른 항목을 반대쪽 칸의 폴더에 복사합니다')} (F5)`, can.far, whyFar)],
      [t('반대쪽으로 옮기기'), 'moveTo', can.far, () => toOther(true), tip(`${t('고른 항목을 반대쪽 칸의 폴더로 옮깁니다')} (F6)`, can.far, whyFar)],
    ] as typeof commands : []),
  ]

  const latest = useRef({ act })
  latest.current = { act }

  // ---- 선택과 키보드 ----
  const onKey = (e: globalThis.KeyboardEvent) => {
    if (dialog || settingsOpen || helpOpen || tool || menu || viewing || (e.target as HTMLElement).closest('input:not([type=checkbox])')) return
    const mod = mac ? e.metaKey : e.ctrlKey
    const k = e.key.toLowerCase()
    const done = (run: () => void) => { e.preventDefault(); run() }
    if (mod && k === 'a') return done(() => setSelected(new Set(items.map((i) => i.path))))
    if (mod && k === 'c' && can.some) return done(() => act.copy(false))
    if (mod && k === 'x' && can.some) return done(() => act.copy(true))
    if (mod && k === 'v' && can.paste) return done(act.paste)
    if (mod && k === 't') return done(() => addTab())
    if (mod && k === 'b') return done(() => setSettings({ leftPane: !settings.leftPane }))
    if (mod && k === 'w' && tabs.length > 1 && !s) return done(() => closeTab(front.key))
    if (e.key === 'F1') return done(() => setHelpOpen(true))
    // 두 칸으로 볼 때 F5와 F6은 반대쪽 칸으로 복사하고 옮긴다. 고른 것이 없으면 F5는 새로 고침이다
    if (far && (e.key === 'F5' || e.key === 'F6') && !mod && picked.length) return done(() => (can.far ? toOther(e.key === 'F6') : notify('info', whyFar)))
    if (far && e.key === 'Tab' && !mod && !e.altKey && !(e.target as HTMLElement).closest('button,select,a,[tabindex="0"]')) return done(() => { setSide(s ? 0 : 1); main.current?.focus() })
    if (e.key === 'F5' || (mod && k === 'r')) return done(reload)
    if ((e.altKey && k === 'arrowleft') || (mac && mod && k === '[')) return done(goBack)
    if ((e.altKey && k === 'arrowright') || (mac && mod && k === ']')) return done(goNext)
    if (e.key === 'Escape') return done(() => setSelected(new Set()))
    if ((e.altKey || (mac && mod)) && k === 'arrowup') return done(goUp)
    if (e.key === 'F2' && can.one) return done(act.rename)
    if ((e.key === 'Delete' || (mac && mod && k === 'backspace')) && can.some) return done(act.remove)
    if (e.key === 'Backspace' && !mod) return done(goUp)
    // 버튼에 초점이 있으면 Enter는 그 버튼을 누르는 키다
    if (e.key === 'Enter' && picked.length && !(e.target as HTMLElement).closest('button')) return done(() => (picked.length === 1 ? act.open(picked[0]!) : act.download()))
    const step = { ArrowDown: columns.current, ArrowUp: -columns.current, ArrowRight: settings.view === 'tile' ? 1 : 0, ArrowLeft: settings.view === 'tile' ? -1 : 0, PageDown: columns.current * 10, PageUp: -columns.current * 10, Home: -Infinity, End: Infinity }[e.key]
    if (step && items.length) done(() => pick(cursor < 0 ? 0 : Math.max(0, Math.min(items.length - 1, cursor + step)), { ctrl: false, shift: e.shiftKey }))
  }

  // 누른 버튼이 비활성화되면 초점이 사라지므로 창 전체에서 받는다
  const keyHandler = useRef(onKey)
  keyHandler.current = onKey
  useEffect(() => {
    const on = (e: globalThis.KeyboardEvent) => keyHandler.current(e)
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  const starItem = (at: Place) => favorite(at) < 0 ? { label: t('즐겨찾기에 추가'), icon: 'star' as const, run: () => star(at) } : { label: t('즐겨찾기에서 제거'), icon: 'starred' as const, run: () => star(at) }
  const menuWasOpen = useRef(false)
  const openFavorites = (e: MouseEvent) => {
    if (menuWasOpen.current) return void (menuWasOpen.current = false)
    const r = e.currentTarget.getBoundingClientRect()
    setMenu({ x: r.left, y: r.bottom + 4, label: t('즐겨찾기 목록'), items: [
      ...settings.favorites.flatMap((f, i): MenuItem[] => { const c = places.find((x) => x.id === f.conn); return c ? [{ label: nameOf(f.path), icon: 'folder', keys: c.name, run: () => goNas(f.conn, f.path), more: (e) => favoriteMenu(e, i) }] : [] }),
      ...(settings.favorites.length ? [null] : [{ label: t('즐겨찾기가 없습니다'), icon: 'star' as const, off: true, run: () => {} }, null]),
      path === '/' ? { label: t('폴더를 열고 추가하세요'), icon: 'info', off: true, run: () => {} } : favorite(tab.at) < 0 ? { label: t('현재 폴더 추가'), icon: 'star', run: () => star(tab.at) } : { label: t('현재 폴더 제거'), icon: 'starred', run: () => star(tab.at) },
    ] })
  }
  const openTools = (e: MouseEvent) => {
    if (menuWasOpen.current) return void (menuWasOpen.current = false)
    const r = e.currentTarget.getBoundingClientRect()
    setMenu({ x: r.left, y: r.bottom + 4, label: t('도구'), items: toolList().map((x) => ({ label: x.label, icon: x.icon, run: () => setTool(x.key) })) })
  }
  /** 중복 파일 찾기에서 고른 것을 드라이브마다 지운다 */
  const removeFound = (list: Found[], done: () => void) => {
    const by = new Map<string, string[]>()
    for (const i of list) by.set(i.conn, [...(by.get(i.conn) ?? []), i.path])
    const run = () => attempt(async () => { for (const [id, paths] of by) await nas.remove(id, paths); done() })
    const where = [...by.keys()].map((id) => places.find((c) => c.id === id)?.name ?? '').join(', ')
    confirm(t('삭제할까요?'), t('{0} {1}에서 삭제합니다. NAS의 휴지통이 꺼져 있으면 되돌릴 수 없습니다.', t('{0}개 항목을', list.length), where), t('삭제'), run)
  }
  const favoriteMenu = (e: MouseEvent, i: number) => {
    e.preventDefault()
    const at = settings.favorites[i]!
    const move = (to: number) => { const l = settings.favorites.filter((_, k) => k !== i); l.splice(to, 0, at); setSettings({ favorites: l }) }
    setMenu({ x: e.clientX, y: e.clientY, items: [
      { label: t('열기'), icon: 'open', run: () => goNas(at.conn, at.path) }, { label: t('새 탭에서 열기'), icon: 'tabs', run: () => addTab(at) }, null,
      { label: t('한 칸 위로'), icon: 'up', off: i === 0, run: () => move(i - 1) }, { label: t('한 칸 아래로'), icon: 'down', off: i === settings.favorites.length - 1, run: () => move(i + 1) }, null, starItem(at),
    ] })
  }
  const fileMenu = (e: MouseEvent, index: number) => {
    e.preventDefault()
    e.stopPropagation()
    const i = items[index]!
    const many = selected.has(i.path) && picked.length > 1
    if (!selected.has(i.path)) pick(index, { ctrl: false, shift: false })
    // 선택이 바뀐 뒤의 동작을 쓰도록 실행은 다음 렌더의 act로 한다
    setMenu({ x: e.clientX, y: e.clientY, items: [
      ...(!many && (i.isDir || openKind(i.name)) ? [{ label: t('열기'), icon: 'open' as const, keys: 'Enter', run: () => latest.current.act.open(i) }] : []),
      ...(!many && i.isDir ? [{ label: t('새 탭에서 열기'), icon: 'tabs' as const, run: () => latest.current.act.open(i, true) }] : []),
      ...(!many && !i.isDir && openKind(i.name) !== 'app' && canOpenOutside(i.name) ? [{ label: t('기본 앱으로 열기'), icon: 'computer' as const, run: () => latest.current.act.outside(i) }] : []),
      isLocal ? { label: t('폴더에서 보기'), icon: 'folder', run: () => latest.current.act.download() } : { label: t('다운로드'), icon: 'download', off: path === '/' && !connection?.cloud, run: () => latest.current.act.download() }, null,
      { label: t('복사'), icon: 'copy', keys: K('Ctrl+C', '⌘C'), off: !writable, run: () => latest.current.act.copy(false) }, { label: t('잘라내기'), icon: 'cut', keys: K('Ctrl+X', '⌘X'), off: !writable, run: () => latest.current.act.copy(true) },
      ...(many ? [] : [{ label: t('경로 복사'), icon: 'link' as const, run: () => copyPath(i.path) }]), ...(!many && i.isDir ? [starItem({ conn, path: i.path })] : []), null,
      { label: t('이름 변경'), icon: 'rename', keys: 'F2', off: !writable || many, run: () => latest.current.act.rename() }, { label: t('삭제'), icon: 'remove', keys: K('Delete', '⌘⌫'), off: !writable, run: () => latest.current.act.remove() }, null,
      { label: t('새로 고침'), icon: 'refresh', keys: 'F5', run: reload },
    ] })
  }
  const blankMenu = (e: MouseEvent) => {
    e.preventDefault()
    setSelected(new Set())
    setMenu({ x: e.clientX, y: e.clientY, items: [
      { label: t('새 폴더'), icon: 'newFolder', off: !writable, run: act.newFolder }, { label: t('파일 업로드'), icon: 'upload', off: !uploadable, run: act.upload }, { label: t('폴더 업로드'), icon: 'uploadFolder', off: !uploadable, run: act.uploadFolder }, null,
      { label: t('붙여넣기'), icon: 'paste', keys: K('Ctrl+V', '⌘V'), off: !can.paste, run: act.paste }, { label: t('새로 고침'), icon: 'refresh', keys: 'F5', off: !online, run: reload }, { label: t('경로 복사'), icon: 'link', run: () => copyPath() }, ...(path !== '/' ? [starItem({ conn, path })] : []),
    ] })
  }
  // ---- 검색 결과 ----
  const openFound = (i: Found, all: Found[]) => {
    if (i.isDir) { setFilter(''); setQuery('') }
    act.open(i, false, i.conn, all.filter((x) => x.conn === i.conn))
  }
  const placeOf = (i: Found) => {
    want.current = i.path
    setWanted((n) => n + 1)
    setFilter('')
    setQuery('')
    goNas(i.conn, parentOf(i.path))
  }
  const foundMenu = (e: MouseEvent, i: Found, all: Found[]) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, items: [
      ...(i.isDir || openKind(i.name) ? [{ label: t('열기'), icon: 'open' as const, keys: 'Enter', run: () => openFound(i, all) }] : []), { label: t('위치 열기'), icon: 'folder', run: () => placeOf(i) },
      { label: t('다운로드'), icon: 'download', off: parentOf(i.path) === '/' && !places.find((c) => c.id === i.conn)?.cloud, run: () => act.download([i], i.conn) }, { label: t('경로 복사'), icon: 'link', run: () => copyPath(i.path, i.conn) }, null, { label: t('새로 고침'), icon: 'refresh', keys: 'F5', off: !online, run: reload },
    ] })
  }
  const removeNas = (c: ConnectionView) => confirm(t('목록에서 제거할까요?'), t('{0}의 연결 정보를 이 컴퓨터에서 지웁니다. NAS의 파일은 그대로 있습니다.', c.name), t('제거'), () => attempt(() => nas.removeConnection(c.id)))
  /** 보고 있지 않은 NAS는 왼쪽 폴더 목록만 다시 읽으면 된다 */
  const nasReload = (id: string) => {
    if (id === conn) return reload()
    refresh()
    notify('success', t('{0}의 폴더 목록을 새로 고쳤습니다', places.find((c) => c.id === id)?.name))
  }
  const nasMenu = (e: MouseEvent, c: ConnectionView) => {
    e.preventDefault()
    if (c.id === LOCAL) return setMenu({ x: e.clientX, y: e.clientY, items: [{ label: t('열기'), icon: 'open', run: () => goNas(LOCAL, '/') }, { label: t('새 탭에서 열기'), icon: 'tabs', run: () => addTab({ conn: LOCAL, path: '/' }) }, { label: t('새로 고침'), icon: 'refresh', run: () => nasReload(LOCAL) }] })
    setMenu({ x: e.clientX, y: e.clientY, items: [
      { label: t('다시 연결'), icon: 'refresh', off: c.status !== 'offline', run: () => attempt(() => nas.reconnect(c.id)) }, { label: t('연결 정보 수정'), icon: 'rename', run: () => openConnect(c) },
      { label: t('새로 고침'), icon: 'refresh', off: c.status !== 'connected', run: () => nasReload(c.id) }, null,
      { label: t('목록에서 제거'), icon: 'remove', run: () => removeNas(c) },
    ] })
  }

  // ---- 끌어 놓기 ----
  // 앱 안에서 끄는 항목. 탐색기처럼 같은 NAS 안에서는 옮기고, 다른 곳으로는 복사한다.
  // Shift를 누르면 옮기고, Ctrl(Mac은 Option)을 누르면 복사한다
  const dragged = useRef<Clip | undefined>(undefined)
  const [over, setOver] = useState<Place & { mode: 'upload' | 'copy' | 'move' }>()
  const springing = useRef<{ key: number; timer: number } | undefined>(undefined)
  const onDrag = (index: number, e: DragEvent) => {
    const i = items[index]
    if (!i || !writable) return e.preventDefault()
    const paths = selected.has(i.path) ? picked.map((x) => x.path) : [i.path]
    if (!selected.has(i.path)) { setSelected(new Set([i.path])); setCursor(index) }
    dragged.current = { conn, paths, move: false }
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setData(DRAG, paths.join('\n'))
    if (paths.length > 1) {
      const ghost = Object.assign(document.createElement('div'), { className: 'ghost', textContent: t('{0}개 항목', count(paths.length)) })
      document.body.append(ghost)
      e.dataTransfer.setDragImage(ghost, -12, -12)
      setTimeout(() => ghost.remove())
    }
  }
  const dragEnd = () => { dragged.current = undefined; setOver(undefined) }
  const dropMode = (e: DragEvent, to: Place) => {
    const c = places.find((x) => x.id === to.conn)
    if ((to.path === '/' && !c?.cloud) || c?.status !== 'connected') return
    const d = dragged.current
    if (!d || !e.dataTransfer.types.includes(DRAG)) return e.dataTransfer.types.includes('Files') && to.conn !== LOCAL ? 'upload' : undefined
    // 자기 안이나 원래 있던 폴더에는 놓지 않는다
    if (d.conn === to.conn && d.paths.some((x) => to.path === x || to.path.startsWith(`${x}/`) || parentOf(x) === to.path)) return
    if (e.shiftKey) return 'move'
    if (mac ? e.altKey : e.ctrlKey) return 'copy'
    return d.conn === to.conn ? 'move' : 'copy'
  }
  const dropTo = (to: Place, tabKey?: number): DropProps => ({
    onDragOver: (e) => {
      e.preventDefault()
      e.stopPropagation()
      const mode = dropMode(e, to)
      e.dataTransfer.dropEffect = mode === 'move' ? 'move' : mode ? 'copy' : 'none'
      setOver((o) => (!mode ? (o?.conn === to.conn && o.path === to.path ? undefined : o) : o?.conn === to.conn && o.path === to.path && o.mode === mode ? o : { ...to, mode }))
      // 다른 탭 위에서 잠시 머물면 그 탭을 연다
      if (tabKey !== undefined && tabKey !== active && springing.current?.key !== tabKey) {
        clearTimeout(springing.current?.timer)
        springing.current = { key: tabKey, timer: window.setTimeout(() => setActive(tabKey), 700) }
      }
    },
    onDragLeave: (e) => {
      if (e.currentTarget.contains(e.relatedTarget as Node)) return
      setOver((o) => (o?.conn === to.conn && o.path === to.path ? undefined : o))
      if (tabKey !== undefined && springing.current?.key === tabKey) { clearTimeout(springing.current.timer); springing.current = undefined }
    },
    onDrop: (e) => {
      e.preventDefault()
      e.stopPropagation()
      clearTimeout(springing.current?.timer)
      springing.current = undefined
      const mode = dropMode(e, to)
      const d = dragged.current
      dragEnd()
      if (mode === 'upload') {
        const files = [...e.dataTransfer.files]
        if (files.length) attempt(async () => uploadStaged(await nas.stageFiles(files), to))
      } else if (mode && d) send(d.conn, d.paths, to, mode === 'move')
    },
  })
  const overText = over && t(over.mode === 'upload' ? '{0}에 업로드' : over.mode === 'move' ? '{0}(으)로 옮기기' : '{0}에 복사', nameOf(over.path))

  const crumbs = path === '/' ? [] : path.slice(1).split('/')
  const running = jobs.filter((j) => j.status === 'running' || j.status === 'queued')
  const failed = jobs.filter((j) => j.status === 'error').length
  const sel = picked.length === 1 ? picked[0]! : undefined
  const total = picked.reduce((n, i) => n + i.size, 0)

  const building = connections.filter((c) => c.index.state === 'building')
  /** 한 칸의 내용. 두 칸으로 볼 때는 칸마다 그린다. 칸 안을 누르면 먼저 그 칸이 일하는 칸이 되므로, 메뉴와 열기는 그 칸을 다룬다 */
  const listOf = (q: Pane, at: Side): ReactNode => {
    const c = q.connection
    const scope = q.searchIn === 'all' ? connections : connections.filter((x) => x.id === q.conn)
    if (!connections.length && !q.isLocal) return <Empty title={t('드라이브를 추가하세요')} text={t('Synology NAS나 클라우드를 여러 개 추가하면 왼쪽에 나란히 표시됩니다.')}><button type="button" className="primary" onClick={() => openConnect()}>{t('드라이브 추가')}</button></Empty>
    if (q.searching) return <Results query={q.query} scope={scope} single={q.searchIn === 'all' ? undefined : q.conn} settings={settings} dark={dark} onFound={q.setFoundCount} onOpen={openFound} onPlace={placeOf} onMenu={foundMenu} onBuild={(id) => attempt(() => nas.buildIndex(id))} />
    if (!c || (c.status === 'connecting' && !q.stale)) return <Empty title={t('연결하는 중입니다')} text={c?.name ?? ''} />
    if (c.status === 'login') return <Empty title={t('로그인이 필요합니다')} text={c.error ?? ''}><button type="button" className="primary" onClick={() => openConnect(c)}>{t('로그인')}</button></Empty>
    if (c.status === 'offline') {
      return (
        <Empty title={t('{0}에 연결할 수 없습니다', c.name)} text={t('{0}. 다른 NAS의 작업은 계속됩니다.', c.error ?? '')}>
          <div className="actions"><button type="button" onClick={() => openConnect(c)}>{t('연결 정보 수정')}</button><button type="button" className="primary" onClick={() => attempt(() => nas.reconnect(q.conn))}>{t('다시 연결')}</button></div>
        </Empty>
      )
    }
    if (!q.ready) return <Empty text={t('불러오는 중입니다')} />
    if (q.loaded!.error) return <Empty title={t('폴더를 열 수 없습니다')} text={q.loaded!.error}><button type="button" onClick={refresh}>{t('다시 시도')}</button></Empty>
    if (!q.items.length && q.loaded!.items.length && !q.filter) return <Empty text={t('숨김 항목 {0}개만 있습니다', q.loaded!.items.length)}><button type="button" onClick={() => setSettings({ showHidden: true })}>{t('숨김 항목 표시')}</button></Empty>
    if (!q.items.length) return q.filter ? <Empty text={t('\'{0}\'이(가) 들어간 이름이 없습니다', q.filter)} /> : <Empty text={q.isLocal ? t('빈 폴더입니다') : t('빈 폴더입니다. 파일을 여기로 끌어 놓으면 업로드합니다.')} />
    return (
      <Files items={q.items} view={settings.view} rowHeight={rowHeight} settings={settings} selected={q.selected} cursor={at === s ? q.cursor : -1} cut={new Set(clip?.move && clip.conn === q.conn ? clip.paths : [])}
        onDrag={onDrag} onDragEnd={dragEnd} drop={(i) => dropTo({ conn: q.conn, path: i.path })} over={over?.conn === q.conn ? over.path : undefined}
        onSort={(k: SortKey) => setSettings({ sortKey: k, sortDesc: settings.sortKey === k ? !settings.sortDesc : false })} onPick={pickIn(q)} onOpen={act.open} onMenu={fileMenu} onColumns={q.onColumns} />
    )
  }
  // ---- 칸 머리의 드라이브와 폴더 고르기 ----
  /** 그 칸에서 바로 간다. 왼쪽 칸은 지금 탭을 바꾼다 */
  const paneGo = (at: Side, place: Place) => { setSide(at); go(place, at ? RIGHT : front.key) }
  const paneCrumbs = (p: string): [string, string][] => (p === '/' ? [] : p.slice(1).split('/').map((n, i, all) => [n, `/${all.slice(0, i + 1).join('/')}`]))
  const driveMenu = (e: MouseEvent, q: Pane, at: Side) => {
    if (menuWasOpen.current) return void (menuWasOpen.current = false)
    const r = e.currentTarget.getBoundingClientRect()
    const here = (f: Place) => f.conn === q.conn && f.path === q.path
    setMenu({ x: r.left, y: r.bottom + 4, label: t('드라이브 고르기'), items: [
      ...places.map((c): MenuItem => ({ label: c.name, icon: c.id === LOCAL ? 'computer' : c.cloud ? 'cloud' : 'nas', keys: c.status === 'connected' ? undefined : t(STATUS[c.status]), off: here({ conn: c.id, path: '/' }), run: () => paneGo(at, { conn: c.id, path: '/' }) })),
      ...settings.favorites.flatMap((f, i): MenuItem[] => { const c = places.find((x) => x.id === f.conn); return c ? [...(i ? [] : [null]), { label: nameOf(f.path), icon: 'starred', keys: c.name, off: here(f), run: () => paneGo(at, f) }] : [] }),
    ] })
  }
  const folderMenu = (e: MouseEvent, q: Pane, at: Side) => {
    if (menuWasOpen.current) return void (menuWasOpen.current = false)
    const r = e.currentTarget.getBoundingClientRect()
    const dirs = q.loaded?.at === q.here ? sorted(q.loaded.items.filter((i) => i.isDir && (settings.showHidden || !isHidden(i.name))), 'name', false) : []
    setMenu({ x: r.left, y: r.bottom + 4, label: t('하위 폴더 고르기'), items: [
      ...(q.path === '/' ? [] : [{ label: t('위로'), icon: 'up' as const, run: () => paneGo(at, { conn: q.conn, path: parentOf(q.path) }) }, null]),
      ...(dirs.length ? dirs.map((d): MenuItem => ({ label: d.name, icon: 'folder', run: () => paneGo(at, { conn: q.conn, path: d.path }) })) : [{ label: q.ready ? t('안에 폴더가 없습니다') : t('불러오는 중입니다'), icon: 'info' as const, off: true, run: () => {} }]),
    ] })
  }
  /** 칸 하나. 두 칸으로 볼 때는 위에 그 칸이 보는 곳을 적는다 */
  const paneOf = (q: Pane, at: Side) => (
    <section key={at} className={`pane${split && at === s ? ' on' : ''}`} aria-label={split ? (at ? t('오른쪽 칸') : t('왼쪽 칸')) : undefined} style={split && !at ? { flexBasis: `${settings.splitRatio}%` } : undefined}
      onMouseDownCapture={() => { if (split && at !== s) setSide(at) }} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('button,[role=row]')) q.setSelected(new Set()) }}
      {...(split ? dropTo({ conn: q.conn, path: q.path }) : {})}>
      {split && (
        <div className="pane-head" data-tip={at === s ? t('지금 다루는 칸입니다') : t('누르면 이 칸을 다룹니다 (Tab)')} style={tabTint(q.connection, dark)}>
          <button type="button" className="drive" aria-haspopup="menu" aria-label={t('{0}, 드라이브 고르기', q.connection?.name ?? '')} data-tip={t('이 칸에서 볼 드라이브를 고릅니다')} onPointerDown={() => { menuWasOpen.current = !!menu }} onClick={(e) => driveMenu(e, q, at)}>
            <PlaceIcon of={q.connection} size={15} dark={dark} /><b className="clip">{q.connection?.name ?? ''}</b><Icon name="chevron" size={10} />
          </button>
          <span className="trail">{paneCrumbs(q.path).map(([name, to]) => <span key={to} className="crumb"><span aria-hidden="true">›</span><button type="button" data-tip={to} onClick={() => paneGo(at, { conn: q.conn, path: to })}><span className="clip">{name}</span></button></span>)}
            <button type="button" className="sub-folders" aria-haspopup="menu" aria-label={t('하위 폴더 고르기')} data-tip={t('이 폴더 안의 폴더로 갑니다')} onPointerDown={() => { menuWasOpen.current = !!menu }} onClick={(e) => folderMenu(e, q, at)}><Icon name="chevron" size={10} /></button>
          </span>
          <small>{q.searching ? t('{0}개 찾음', count(q.foundCount)) : q.ready ? t('{0}개 항목{1}', count(q.items.length), q.picked.length ? t(', {0}개 선택', count(q.picked.length)) : '') : ''}</small>
        </div>
      )}
      {listOf(q, at)}
      {over && over.conn === q.conn && over.path === q.path && (split || !at) && <div className="drop">{overText}</div>}
    </section>
  )

  return (
    <div className={`app ${key}`} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; setOver(undefined) }} onDrop={(e) => e.preventDefault()}>
      <header className="titlebar">
        {!mac && <div className="brand"><Logo /><span>NAS Drive</span></div>}
        <TabStrip watch={`${front.key}${lastTabs}`}>
          {tabs.map((x) => { const c = places.find((y) => y.id === x.at.conn); const top = x.at.path === '/'; return (
            <div key={x.key} className={`tab${x.key === front.key ? ' on' : ''}${over && x.key !== front.key && over.conn === x.at.conn && over.path === x.at.path ? ' over' : ''}`} {...dropTo(x.at, x.key)} style={tabTint(c, dark)} data-tip={`${c?.name ?? ''}${top ? '' : `: ${x.at.path}`}`}>
              <button type="button" className="go" aria-pressed={x.key === front.key} onClick={() => { setActive(x.key); setSide(0) }}>
                <PlaceIcon of={c} size={15} dark={dark} /><b>{!top ? nameOf(x.at.path) : c?.id === LOCAL || c?.cloud ? c.name : t('공유 폴더')}</b>{!(top && (c?.id === LOCAL || c?.cloud)) && <small>{c?.name}</small>}
              </button>
              {tabs.length > 1 && <button type="button" className="x" aria-label={t('탭 닫기')} onClick={() => closeTab(x.key)}><Icon name="close" size={12} /></button>}
            </div>
          ) })}
        </TabStrip>
        {connections.length > 0 && <button type="button" className="plain add" aria-label={t('새 탭')} data-tip={t('새 탭')} onClick={() => addTab()}><Icon name="plus" size={14} /></button>}
      </header>
      <div className="address">
        <IconButton className="fold" icon="sidebar" label={settings.leftPane ? t('사이드바 접기') : t('사이드바 펼치기')} tip={`${settings.leftPane ? t('사이드바 접기') : t('사이드바 펼치기')} (${K('Ctrl+B', '⌘B')})`} aria-pressed={settings.leftPane} onClick={() => setSettings({ leftPane: !settings.leftPane })} />
        {([[t('뒤로'), 'back', tab.back.length > 0, goBack, K('Alt+←', '⌘[')], [t('앞으로'), 'forward', tab.next.length > 0, goNext, K('Alt+→', '⌘]')], [t('위로'), 'up', path !== '/', goUp, K('Alt+↑', '⌘↑')]] as [string, IconName, boolean, () => void, string][]).map(([label, icon, on, run, keys]) => (
          <IconButton key={label} icon={icon} label={label} tip={`${label} (${keys})`} disabled={!on} onClick={run} />
        ))}
        <IconButton className={`reload ${turning}`} icon={turning === 'done' ? 'check' : 'refresh'} label={t('새로 고침')} tip={turning === 'busy' ? t('새로 고치는 중입니다') : `${t('새로 고침')} (F5)`} aria-busy={turning === 'busy'} disabled={!online} onClick={reload} />
        <IconButton className="starlist" icon="starred" label={t('즐겨찾기 목록')} tip={t('즐겨찾기 목록. 항목을 우클릭하면 순서를 바꾸거나 제거합니다')} aria-haspopup="menu" aria-expanded={menu?.label === t('즐겨찾기 목록')} onPointerDown={() => { menuWasOpen.current = !!menu }} onClick={openFavorites}><Icon name="chevron" size={10} /></IconButton>
        <nav className="crumbs" aria-label={t('현재 위치')}>
          {connection && <button type="button" onClick={() => go({ conn, path: '/' })}><PlaceIcon of={connection} size={16} dark={dark} />{connection.name}</button>}
          {crumbs.map((c, i) => <span key={i} className="crumb" style={{ display: 'contents' }}><span aria-hidden="true" className="sub">›</span><button type="button" onClick={() => go({ conn, path: `/${crumbs.slice(0, i + 1).join('/')}` })}><span className="clip">{c}</span></button></span>)}
        {connection && path !== '/' && <button type="button" className="plain copypath star" aria-pressed={favorite(tab.at) >= 0} aria-label={t('즐겨찾기')} data-tip={favorite(tab.at) < 0 ? t('즐겨찾기에 추가') : t('즐겨찾기에서 제거')} onClick={() => star(tab.at)}><Icon name={favorite(tab.at) < 0 ? 'star' : 'starred'} size={17} /></button>}
        {connection && path !== '/' && <button type="button" className="plain copypath" aria-label={t('경로 복사')} data-tip={t('경로 복사')} onClick={() => copyPath()}><Icon name="link" size={16} /></button>}
        </nav>
        <form role="search" className={`search${building.length ? ' busy' : ''}`} onSubmit={(e) => { e.preventDefault(); if (searchIn !== 'folder') setQuery(filter.trim()) }}>
          <button type="submit" className="go" aria-label={t('검색 실행')} data-tip={searchIn === 'folder' ? t('이 폴더는 치는 대로 거릅니다') : t('찾기 (Enter)')}><Icon name="search" size={17} /></button>
          <input type="search" aria-label={t('찾기')} placeholder={searchIn === 'folder' ? t('현재 폴더에서 찾기') : searchIn === 'nas' ? t('{0}에서 찾기 (Enter)', connection?.name ?? 'NAS') : t('모든 NAS에서 찾기 (Enter)')} value={filter}
            onChange={(e) => { setFilter(e.target.value); setCursor(-1); if (!e.target.value.trim()) setQuery('') }}
            onKeyDown={(e) => { if (e.key === 'Escape' && filter) { e.preventDefault(); e.stopPropagation(); setFilter(''); setQuery('') } }} />
          {building.length > 0 && <span className="indexing" role="status" aria-label={t('색인 만드는 중')} data-tip={building.map((c) => t('{0}의 색인을 만드는 중입니다 ({1}개)', c.name, count(c.index.count))).join('\n')}><Icon name="update" size={16} /></span>}
          <select aria-label={t('찾을 범위')} data-tip={t('찾을 범위')} value={settings.searchIn} onChange={(e) => setSettings({ searchIn: e.target.value as Settings['searchIn'] })}><option value="folder">{t('이 폴더')}</option><option value="nas">{t('이 NAS')}</option><option value="all">{t('모든 NAS')}</option></select></form>
        <UpdateButton update={update} />
        <IconButton icon="tools" label={t('도구')} aria-haspopup="menu" aria-expanded={menu?.label === t('도구')} onPointerDown={() => { menuWasOpen.current = !!menu }} onClick={openTools} />
        <IconButton icon="help" label={t('도움말')} tip={`${t('도움말')} (F1)`} onClick={() => setHelpOpen(true)} />
        <IconButton icon="settings" label={t('설정')} onClick={() => setSettingsOpen(true)} />
      </div>
      <div className="body" ref={body} style={{ '--info': `${settings.infoWidth}px` } as CSSProperties}>
        <Sidebar folded={!settings.leftPane} connections={places} place={tab.at} version={version} dark={dark} follow={settings.treeFollow} showHidden={settings.showHidden} go={(at) => goNas(at.conn, at.path)} onNas={(id) => goNas(id)} onMenu={nasMenu} onAdd={() => openConnect()} drop={dropTo} over={over} />
        <main ref={main} className={split ? 'split' : undefined} tabIndex={-1} onContextMenu={blankMenu} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('button')) { /* 끌 수 있는 줄에서 막으면 끌기가 시작되지 않는다 */ if (!(e.target as HTMLElement).closest('[draggable=true]')) e.preventDefault(); main.current!.focus() } }}
          {...dropTo({ conn, path })}>
          <div className="commands">
            {commands.map(([label, icon, on, run, tip]) => <button key={label} type="button" className="plain" aria-label={label} data-tip={tip} disabled={!on} onClick={run}><Icon name={icon} size={17} /><span>{label}</span></button>)}
            <div className="right">
              {([[t('숨김 항목 표시'), settings.showHidden ? 'eye' : 'hidden', settings.showHidden, () => setSettings({ showHidden: !settings.showHidden }), t('점(.)으로 시작하는 이름과 @eaDir, #snapshot')],
                [t('파일 확장명 표시'), 'ext', settings.showExt, () => setSettings({ showExt: !settings.showExt }), ''],
                [t('두 칸으로 보기'), 'split', split, toggleSplit, t('왼쪽과 오른쪽 칸에 다른 드라이브를 나란히 봅니다')],
                [t('미리보기 패널 표시'), 'panel', pane, () => (roomy ? setSettings({ infoPane: !settings.infoPane }) : setForced(!forced)), t('고른 파일의 미리보기와 정보가 오른쪽에 나옵니다')]] as [string, IconName, boolean, () => void, string][]).map(([label, icon, on, run, more]) => (
                <IconButton key={label} className="toggle" icon={icon} size={17} label={label} tip={`${label}: ${on ? t('켜짐') : t('꺼짐')}${more ? `\n${more}` : ''}`} aria-pressed={on} onClick={run} />
              ))}
              <Segmented label={t('보기 방식')} value={settings.view} onChange={(view) => setSettings({ view })} options={[
                { value: 'list', label: t('자세히'), icon: 'compact', tip: `${t('자세히')}\n${t('이름, 날짜, 종류, 크기를 목록으로 봅니다')}` }, { value: 'tile', label: t('타일'), icon: 'tiles', tip: `${t('타일')}\n${t('큰 아이콘으로 봅니다')}` },
              ]} />
            </div>
          </div>
          {split ? <div className="panes">{paneOf(panes[0], 0)}<SplitGrip ratio={settings.splitRatio} onChange={(r) => setSettings({ splitRatio: r })} />{paneOf(panes[1], 1)}</div> : paneOf(panes[0], 0)}
        </main>
        {pane && <Grip body={body} width={settings.infoWidth} onChange={(w) => setSettings({ infoWidth: w })} />}
        {pane && <aside className="info" aria-label={t('선택한 항목 정보')}>
          {sel && !sel.isDir ? <FileInfo key={fileUrl(conn, sel.path, sel.mtime)} conn={conn} item={sel} path={path} relative={settings.relativeDate} onArchive={() => act.archive(sel)} /> : <>
            {sel ? <FileIcon name={sel.name} isDir size={84} /> : picked.length ? <FileIcon name="" isDir={false} size={84} /> : path !== '/' ? <FileIcon name="" isDir size={84} /> : <PlaceIcon of={connection} size={72} dark={dark} />}
            <h2>{sel ? sel.name : picked.length ? t('{0}개 선택', picked.length) : path !== '/' ? nameOf(path) : (connection?.name ?? '')}</h2>
            <dl>
              {sel ? <><dt>{t('종류')}</dt><dd>{kind(sel)}</dd><dt>{t('수정일')}</dt><dd>{date(sel.mtime, settings.relativeDate)}</dd></>
                : picked.length ? <><dt>{t('파일 합계')}</dt><dd>{size(total)}</dd></>
                : path === '/' && connection && !isLocal ? <><dt>{connection.cloud ? t('서비스') : t('주소')}</dt><dd>{placeAddress(connection)}</dd><dt>{t('계정')}</dt><dd>{connection.account}</dd></> : null}
              {path !== '/' && <><dt>{t('위치')}</dt><dd>{sel || picked.length ? path : parentOf(path)}</dd></>}
            </dl>
            {!sel && !picked.length && connection && <Room conn={conn} scope={connection.cloud ? '/' : path.split('/').slice(0, 2).join('/') || '/'} busy={running.length} />}
          </>}
        </aside>}
      </div>
      <footer>
        <span className="count" role="status">{searching ? t('{0}개 찾음', count(foundCount)) : ready ? t('{0}개 항목{1}', count(items.length), picked.length ? t(', {0}개 선택', count(picked.length)) : '') : ''}{!searching && stale && !fresh && <span className="sub stale">{t('지난번 목록입니다. 새로 읽는 중')}</span>}</span>
        <div className="jobs">{running.slice(0, 2).map((j) => <JobLine key={j.id} job={j} connections={places} />)}</div>
        <button type="button" aria-expanded={panel} data-tip={t('업로드, 다운로드, 복사의 진행 상황을 봅니다')} onClick={() => setPanel(!panel)}><Icon name="download" size={15} />{t('전송 목록{0}{1}', running.length ? ` ${running.length}` : '', failed ? t(', 실패 {0}', failed) : '')}</button>
      </footer>
      {panel && <Transfers jobs={jobs} connections={places} attempt={attempt} onClose={() => setPanel(false)} />}
      {menu && <PopupMenu key={`${menu.x},${menu.y}`} {...menu} onClose={() => { setMenu(undefined); main.current?.focus() }} />}
      {viewing && <Viewer {...viewing} local={viewing.conn === LOCAL} onMove={(item) => setViewing({ ...viewing, item })} onClose={() => { setViewing(undefined); main.current?.focus() }} onDownload={(i) => { setViewing(undefined); act.download([i], viewing.conn) }} onOutside={(i) => { setViewing(undefined); act.outside(i, viewing.conn) }} />}
      {settingsOpen && <SettingsPage state={state} dark={dark} set={setSettings} attempt={attempt} notify={notify} onAdd={() => openConnect()} onEdit={openConnect} onRemove={removeNas} onClose={() => setSettingsOpen(false)} />}
      {helpOpen && <HelpPage start={helpAt} onLink={() => attempt(() => nas.openLink('wiki'))} onClose={() => { setHelpOpen(false); setHelpAt('start'); if (!dialog) main.current?.focus() }} />}
      {tool && <ToolsPage page={tool} connections={connections} settings={settings} dark={dark} onPage={setTool} onClose={() => { setTool(undefined); if (!dialog) main.current?.focus() }}
        onPlace={(i) => { setTool(undefined); placeOf(i) }} onBuild={(id) => attempt(() => nas.buildIndex(id))} onRemove={removeFound} />}
      {dialog}
      <Tooltips />
      {notice && <Notice key={notice.id} kind={notice.kind} text={notice.text} closeLabel={t('알림 닫기')} onClose={() => setNotice(undefined)} />}
    </div>
  )
}

/** 탭의 글자를 줄이지 않는다. 다 들어가지 않으면 옆으로 넘긴다 */
function TabStrip({ watch, children }: { watch: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState('')
  const look = () => {
    const e = ref.current!
    setMore(`${e.scrollLeft > 1 ? 'l' : ''}${e.scrollLeft + e.clientWidth < e.scrollWidth - 1 ? 'r' : ''}`)
  }
  useEffect(() => {
    const o = new ResizeObserver(look)
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  // 화살표가 나타나 자리가 줄어든 뒤에도 지금 탭이 다 보이게 한다
  useEffect(() => { ref.current!.querySelector('.tab.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); look() }, [watch, !!more])
  const turn = (d: number) => ref.current!.scrollBy({ left: d * ref.current!.clientWidth * 0.7, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  const arrow = (d: -1 | 1) => more && <button type="button" className={`plain turn${d < 0 ? ' before' : ''}`} disabled={!more.includes(d < 0 ? 'l' : 'r')} aria-label={d < 0 ? t('앞쪽 탭 보기') : t('뒤쪽 탭 보기')} data-tip={d < 0 ? t('앞쪽 탭 보기') : t('뒤쪽 탭 보기')} onClick={() => turn(d)}><Icon name="chevron" size={13} /></button>
  return <>{arrow(-1)}<div className="tabs" ref={ref} onScroll={look} onWheel={(e) => { if (!e.deltaX) ref.current!.scrollLeft += e.deltaY }}>{children}</div>{arrow(1)}</>
}

/** 정보 창의 왼쪽 가장자리. 끌거나 화살표 키로 너비를 바꾸고, 두 번 누르면 처음 너비로 돌아간다 */
function Grip({ body, width, onChange }: { body: RefObject<HTMLDivElement | null>; width: number; onChange: (w: number) => void }) {
  const now = useRef(width)
  now.current = width
  const limit = (w: number) => Math.round(Math.max(180, Math.min(w, innerWidth - 232 - 380)))
  const at = (e: PointerEvent) => { now.current = limit(innerWidth - e.clientX); body.current!.style.setProperty('--info', `${now.current}px`) }
  return (
    <div className="grip" role="separator" aria-orientation="vertical" aria-label={t('정보 창 너비')} data-tip={t('끌어서 너비를 바꿉니다. 두 번 누르면 처음 너비로 돌아갑니다')} aria-valuenow={width} aria-valuemin={180} aria-valuemax={900} tabIndex={0}
      onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId) } }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e) }}
      onLostPointerCapture={() => { if (now.current !== width) onChange(now.current) }} onDoubleClick={() => onChange(232)}
      onKeyDown={(e) => { const d = { ArrowLeft: 20, ArrowRight: -20 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); onChange(limit(width + d)) } }} />
  )
}

/** 두 칸 사이의 경계. 끌거나 화살표 키로 왼쪽 칸의 너비를 바꾸고, 두 번 누르면 반으로 나눈다 */
function SplitGrip({ ratio, onChange }: { ratio: number; onChange: (r: number) => void }) {
  const now = useRef(ratio)
  now.current = ratio
  const limit = (r: number) => Math.round(Math.max(20, Math.min(80, r)))
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.parentElement!
    const r = box.getBoundingClientRect()
    now.current = limit(((e.clientX - r.left) / r.width) * 100)
    ;(box.firstElementChild as HTMLElement).style.flexBasis = `${now.current}%`
  }
  return (
    <div className="grip" role="separator" aria-orientation="vertical" aria-label={t('두 칸의 너비')} data-tip={t('끌어서 너비를 바꿉니다. 두 번 누르면 반으로 나눕니다')} aria-valuenow={ratio} aria-valuemin={20} aria-valuemax={80} tabIndex={0}
      onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId) } }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e) }}
      onLostPointerCapture={() => { if (now.current !== ratio) onChange(now.current) }} onDoubleClick={() => onChange(50)}
      onKeyDown={(e) => { const d = { ArrowLeft: -5, ArrowRight: 5 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); onChange(limit(ratio + d)) } }} />
  )
}

function JobLine({ job: j, connections }: { job: JobView; connections: ConnectionView[] }) {
  const pct = percent(j)
  const where = connections.find((c) => c.id === j.connection)?.name ?? ''
  return (
    <div className="job">
      <div><span className="clip" data-tip={j.title}>{j.title}</span><span>{where} {t(KIND[j.kind][0])} {j.status === 'queued' ? t('대기 중') : `${pct}%`}</span></div>
      {j.status === 'running' && <progress aria-label={t('{0} 진행률', j.title)} value={j.total > 0 ? j.done : undefined} max={j.total || 1} />}
    </div>
  )
}
