import { useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { ConnectionView, Found, Settings } from '../shared/api.ts'
import { date, parentOf, shownName, size } from './format.ts'
import { FileIcon, Icon } from './icons.tsx'
import { nasColor } from './Sidebar.tsx'
import { count, Empty } from './ui.tsx'
import { t } from '../shared/i18n.ts'

type Props = {
  query: string; scope: ConnectionView[]; single?: string; settings: Settings; dark: boolean
  onFound: (n: number) => void; onOpen: (i: Found, all: Found[]) => void; onPlace: (i: Found) => void; onMenu: (e: MouseEvent, i: Found, all: Found[]) => void; onBuild: (id: string) => void
}
/** 색인에서 찾은 결과. 색인이 늘어나면 결과도 따라 바뀐다 */
export function Results({ query, scope, single, settings, dark, onFound, onOpen, onPlace, onMenu, onBuild }: Props) {
  const [found, setFound] = useState<{ items: Found[]; more: boolean; error?: string }>()
  const [picked, setPicked] = useState('')
  // 색인을 만드는 동안 늘어날 때마다 다시 찾으면 느려진다. 다 만들었을 때만 다시 찾는다
  const version = scope.map((c) => `${c.id}${c.index.state}${c.index.at}`).join()
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    let on = true
    setBusy(true)
    void window.nas.search(query, single).then((r) => { if (on) { setFound(r); onFound(r.items.length) } }, (e: Error) => on && setFound({ items: [], more: false, error: e.message })).finally(() => on && setBusy(false))
    return () => void (on = false)
  }, [query, single, version, settings.showHidden, onFound])
  const items = found?.items ?? []
  const open = settings.openWith === 'single' ? 'onClick' : 'onDoubleClick'
  const id = (i: Found) => `${i.conn}${i.path}`
  return (
    <>
      {scope.map((c) => c.index.state === 'building' ? <p key={c.id} className="tip" role="status">{t('{0}의 색인을 만드는 중입니다 ({1}개). 지금까지 모은 것에서 찾습니다', c.name, count(c.index.count))}</p>
        : c.index.state === 'none' ? <p key={c.id} className="tip">{t('{0}은(는) 아직 색인이 없습니다{1}', c.name, c.index.error ? `: ${c.index.error}` : '')}<button type="button" disabled={c.status !== 'connected'} onClick={() => onBuild(c.id)}>{t('색인 만들기')}</button></p> : null)}
      {busy && found && <p className="tip" role="status">{t('찾는 중입니다')}</p>}
      {found?.more && <p className="tip">{t('결과가 많아 {0}개만 보여 줍니다. 단어를 더 입력해 좁혀 보세요', items.length)}</p>}
      {busy && !found ? <Empty text={t('찾는 중입니다')} /> : found && !items.length ? <Empty text={found.error ?? t('\'{0}\'이(가) 들어간 이름이 없습니다', query.trim())} /> : (
        <div className="scroll results" role="grid" aria-label={t('검색 결과')}>
          {items.map((i) => {
            const c = scope.find((x) => x.id === i.conn)
            return (
              <div key={id(i)} role="row" tabIndex={0} aria-selected={picked === id(i)} className={`found${picked === id(i) ? ' sel' : ''}`} data-tip={i.path}
                onMouseDown={() => setPicked(id(i))} {...{ [open]: () => onOpen(i, items) }} onContextMenu={(e) => { setPicked(id(i)); onMenu(e, i, items) }}
                onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.stopPropagation(); onOpen(i, items) } }}>
                <FileIcon name={i.name} isDir={i.isDir} size={26} />
                <div role="gridcell" className="what"><div className="clip">{shownName(i, settings.showExt)}</div><small><Icon name="nas" size={13} color={picked === id(i) ? undefined : nasColor(c, dark)} /><span className="clip">{c?.name} {parentOf(i.path)}</span></small></div>
                <small role="gridcell" className="more">{date(i.mtime, settings.relativeDate)}<br />{i.isDir ? t('폴더') : size(i.size)}</small>
                <button type="button" aria-label={t('{0} 위치 열기', i.name)} onClick={(e) => { e.stopPropagation(); onPlace(i) }} onDoubleClick={(e) => e.stopPropagation()}><Icon name="folder" size={15} />{t('위치 열기')}</button>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
