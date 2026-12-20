import { useEffect, useState } from 'react'
import type { ConnectionView, FileItem } from '../shared/api.ts'
import { sorted } from './format.ts'
import { FileIcon, Icon } from './icons.tsx'

export const STATUS = { connecting: '연결 중', connected: '연결됨', offline: '연결 끊김', login: '로그인 필요' }
type Place = { conn: string; path: string }
type Props = { connections: ConnectionView[]; place: Place; version: number; go: (p: Place) => void; onMenu: (e: React.MouseEvent, c: ConnectionView) => void; onAdd: () => void }

export function Sidebar(p: Props) {
  return (
    <aside className="side" aria-label="NAS 목록">
      {p.connections.map((c) => (
        <div key={c.id}>
          <div className={`node nas${c.status === 'connected' ? '' : ' off'}${p.place.conn === c.id && p.place.path === '/' ? ' on' : ''}`} onContextMenu={(e) => p.onMenu(e, c)}>
            <button type="button" className="go" onClick={() => p.go({ conn: c.id, path: '/' })}><Icon name="nas" /><span className="clip">{c.name}</span></button>
            <small>{STATUS[c.status]}</small>
          </div>
          {c.status === 'connected' && <Branch {...p} conn={c.id} path="/" depth={0} />}
        </div>
      ))}
      <button type="button" className="new" onClick={p.onAdd}><Icon name="plus" size={15} />NAS 추가</button>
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
  return dirs.map((d) => <Folder key={d.path} {...p} item={d} />)
}

function Folder(p: Props & { conn: string; item: FileItem; depth: number }) {
  const here = p.place.conn === p.conn && p.place.path === p.item.path
  const inside = p.place.conn === p.conn && p.place.path.startsWith(`${p.item.path}/`)
  const [open, setOpen] = useState(inside)
  useEffect(() => { if (inside) setOpen(true) }, [inside])
  return (
    <>
      <div className={`node${here ? ' on' : ''}`} style={{ paddingLeft: 8 + Math.min(p.depth, 8) * 14 }}>
        <button type="button" className={`open${open ? ' down' : ''}`} aria-expanded={open} aria-label={`${p.item.name} ${open ? '접기' : '펼치기'}`} onClick={() => setOpen(!open)}><Icon name="chevron" size={12} /></button>
        <button type="button" className="go" title={p.item.name} onClick={() => p.go({ conn: p.conn, path: p.item.path })}><FileIcon name="" isDir size={17} /><span className="clip">{p.item.name}</span></button>
      </div>
      {open && <Branch {...p} path={p.item.path} depth={p.depth + 1} />}
    </>
  )
}
