import { useEffect, useState, type CSSProperties } from 'react'
import { LOCAL } from '../shared/api.ts'
import type { ConnectionStatus, ConnectionView, FileItem } from '../shared/api.ts'
import { NAS_COLORS } from '../shared/themes.ts'
import { isHidden, nameOf, sorted } from './format.ts'
import { FileIcon, Icon, type IconName } from './icons.tsx'
import { t } from '../shared/i18n.ts'

export const STATUS = { connecting: '연결 중', connected: '연결됨', offline: '연결 끊김', login: '로그인 필요' }
const STATUS_ICON: Record<ConnectionStatus, IconName> = { connecting: 'update', connected: 'online', offline: 'offline', login: 'lock' }
export const Status = ({ status: s }: { status: ConnectionStatus }) => <small className={`status ${s}`}><Icon name={STATUS_ICON[s]} size={14} />{t(STATUS[s])}</small>
type Place = { conn: string; path: string }
type Props = { connections: ConnectionView[]; place: Place; version: number; dark: boolean; follow: boolean; favorites: Place[]; onFavorite: (e: React.MouseEvent, index: number) => void; showHidden: boolean; go: (p: Place) => void; onNas: (id: string) => void; onMenu: (e: React.MouseEvent, c: ConnectionView) => void; onAdd: () => void }

export const nasColor = (c: ConnectionView | undefined, dark: boolean) => NAS_COLORS[c?.color ?? 0]?.[dark ? 'dark' : 'light']

/** 탭의 배경에 섞을 NAS의 색. 내 컴퓨터는 색이 없다 */
export const tabTint = (c: ConnectionView | undefined, dark: boolean) => (c && c.id !== LOCAL ? { '--nas': nasColor(c, dark) } as CSSProperties : undefined)

/** 목록에 함께 보이는 내 컴퓨터 */
export const localView = (): ConnectionView => ({ id: LOCAL, name: t('내 컴퓨터'), protocol: 'https', host: '', port: 0, account: '', save: false, useOtp: false, remember: false, color: 0, status: 'connected', index: { state: 'none', count: 0, at: 0 } })
export const PlaceIcon = ({ of: c, size, dark }: { of: ConnectionView | undefined; size: number; dark: boolean }) => c?.id === LOCAL ? <Icon name="computer" size={size} /> : <Icon name="nas" size={size} color={nasColor(c, dark)} />

export function Sidebar(p: Props) {
  const [closed, setClosed] = useState(new Set<string>([LOCAL]))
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
  const [folded, setFolded] = useState(false)
  return (
    <aside className="side" aria-label={t('NAS 목록')}>
      {p.favorites.length > 0 && <section className="favorites" aria-label={t('즐겨찾기')}>
        <div className="node nas"><button type="button" className={`go${folded ? '' : ' down'}`} aria-expanded={!folded} onClick={() => setFolded(!folded)}><Icon name="chevron" size={12} /><Icon name="starred" size={19} /><span className="clip">{t('즐겨찾기')}</span></button></div>
        {!folded && p.favorites.map((f, i) => { const c = p.connections.find((x) => x.id === f.conn); return c && (
          <div key={`${f.conn}:${f.path}`} className="node" onContextMenu={(e) => p.onFavorite(e, i)}>
            <button type="button" className="go" title={`${c.name}: ${f.path}`} onClick={() => p.go(f)}><FileIcon name="" isDir size={17} /><span className="clip">{nameOf(f.path)}</span><small className="clip">{c.name}</small></button>
          </div>
        ) })}
      </section>}
      {p.connections.map((c) => {
        const on = c.status === 'connected'
        const open = on && !closed.has(c.id)
        return (
          <div key={c.id} className={c.id === LOCAL ? 'local' : undefined}>
            <div className={`node nas${on ? '' : ' off'}${p.place.conn === c.id && (p.place.path === '/' || !open) ? ' on' : ''}`} onContextMenu={(e) => p.onMenu(e, c)}>
              <button type="button" className={`go${open ? ' down' : ''}`} aria-expanded={on ? open : undefined} onClick={() => click(c.id)}>
                {on && <Icon name="chevron" size={12} />}<PlaceIcon of={c} size={20} dark={p.dark} /><span className="clip">{c.name}</span>
              </button>
              {c.id !== LOCAL && <Status status={c.status} />}
            </div>
            {on && <div hidden={!open}><Branch {...p} conn={c.id} path="/" depth={0} /></div>}
          </div>
        )
      })}
      <button type="button" className="new" onClick={p.onAdd}><Icon name="plus" size={15} />{t('NAS 추가')}</button>
    </aside>
  )
}

function Branch(p: Props & { conn: string; path: string; depth: number }) {
  const [dirs, setDirs] = useState<FileItem[]>([])
  const { conn, path, version } = p
  useEffect(() => {
    let on = true
    // 실패는 가운데 목록에서 알려 준다
    window.nas.list(conn, path).then((l) => on && setDirs(sorted(l.filter((i) => i.isDir), 'name', false)), () => {})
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
      <div className={`node${here ? ' on' : ''}`} style={{ paddingLeft: 8 + Math.min(p.depth, 8) * 14 }}>
        <button type="button" className={`open${open ? ' down' : ''}`} aria-expanded={open} aria-label={`${p.item.name} ${open ? t('접기') : t('펼치기')}`} onClick={() => setOpen(!open)}><Icon name="chevron" size={12} /></button>
        <button type="button" className="go" title={p.item.name} onClick={() => p.go({ conn: p.conn, path: p.item.path })}><FileIcon name="" isDir size={17} /><span className="clip">{p.item.name}</span></button>
      </div>
      {open && <Branch {...p} path={p.item.path} depth={p.depth + 1} />}
    </>
  )
}
