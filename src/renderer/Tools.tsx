// 도구 창. 왼쪽에서 도구를 고른다. 지금은 중복 파일 찾기만 있다
import { useEffect, useState } from 'react'
import type { ConnectionView, DupQuery, Duplicates, Found, SavedDup, Settings } from '../shared/api.ts'
import { t } from '../shared/i18n.ts'
import { date, parentOf, shownName, size } from './format.ts'
import { FileIcon, Icon, type IconName } from './icons.tsx'
import { nasColor } from './Sidebar.tsx'
import { count, PagesDialog, Row } from './ui.tsx'

export type Tool = 'duplicates'
const TOOLS: Record<Tool, { label: () => string; icon: IconName }> = {
  duplicates: { label: () => t('중복 파일 찾기'), icon: 'copy' },
}
export const toolList = () => (Object.keys(TOOLS) as Tool[]).map((k) => ({ key: k, label: TOOLS[k].label(), icon: TOOLS[k].icon }))

type Props = {
  page: Tool; connections: ConnectionView[]; settings: Settings; dark: boolean
  onPage: (p: Tool) => void; onClose: () => void
  onPlace: (i: Found) => void; onBuild: (id: string) => void
  /** 지울지 물은 뒤 지운다. 지운 것을 돌려준다 */
  onRemove: (items: Found[], done: () => void) => void
}

export function ToolsPage(p: Props) {
  return (
    <PagesDialog className="toolbox" title={t('도구')} navLabel={t('도구 목록')} closeLabel={t('도구 닫기')} page={p.page} onPage={p.onPage} onClose={p.onClose}
      pages={Object.fromEntries(toolList().map((x) => [x.key, { label: x.label, icon: x.icon }])) as Record<Tool, { label: string; icon: IconName }>}>
      {p.page === 'duplicates' && <DuplicateTool {...p} />}
    </PagesDialog>
  )
}

const MINS: [number, string][] = [[100 << 10, '100KB'], [1 << 20, '1MB'], [10 << 20, '10MB'], [100 << 20, '100MB'], [1 << 30, '1GB']]
/** 한 번에 그리는 묶음 수 */
const STEP = 100
const key = (i: Found) => `${i.conn}\n${i.path}`

function DuplicateTool({ connections, settings, dark, onPlace, onBuild, onRemove }: Props) {
  const drives = connections.filter((c) => c.status !== 'login')
  const [by, setBy] = useState<'name' | 'size'>('name')
  const [min, setMin] = useState(1 << 20)
  const [off, setOff] = useState(new Set<string>())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [found, setFound] = useState<Duplicates & { at?: number; query?: DupQuery }>()
  const [shown, setShown] = useState(STEP)
  const [chosen, setChosen] = useState(new Set<string>())
  /** 저장한 결과. 새것부터 */
  const [saved, setSaved] = useState<SavedDup[]>()
  const ids = drives.filter((c) => !off.has(c.id)).map((c) => c.id)
  const ready = drives.filter((c) => !off.has(c.id) && c.index.at > 0)
  const show = (d: Duplicates & { at?: number; query?: DupQuery }) => {
    setFound(d)
    setShown(STEP)
    setChosen(new Set())
  }
  const reread = () => window.nas.savedDuplicates().then(setSaved, () => setSaved([]))
  const open = async (id: string) => {
    setError('')
    try {
      const d = await window.nas.openDuplicates(id)
      setBy(d.query.by)
      setMin(d.query.min)
      show(d)
    } catch (e) {
      setError((e as Error).message)
      void reread()
    }
  }
  // 위치를 열러 나갔다 와도 이어서 할 수 있게 가장 최근 결과를 다시 연다
  useEffect(() => {
    void window.nas.savedDuplicates().then((l) => {
      setSaved(l)
      if (l[0]) void open(l[0].id)
    }, () => setSaved([]))
  }, [])
  const run = async () => {
    setBusy(true)
    setError('')
    try {
      show({ ...(await window.nas.duplicates({ by, min, ids })), at: Date.now(), query: { by, min, ids } })
      void reread()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const forget = async (id: string) => {
    await window.nas.forgetDuplicates(id).catch(() => {})
    if (found?.saved === id) setFound(undefined)
    void reread()
  }
  const shownBy = found?.query?.by ?? by
  const flip = (k: string) => setChosen((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n })
  // 묶음마다 가장 오래된 것은 남긴다. 목록은 오래된 순서다
  const keepOldest = () => setChosen(new Set(found!.groups.flatMap((g) => g.items.slice(1).map(key))))
  const picked = found ? found.groups.flatMap((g) => g.items.filter((i) => chosen.has(key(i)))) : []
  const remove = () => onRemove(picked, () => {
    const gone = new Set(picked.map(key))
    setFound((f) => {
      if (!f) return f
      const groups = f.groups.map((g) => ({ ...g, items: g.items.filter((i) => !gone.has(key(i))) })).filter((g) => g.items.length > 1)
      let files = 0
      let wasted = 0
      for (const g of groups) { files += g.items.length; wasted += g.size * (g.items.length - 1) }
      return { ...f, groups, files, wasted }
    })
    setChosen(new Set())
    // 저장한 결과에서도 빼서, 다음에 불러오면 남은 것만 보인다
    if (found?.saved) void window.nas.pruneDuplicates(found.saved, picked.map((i) => ({ conn: i.conn, path: i.path }))).then(reread, () => {})
  })
  const when = (x: { at: number }) => date(x.at, true)
  const label = (x: SavedDup) => t('{0} · {1}, {2} 이상 · 묶음 {3}개', when(x), x.query.by === 'name' ? t('이름과 크기') : t('크기만'), MINS.find(([v]) => v === x.query.min)?.[1] ?? size(x.query.min), count(x.groups))
  const name = (c: ConnectionView) => c.index.state === 'building' ? t('색인을 만드는 중 ({0}개)', count(c.index.count)) : c.index.at ? t('색인 {0}개', count(c.index.count)) : t('색인 없음')
  return <>
    <p className="sub">{t('검색에 쓰는 색인에서 찾으므로 NAS에 다시 묻지 않아 빠릅니다. 내용까지 같은지는 확인하지 않으니, 지우기 전에 위치를 열어 확인하세요.')}</p>
    {saved && saved.length > 0 && (
      <Row icon="clock" label={t('저장한 결과')} hint={t('찾은 결과는 자동으로 저장됩니다')}>
        <div className="saved">
          <select aria-label={t('저장한 결과')} value={found?.saved ?? ''} onChange={(e) => void open(e.target.value)}>
            {!found?.saved && <option value="">{t('고르세요')}</option>}
            {saved.map((x) => <option key={x.id} value={x.id}>{label(x)}</option>)}
          </select>
          <button type="button" disabled={!found?.saved} onClick={() => found?.saved && void forget(found.saved)}>{t('이 결과 지우기')}</button>
        </div>
      </Row>
    )}
    <Row icon="search" label={t('같은 파일로 볼 기준')}>
      <select aria-label={t('같은 파일로 볼 기준')} value={by} onChange={(e) => setBy(e.target.value as 'name' | 'size')}><option value="name">{t('이름과 크기가 같음')}</option><option value="size">{t('크기만 같음')}</option></select>
    </Row>
    <Row icon="filter" label={t('이보다 작은 파일은 빼기')}>
      <select aria-label={t('이보다 작은 파일은 빼기')} value={min} onChange={(e) => setMin(Number(e.target.value))}>{MINS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </Row>
    <fieldset className="drives"><legend><Icon name="nas" size={16} />{t('찾을 드라이브')}</legend>
      {drives.length === 0 && <p className="sub">{t('추가한 드라이브가 없습니다')}</p>}
      {drives.map((c) => (
        <div key={c.id} className="drive">
          <label><input type="checkbox" checked={!off.has(c.id)} onChange={() => setOff((s) => { const n = new Set(s); if (!n.delete(c.id)) n.add(c.id); return n })} /><Icon name="nas" size={15} color={nasColor(c, dark)} />{c.name}</label>
          <small className="sub">{name(c)}</small>
          {!c.index.at && c.index.state !== 'building' && <button type="button" disabled={c.status !== 'connected'} onClick={() => onBuild(c.id)}>{t('색인 만들기')}</button>}
        </div>
      ))}
    </fieldset>
    <div className="control find">
      <button type="button" className="primary" disabled={busy || !ready.length} onClick={() => void run()}><Icon name="search" size={15} />{busy ? t('찾는 중') : t('찾기')}</button>
      {!ready.length && drives.length > 0 && <span className="sub">{t('색인이 있는 드라이브를 하나 이상 고르세요')}</span>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {found && <>
      <p role="status" className="summary">{found.groups.length ? t('{0}개 묶음, 파일 {1}개. 하나씩만 남기면 {2}를 비울 수 있습니다', count(found.groups.length), count(found.files), size(found.wasted)) : t('같은 파일이 없습니다')}{found.more ? ` ${t('비울 수 있는 크기가 큰 {0}개 묶음만 보여 줍니다', count(found.groups.length))}` : ''}{found.saved && found.at ? ` (${t('{0}에 찾음', when({ at: found.at }))})` : ''}</p>
      {found.groups.length > 0 && <div className="control">
        <button type="button" onClick={keepOldest}>{t('가장 오래된 것만 남기고 고르기')}</button>
        <button type="button" disabled={!chosen.size} onClick={() => setChosen(new Set())}>{t('고른 것 풀기')}</button>
        <button type="button" className="danger" disabled={!picked.length} onClick={remove}><Icon name="remove" size={14} />{t('고른 {0}개 삭제', count(picked.length))}</button>
      </div>}
      <div className="dups" role="list" aria-label={t('같은 파일 묶음')}>
        {found.groups.slice(0, shown).map((g) => (
          <section key={key(g.items[0]!)} role="listitem" className="dup" aria-label={t('{0}, {1}, {2}개', g.items[0]!.name, size(g.size), g.items.length)}>
            <header><FileIcon name={g.items[0]!.name} isDir={false} size={20} /><b className="clip">{shownName(g.items[0]!, settings.showExt)}</b><small className="sub">{size(g.size)} · {t('{0}개', g.items.length)}</small></header>
            {g.items.map((i) => {
              const c = connections.find((x) => x.id === i.conn)
              return (
                <div key={key(i)} className="where">
                  <label><input type="checkbox" checked={chosen.has(key(i))} onChange={() => flip(key(i))} aria-label={t('{0}의 {1} 고르기', c?.name ?? '', i.path)} /><Icon name="nas" size={13} color={nasColor(c, dark)} /><span className="clip" data-tip={i.path}>{c?.name} {shownBy === 'size' ? i.path : parentOf(i.path)}</span></label>
                  <small className="sub">{date(i.mtime, settings.relativeDate)}</small>
                  <button type="button" className="plain" aria-label={t('{0} 위치 열기', i.name)} data-tip={t('위치 열기')} onClick={() => onPlace(i)}><Icon name="folder" size={15} /></button>
                </div>
              )
            })}
          </section>
        ))}
      </div>
      {found.groups.length > shown && <button type="button" onClick={() => setShown(shown + STEP)}>{t('더 보기 ({0}개 남음)', count(found.groups.length - shown))}</button>}
    </>}
  </>
}
