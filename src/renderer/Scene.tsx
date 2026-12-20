import type { CSSProperties } from 'react'
import { LOCAL, type ConnectionView, type Settings } from '../shared/api.ts'
import { THEMES, type ThemeKey } from '../shared/themes.ts'
import { kind, size } from './format.ts'
import { FileIcon, Icon, Logo } from './icons.tsx'
import { localView, nasColor, PlaceIcon, Status, tabTint } from './Sidebar.tsx'
import { t } from '../shared/i18n.ts'

const mac = window.nas.platform === 'darwin'

/**
 * 설정의 스타일 미리보기. 앱 화면과 같은 클래스와 테마 값으로 그린 화면을 줄여서 보여 주므로, 스타일을 바꾸면 미리보기도 함께 바뀐다.
 * 지금 설정(보기 방식, 간격, 확장명)과 추가한 NAS의 이름과 색도 그대로 쓴다.
 */
function Scene({ k, settings: s, connections }: { k: ThemeKey; settings: Settings; connections: ConnectionView[] }) {
  const theme = THEMES[k]
  const dark = k.endsWith('dark')
  const rowHeight = parseInt(theme.rowH) - (s.compact ? 8 : 0)
  const places: ConnectionView[] = connections.length ? connections.slice(0, 2) : [{ ...localView(), id: 'sample', name: 'NAS' }]
  const now = places[0]!
  const item = (name: string, bytes = 0) => ({ path: name, name: bytes && !s.showExt ? name.replace(/\.\w+$/, '') : name, isDir: !bytes, size: bytes, mtime: 0, file: name })
  const items = [item(t('문서')), item(t('사진')), item(t('영상')), item('NAS Drive.docx', 84_000), item('Photo 01.jpg', 4_200_000), item('Photo 02.jpg', 3_900_000), item('Movie.mp4', 812_000_000)]
  const style = { ...Object.fromEntries(Object.entries(theme).map(([n, v]) => [`--${n}`, v])), '--rowH': `${rowHeight}px`, colorScheme: dark ? 'dark' : 'light' } as CSSProperties
  return (
    <div className={`scene ${k}`} style={style}>
      <div className="titlebar">
        {mac ? <span className="lights"><i /><i /><i /></span> : <div className="brand"><Logo /><span>NAS Drive</span></div>}
        <div className="tabs">{places.map((c, i) => <div key={c.id} className={`tab${i ? '' : ' on'}`} style={tabTint(c, dark)}><button type="button" className="go"><PlaceIcon of={c} size={15} dark={dark} /><b>{i ? t('공유 폴더') : t('사진')}</b><small>{c.name}</small></button></div>)}</div>
        {!mac && <span className="window"><svg width="138" height="42" viewBox="0 0 138 42" fill="none" stroke="currentColor"><path d="M18 21h10M64 16h10v10H64zM110 16l10 10M120 16l-10 10" /></svg></span>}
      </div>
      <div className="address">
        {(['back', 'forward', 'up', 'refresh'] as const).map((n) => <button key={n} type="button" className="plain square" disabled={n === 'forward'}><Icon name={n} /></button>)}
        <button type="button" className="plain square starlist"><Icon name="starred" /><Icon name="chevron" size={10} /></button>
        <div className="crumbs"><button type="button"><PlaceIcon of={now} size={16} dark={dark} />{now.name}</button><span className="crumb" style={{ display: 'contents' }}><span className="sub">›</span><button type="button">{t('사진')}</button></span></div>
        <div className="search"><Icon name="search" size={17} /><input type="search" readOnly tabIndex={-1} placeholder={t('{0}에서 찾기', now.name)} /><select tabIndex={-1}><option>{t('이 NAS')}</option></select></div>
        <button type="button" className="plain square"><Icon name="settings" /></button>
      </div>
      <div className="body">
        <aside className="side">
          {[localView(), ...places].map((c) => (
            <div key={c.id} className={c.id === LOCAL ? 'local' : undefined}>
              <div className="node nas"><button type="button" className={`go${c === now ? ' down' : ''}`}><Icon name="chevron" size={12} /><PlaceIcon of={c} size={20} dark={dark} /><span className="clip">{c.name}</span></button>{c.id !== LOCAL && <Status status={c.status} />}</div>
              {c === now && [t('문서'), t('사진'), t('영상')].map((n, i) => <div key={n} className={`node${i === 1 ? ' on' : ''}`} style={{ paddingLeft: 8 }}><span className="open" /><button type="button" className="go"><FileIcon name="" isDir size={17} /><span className="clip">{n}</span></button></div>)}
            </div>
          ))}
        </aside>
        <main>
          <div className="commands">{([[t('새 폴더'), 'newFolder'], [t('업로드'), 'upload'], [t('다운로드'), 'download'], [t('삭제'), 'remove']] as const).map(([label, icon]) => <button key={icon} type="button" className="plain"><Icon name={icon} size={17} /><span>{label}</span></button>)}
            <div className="right">{([[s.showHidden ? 'eye' : 'hidden', s.showHidden], ['ext', s.showExt], ['panel', s.infoPane]] as const).map(([n, on]) => <button key={n} type="button" className="plain square toggle" aria-pressed={on}><Icon name={n} size={17} /></button>)}
            <div className="seg"><button type="button" aria-pressed={s.view === 'list'}><Icon name="compact" size={16} /></button><button type="button" aria-pressed={s.view === 'tile'}><Icon name="tiles" size={16} /></button></div></div></div>
          {s.view === 'list' && <div className="head cols">{[t('이름'), t('수정한 날짜'), t('종류'), t('크기')].map((x) => <div key={x}><button type="button">{x}</button></div>)}</div>}
          <div className="scroll"><div className="inner">
            {items.map((i, n) => s.view === 'list'
              ? <div key={i.file} className={`row cols${n === 4 ? ' sel' : ''}`} style={{ top: n * rowHeight }}><div className="name"><FileIcon name={i.file} isDir={i.isDir} /><span className="clip">{i.name}</span></div><div>2026-12-20 10:30</div><div className="clip">{kind({ ...i, name: i.file })}</div><div>{i.isDir ? '' : size(i.size)}</div></div>
              : <div key={i.file} className={`tile${n === 4 ? ' sel' : ''}`} style={{ top: Math.floor(n / 3) * 76, left: `${(n % 3) * 33.33}%`, width: '32%' }}><FileIcon name={i.file} isDir={i.isDir} size={44} /><div><div className="clip">{i.name}</div><small className="clip">{i.isDir ? t('폴더') : `${kind({ ...i, name: i.file })}, ${size(i.size)}`}</small></div></div>)}
          </div></div>
        </main>
        {s.infoPane && <aside className="info"><FileIcon name="Photo 01.jpg" isDir={false} size={84} /><h2>{items[4]!.name}</h2><dl><dt>{t('종류')}</dt><dd>{kind({ ...items[4]!, name: items[4]!.file })}</dd><dt>{t('크기')}</dt><dd>{size(items[4]!.size)}</dd><dt>{t('위치')}</dt><dd>/{t('사진')}</dd></dl></aside>}
      </div>
      <footer><span className="count">{t('{0}개 항목{1}', items.length, t(', {0}개 선택', 1))}</span></footer>
    </div>
  )
}

/** split이 있으면 오른쪽 절반을 그 테마로 보여 준다 */
export function Preview({ k, split, settings, connections }: { k: ThemeKey; split?: ThemeKey; settings: Settings; connections: ConnectionView[] }) {
  return <div className="preview" aria-hidden="true" inert>{[k, ...(split ? [split] : [])].map((x) => <Scene key={x} k={x} settings={settings} connections={connections} />)}</div>
}
