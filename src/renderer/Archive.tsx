// 압축 파일 안의 목록. 정보 창에는 요약을, 두 번 클릭하면 폴더를 오가며 보는 창을 연다
import { useEffect, useMemo, useState } from 'react'
import type { ArchiveEntry, ArchiveList, FileItem } from '../shared/api.ts'
import { t } from '../shared/i18n.ts'
import { date, size } from './format.ts'
import { FileIcon, Icon } from './icons.tsx'
import { count, Dialog, IconButton } from './ui.tsx'

/** 폴더마다 바로 아래 항목. 목록에 따로 적히지 않은 폴더도 만든다 */
export function folders(entries: ArchiveEntry[]): Map<string, ArchiveEntry[]> {
  const out = new Map<string, Map<string, ArchiveEntry>>([['', new Map()]])
  const parent = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
  const put = (e: ArchiveEntry) => {
    const up = parent(e.path)
    if (!out.has(up)) put({ path: up, isDir: true, size: 0, packed: 0, mtime: 0 })
    const m = out.get(up)!
    // 목록에 따로 적힌 폴더가 나중에 나오면 만들어 둔 것을 바꾼다
    const old = m.get(e.path)
    if (!old || (old.isDir && !old.mtime)) m.set(e.path, e)
    if (e.isDir && !out.has(e.path)) out.set(e.path, new Map())
  }
  for (const e of entries) put(e)
  const by = new Intl.Collator('ko', { numeric: true })
  return new Map([...out].map(([k, m]) => [k, [...m.values()].sort((a, b) => Number(b.isDir) - Number(a.isDir) || by.compare(a.path, b.path))]))
}
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1)

export function summary(l: ArchiveList): { files: number; dirs: number; size: number; locked: boolean } {
  const files = l.entries.filter((e) => !e.isDir)
  const dirs = folders(l.entries).size - 1
  return { files: files.length, dirs, size: files.reduce((n, e) => n + e.size, 0), locked: files.some((e) => e.locked) }
}

/** 정보 창의 요약. 맨 위 항목을 몇 개 보여 준다 */
export function ArchiveFacts({ list, onOpen }: { list: ArchiveList; onOpen: () => void }) {
  if (list.note) return <p className="sub" role="status">{list.note}</p>
  const s = summary(list)
  const top = folders(list.entries).get('') ?? []
  return (
    <div className="archive">
      <dl>
        <dt>{t('압축 형식')}</dt><dd>{list.format}</dd>
        <dt>{t('들어 있는 것')}</dt><dd>{t('파일 {0}개, 폴더 {1}개', count(s.files), count(s.dirs))}{list.more ? ` ${t('(일부)')}` : ''}</dd>
        <dt>{t('풀면')}</dt><dd>{size(s.size)}</dd>
        {s.locked && <><dt>{t('암호')}</dt><dd>{t('암호가 걸린 파일이 있습니다')}</dd></>}
      </dl>
      <ul className="inside" aria-label={t('압축 파일 안의 항목')}>
        {top.slice(0, 12).map((e) => <li key={e.path}><FileIcon name={e.path} isDir={e.isDir} size={16} /><span className="clip">{base(e.path)}</span>{!e.isDir && <small className="sub">{size(e.size)}</small>}</li>)}
      </ul>
      <button type="button" onClick={onOpen}><Icon name="archive" size={14} />{top.length > 12 ? t('모두 보기 ({0}개 더)', count(top.length - 12)) : t('자세히 보기')}</button>
    </div>
  )
}

/** 두 번 클릭하면 여는 창. 폴더를 오가며 본다 */
export function ArchiveDialog({ conn, item, relative, onDownload, onClose }: { conn: string; item: FileItem; relative: boolean; onDownload: () => void; onClose: () => void }) {
  const [list, setList] = useState<ArchiveList>()
  const [error, setError] = useState('')
  const [at, setAt] = useState('')
  useEffect(() => {
    let on = true
    window.nas.archive(conn, item.path, item.size).then((l) => on && setList(l), (e: Error) => on && setError(e.message))
    return () => void (on = false)
  }, [conn, item.path, item.size])
  const tree = useMemo(() => (list ? folders(list.entries) : undefined), [list])
  const here = tree?.get(at) ?? []
  const crumbs = at ? at.split('/') : []
  return (
    <Dialog label={t('{0} 안의 항목', item.name)} className="archive-view" onClose={onClose}>
      <header><h2 className="clip"><Icon name="archive" size={20} />{item.name}</h2><IconButton icon="close" label={t('닫기')} onClick={onClose} /></header>
      <nav className="crumbs" aria-label={t('압축 파일 안의 위치')}>
        <button type="button" onClick={() => setAt('')}>{item.name}</button>
        {crumbs.map((c, i) => <span key={i} style={{ display: 'contents' }}><span aria-hidden="true" className="sub">›</span><button type="button" onClick={() => setAt(crumbs.slice(0, i + 1).join('/'))}><span className="clip">{c}</span></button></span>)}
      </nav>
      <div className="scroll" role="grid" aria-label={t('압축 파일 안의 항목')}>
        {!list && !error && <p className="sub" role="status">{t('불러오는 중입니다')}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {list?.note && <p className="sub" role="status">{list.note}</p>}
        {at && <div role="row" tabIndex={0} className="entry" onDoubleClick={() => setAt(at.includes('/') ? at.slice(0, at.lastIndexOf('/')) : '')} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Backspace') setAt(at.includes('/') ? at.slice(0, at.lastIndexOf('/')) : '') }}><Icon name="up" size={16} /><span role="gridcell">..</span></div>}
        {here.map((e) => (
          <div key={e.path} role="row" tabIndex={0} className="entry" onDoubleClick={() => e.isDir && setAt(e.path)} onKeyDown={(k) => { if (k.key === 'Enter' && e.isDir) setAt(e.path) }}>
            <FileIcon name={e.path} isDir={e.isDir} size={18} />
            <span role="gridcell" className="clip">{base(e.path)}{e.locked && <Icon name="shield" size={13} />}</span>
            <small role="gridcell" className="sub">{e.isDir ? '' : size(e.size)}</small>
            <small role="gridcell" className="sub">{e.mtime ? date(e.mtime, relative) : ''}</small>
          </div>
        ))}
      </div>
      <footer>
        <span className="sub" role="status">{list && !list.note ? `${t('파일 {0}개, 폴더 {1}개', count(summary(list).files), count(summary(list).dirs))}, ${t('풀면 {0}', size(summary(list).size))}${list.more ? ` · ${t('항목이 많아 앞의 {0}개만 보여 줍니다', count(list.entries.length))}` : ''}` : ''}</span>
        <button type="button" onClick={onDownload}><Icon name="download" size={14} />{t('받기')}</button>
        <button type="button" className="primary" onClick={onClose}>{t('닫기')}</button>
      </footer>
    </Dialog>
  )
}
