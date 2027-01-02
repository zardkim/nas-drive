import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { LOCAL } from '../shared/api.ts'
import type { ConnectionStatus, ConnectionView, FileItem, Place } from '../shared/api.ts'
import { NAS_COLORS } from '../shared/themes.ts'
import { fullAddress } from '../shared/address.ts'
import { CLOUDS } from '../shared/cloud.ts'
import { isHidden, sorted } from './format.ts'
import { FileIcon, Icon, type IconName } from './icons.tsx'
import { t } from '../shared/i18n.ts'
import type { DropProps } from './ui.tsx'

export const STATUS = { connecting: '연결 중', connected: '연결됨', offline: '연결 끊김', login: '로그인 필요' }
const STATUS_ICON: Record<ConnectionStatus, IconName> = { connecting: 'update', connected: 'online', offline: 'offline', login: 'lock' }
const STATUS_TIP = { connecting: '연결하는 중입니다', connected: '온라인: NAS에 연결돼 있습니다', offline: '오프라인: NAS에 연결할 수 없습니다. 우클릭해 다시 연결하세요', login: '비밀번호나 OTP를 넣어야 합니다. 이름을 누르세요' }
const CLOUD_TIP = { ...STATUS_TIP, connected: '온라인: 클라우드에 연결돼 있습니다', offline: '오프라인: 클라우드에 연결할 수 없습니다. 우클릭해 다시 연결하세요', login: '브라우저에서 다시 로그인해야 합니다. 이름을 누르세요' }
export const Status = ({ status: s, cloud }: { status: ConnectionStatus; cloud?: boolean }) => <small className={`status ${s}`} data-tip={t((cloud ? CLOUD_TIP : STATUS_TIP)[s])}><Icon name={STATUS_ICON[s]} size={14} />{t(STATUS[s])}</small>
type Props = { folded?: boolean; connections: ConnectionView[]; place: Place; version: number; dark: boolean; follow: boolean; showHidden: boolean; go: (p: Place) => void; onNas: (id: string) => void; onMenu: (e: React.MouseEvent, c: ConnectionView) => void; onAdd: () => void; drop: (at: Place) => DropProps; over?: Place }

export const nasColor = (c: ConnectionView | undefined, dark: boolean) => NAS_COLORS[c?.color ?? 0]?.[dark ? 'dark' : 'light']

/** 탭의 배경에 섞을 NAS의 색. 내 컴퓨터는 색이 없다 */
export const tabTint = (c: ConnectionView | undefined, dark: boolean) => (c && c.id !== LOCAL ? { '--nas': nasColor(c, dark) } as CSSProperties : undefined)

/** 목록에 함께 보이는 내 컴퓨터 */
export const localView = (): ConnectionView => ({ id: LOCAL, name: t('내 컴퓨터'), protocol: 'https', host: '', port: 0, account: '', save: false, useOtp: false, remember: false, color: 0, status: 'connected', index: { state: 'none', count: 0, at: 0 } })
/** 정보 창과 설정에 보여 줄 주소. 클라우드는 서비스 이름 */
export const placeAddress = (c: ConnectionView) => (c.cloud ? CLOUDS[c.cloud].name : fullAddress(c))
// 클라우드는 각 서비스의 공식 로고로 보인다
const LOGOS = import.meta.glob<string>('./logos/*.svg', { eager: true, query: '?url', import: 'default' })
export const PlaceIcon = ({ of: c, size, dark }: { of: ConnectionView | undefined; size: number; dark: boolean }) => {
  if (c?.id === LOCAL) return <Icon name="computer" size={size} />
  const logo = c?.cloud && LOGOS[`./logos/${c.cloud}.svg`]
  if (logo) return <img className="logo" src={logo} alt="" width={size} height={size} draggable={false} />
  return <Icon name={c?.cloud ? 'cloud' : 'nas'} size={size} color={nasColor(c, dark)} />
}

export function Sidebar(p: Props) {
  // 앱을 시작할 때 이미 있던 NAS는 접어서 보여 준다. 쓰는 중에 추가한 NAS는 펼친다
  const [closed, setClosed] = useState(() => new Set([LOCAL, ...p.connections.map((c) => c.id)]))
  const start = useRef(`${p.place.conn}:${p.place.path}`)
  // 시작한 뒤에 목록에서 폴더로 들어가면 그 NAS를 펼친다 (트리 따라가기)
  useEffect(() => {
    if (`${p.place.conn}:${p.place.path}` === start.current) return
    start.current = ''
    if (p.follow && p.place.path !== '/') setClosed((s) => { const n = new Set(s); return n.delete(p.place.conn) ? n : s })
  }, [p.place.conn, p.place.path, p.follow])
  /** 보고 있는 NAS를 누르면 접고 펼친다. 다른 NAS를 누르면 그 탭으로 가면서 펼친다 */
  const click = (id: string) => {
    const other = id !== p.place.conn
    setClosed((s) => {
      const n = new Set(s)
      if (!n.delete(id) && !other) n.add(id)
      return n
    })
    if (other) p.onNas(id)
  }
  // 접으면 드라이브 아이콘만 세로로 둔다. 누르면 그 드라이브로 간다
  if (p.folded) return (
    <aside className="side folded" aria-label={t('NAS 목록')}>
      {p.connections.map((c) => (
        <div key={c.id} className={`node nas${c.status === 'connected' ? '' : ' off'}${p.place.conn === c.id ? ' on' : ''}${p.over?.conn === c.id && p.over.path === '/' ? ' over' : ''}`} onContextMenu={(e) => p.onMenu(e, c)} {...(c.status === 'connected' ? p.drop({ conn: c.id, path: '/' }) : {})}>
          <button type="button" className="go" aria-label={c.name} data-tip={c.id === LOCAL ? c.name : `${c.name}\n${t(STATUS[c.status])}`} onClick={() => p.onNas(c.id)}><PlaceIcon of={c} size={22} dark={p.dark} /></button>
        </div>
      ))}
      <button type="button" className="new" aria-label={t('드라이브 추가')} data-tip={t('Synology NAS나 클라우드를 목록에 추가합니다')} onClick={p.onAdd}><Icon name="plus" size={16} /></button>
    </aside>
  )
  return (
    <aside className="side" aria-label={t('NAS 목록')}>
      {p.connections.map((c) => {
        const on = c.status === 'connected'
        const open = on && !closed.has(c.id)
        return (
          <div key={c.id} className={c.id === LOCAL ? 'local' : undefined}>
            <div className={`node nas${on ? '' : ' off'}${p.place.conn === c.id && (p.place.path === '/' || !open) ? ' on' : ''}`} onContextMenu={(e) => p.onMenu(e, c)}>
              <button type="button" className={`go${open ? ' down' : ''}`} aria-expanded={on ? open : undefined} data-tip={c.id === LOCAL ? t('이 컴퓨터의 드라이브와 폴더') : `${c.name}\n${c.cloud ? `${CLOUDS[c.cloud].name}, ${c.account}` : c.host}`} onClick={() => click(c.id)}>
                {on && <Icon name="chevron" size={12} />}<PlaceIcon of={c} size={20} dark={p.dark} /><span className="clip">{c.name}</span>
              </button>
              {c.id !== LOCAL && <Status status={c.status} cloud={!!c.cloud} />}
            </div>
            {on && <div hidden={!open}><Branch {...p} conn={c.id} path="/" depth={0} /></div>}
          </div>
        )
      })}
      <button type="button" className="new" data-tip={t('Synology NAS나 클라우드를 목록에 추가합니다')} onClick={p.onAdd}><Icon name="plus" size={15} />{t('드라이브 추가')}</button>
    </aside>
  )
}

function Branch(p: Props & { conn: string; path: string; depth: number }) {
  const [dirs, setDirs] = useState<FileItem[]>([])
  const { conn, path, version } = p
  useEffect(() => {
    let on = true
    let got = false
    const show = (l: FileItem[]) => setDirs(sorted(l.filter((i) => i.isDir), 'name', false))
    // 지난번에 읽은 폴더를 먼저 보여 주고, NAS의 답이 오면 바꾼다
    void window.nas.cached(conn, path).then((l) => { if (on && !got && l) show(l) }, () => {})
    // 실패는 가운데 목록에서 알려 준다
    window.nas.list(conn, path).then((l) => { if (on) { got = true; show(l) } }, () => {})
    return () => void (on = false)
  }, [conn, path, version])
  return dirs.filter((d) => p.showHidden || !isHidden(d.name)).map((d) => <Folder key={d.path} {...p} item={d} />)
}

function Folder(p: Props & { conn: string; item: FileItem; depth: number }) {
  const here = p.place.conn === p.conn && p.place.path === p.item.path
  const inside = p.place.conn === p.conn && p.place.path.startsWith(`${p.item.path}/`)
  const [open, setOpen] = useState(inside && p.follow)
  useEffect(() => { if (inside && p.follow) setOpen(true) }, [inside, p.follow])
  return (
    <>
      <div className={`node${here ? ' on' : ''}${p.over?.conn === p.conn && p.over.path === p.item.path ? ' over' : ''}`} {...p.drop({ conn: p.conn, path: p.item.path })} style={{ paddingLeft: 8 + Math.min(p.depth, 8) * 14 }}>
        <button type="button" className={`open${open ? ' down' : ''}`} aria-expanded={open} aria-label={`${p.item.name} ${open ? t('접기') : t('펼치기')}`} onClick={() => setOpen(!open)}><Icon name="chevron" size={12} /></button>
        <button type="button" className="go" data-tip={p.item.name} onClick={() => p.go({ conn: p.conn, path: p.item.path })}><FileIcon name="" isDir size={17} /><span className="clip">{p.item.name}</span></button>
      </div>
      {open && <Branch {...p} path={p.item.path} depth={p.depth + 1} />}
    </>
  )
}
