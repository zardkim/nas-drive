import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { fullAddress } from '../shared/address.ts'
import type { About, ConnectionView, Link, Settings, State } from '../shared/api.ts'
import { themeKey, type ThemeKey } from '../shared/themes.ts'
import type { NoticeKind } from './App.tsx'
import { UpdateButton } from './dialogs.tsx'
import { date } from './format.ts'
import { Icon, Logo, type IconName } from './icons.tsx'
import { Preview } from './Scene.tsx'
import { nasColor, STATUS } from './Sidebar.tsx'
import { t } from '../shared/i18n.ts'

type Section = keyof typeof SECTIONS
const SECTIONS = { general: '일반', look: '모양', view: '보기', files: '파일 작업', search: '검색', nas: 'NAS', update: '업데이트', about: '정보' }
const SECTION_ICON: Record<Section, IconName> = { general: 'settings', look: 'palette', view: 'eye', files: 'files', search: 'search', nas: 'nas', update: 'update', about: 'info' }
/** 설정마다 앞에 붙는 그림 */
const ICONS: Record<Flag | 'startTabs' | 'openWith' | 'openIn' | 'searchIn' | 'language', IconName> = {
  language: 'globe',
  closeToTray: 'tray', startTabs: 'tabs', openWith: 'click', treeFollow: 'tree', foldersFirst: 'foldersFirst', checkboxes: 'checkbox', compact: 'compact', relativeDate: 'clock', infoPane: 'info',
  openIn: 'play', confirmDelete: 'shield', warnExt: 'warn', autoUpdate: 'update', autoIndex: 'database', searchIn: 'search', sortDesc: 'compact',
}
/** showExt와 showHidden은 위쪽 도구 줄에 있다 */
type Flag = Exclude<{ [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings], 'showExt' | 'showHidden'>

type Props = {
  state: State; dark: boolean; set: (p: Partial<Settings>) => void; attempt: (run: () => Promise<unknown>) => void; notify: (kind: NoticeKind, text: string) => void
  onAdd: () => void; onEdit: (c: ConnectionView) => void; onRemove: (c: ConnectionView) => void; onClose: () => void
}
export function SettingsPage(p: Props) {
  const { state: { settings: s, connections, update, autoStart, downloads }, dark, set } = p
  const ref = useRef<HTMLDialogElement>(null)
  const [section, setSection] = useState<Section>('general')
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  const platform = window.nas.platform
  const now = themeKey(s.skin, dark, platform)
  const radio = useId()
  const look = (id: string, label: string, name: string, on: boolean, pick: () => void, k: ThemeKey, split?: ThemeKey) => (
    <label key={id} className="option" htmlFor={`${radio}${id}`}><Preview k={k} split={split} settings={s} connections={connections} /><span><input type="radio" id={`${radio}${id}`} name={name} checked={on} onChange={pick} />{label}</span></label>
  )
  const flip = (k: ThemeKey, to: 'light' | 'dark') => k.replace(/light|dark/, to) as ThemeKey

  const flag = (key: Flag, label: string, hint?: string) => <Toggle key={key} icon={ICONS[key]} label={label} hint={hint} on={s[key]} onChange={(v) => set({ [key]: v })} />
  const choice = <K extends 'language' | 'startTabs' | 'openWith' | 'openIn' | 'searchIn'>(key: K, label: string, options: [Settings[K], string][], hint?: string) => (
    <Row icon={ICONS[key]} label={label} hint={hint}>
      <select aria-label={label} value={s[key]} onChange={(e) => set({ [key]: e.target.value })}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </Row>
  )

  const content: Record<Section, ReactNode> = {
    general: <>
      {choice('language', t('언어'), [['auto', t('자동')], ['ko', '한국어'], ['en', 'English']])}
      {autoStart !== undefined && <Toggle icon="power" label={t('Windows를 시작할 때 자동으로 실행')} hint={t('창은 열지 않고 트레이에서 시작해 NAS에 미리 연결합니다')} on={autoStart} onChange={(v) => p.attempt(() => window.nas.setAutoStart(v))} />}
      {platform !== 'darwin' && flag('closeToTray', t('창을 닫으면 트레이로 보내기'), t('끄면 창을 닫을 때 앱을 종료합니다'))}
      {choice('startTabs', t('앱을 열 때'), [['first', t('첫 번째 NAS 보기')], ['last', t('지난번에 열었던 탭 복원')]])}
      {choice('openWith', t('항목 여는 방법'), [['double', t('두 번 클릭해서 열기')], ['single', t('한 번 클릭해서 열기')]], s.openWith === 'single' ? t('여러 개를 고를 때는 Ctrl(⌘)이나 Shift를 누르고 클릭하세요') : undefined)}
      {flag('treeFollow', t('왼쪽 목록을 현재 폴더까지 펼치기'))}
    </>,
    look: <>
      <fieldset><legend><Icon name="palette" size={16} />{t('스타일')}</legend>
        {([['auto', t('자동')], ['win', 'Windows 11'], ['mac', 'Mac']] as const).map(([v, label]) => look(v, label, 'skin', s.skin === v, () => set({ skin: v }), themeKey(v, dark, platform)))}
      </fieldset>
      <fieldset><legend><Icon name="eye" size={16} />{t('밝기')}</legend>
        {([['system', t('시스템 설정')], ['light', t('라이트')], ['dark', t('다크')]] as const).map(([v, label]) => v === 'system' ? look(v, label, 'mode', s.mode === v, () => set({ mode: v }), flip(now, 'light'), flip(now, 'dark')) : look(v, label, 'mode', s.mode === v, () => set({ mode: v }), flip(now, v)))}
      </fieldset>
    </>,
    view: <>
      {flag('foldersFirst', t('폴더를 항상 먼저 표시'))}
      {flag('checkboxes', t('항목 확인란 사용'), t('확인란을 눌러 여러 개를 고릅니다'))}
      {flag('compact', t('항목 간격 줄이기'))}
      {flag('relativeDate', t('최근 날짜를 오늘, 어제로 표시'))}
      {flag('infoPane', t('정보 창 표시'), t('창이 좁으면 자동으로 숨깁니다'))}
    </>,
    files: <>
      {choice('openIn', t('영상, 음악, 이미지, PDF 열기'), [['app', t('NAS Drive에서 보기')], ['outside', t('컴퓨터의 기본 앱으로 열기')]], s.openIn === 'outside' ? t('파일을 모두 받은 뒤 읽기 전용 사본으로 엽니다') : undefined)}
      <Row icon="download" label={t('다운로드 위치')} hint={s.downloadFolder === 'ask' || !(s.downloadFolder || downloads) ? t('받을 때마다 폴더를 고릅니다') : s.downloadFolder || t('{0} (컴퓨터의 기본 폴더)', downloads)}>
        {s.downloadFolder && <button type="button" onClick={() => set({ downloadFolder: '' })}>{t('기본 폴더로')}</button>}
        {s.downloadFolder !== 'ask' && <button type="button" onClick={() => set({ downloadFolder: 'ask' })}>{t('매번 묻기')}</button>}
        <button type="button" onClick={() => p.attempt(() => window.nas.pickDownloadFolder())}>{t('폴더 지정')}</button>
      </Row>
      {flag('confirmDelete', t('삭제하기 전에 확인'), s.confirmDelete ? undefined : t('NAS의 휴지통이 꺼져 있으면 바로 사라집니다'))}
      {flag('warnExt', t('확장명을 바꾸기 전에 경고'))}
    </>,
    search: <>
      {choice('searchIn', t('검색할 범위'), [['folder', t('보고 있는 폴더')], ['nas', t('보고 있는 NAS 전체')], ['all', t('모든 NAS')]], s.searchIn === 'folder' ? t('하위 폴더는 찾지 않습니다') : t('하위 폴더까지 찾습니다. 파일 이름으로 찾으며 내용은 찾지 않습니다'))}
      {flag('autoIndex', t('색인 자동으로 만들기'), t('NAS에 연결할 때와 하루에 한 번 파일 이름을 모읍니다. 이 컴퓨터에만 저장합니다'))}
      <h3>{t('NAS별 색인')}</h3>
      {!connections.length && <p className="sub">{t('추가한 NAS가 없습니다')}</p>}
      {connections.map((c) => {
        const x = c.index
        const n = t('{0}개', x.count.toLocaleString('ko-KR'))
        return (
          <Row key={c.id} icon="nas" color={nasColor(c, dark)} label={c.name} error={!!x.error} hint={x.error ?? (x.state === 'building' ? t('만드는 중, {0}', n) : x.state === 'ready' ? t('{0}, {1}에 완료', n, date(x.at, true)) : t('아직 없습니다'))}>
            {x.state === 'building' ? <button type="button" aria-label={t('{0} 색인 멈추기', c.name)} onClick={() => p.attempt(() => window.nas.stopIndex(c.id))}><Icon name="close" size={14} />{t('멈추기')}</button>
              : <button type="button" aria-label={t('{0} 색인 만들기', c.name)} disabled={c.status !== 'connected'} onClick={() => p.attempt(() => window.nas.buildIndex(c.id))}><Icon name="refresh" size={14} />{x.state === 'ready' ? t('다시 만들기') : t('만들기')}</button>}
          </Row>
        )
      })}
    </>,
    nas: <NasSection {...p} />,
    update: <>
      {flag('autoUpdate', t('새 버전 자동 확인'), t('앱을 켤 때와 6시간마다 GitHub의 최신 릴리스를 확인합니다'))}
      <Row icon="info" label={t('버전 {0}', update.current)} hint={update.error ?? (update.phase === 'latest' ? t('GitHub에 올라온 최신 버전입니다') : update.phase === 'checking' ? t('확인하는 중') : update.manual && update.phase === 'available' ? t('내려받는 페이지를 엽니다') : undefined)} error={!!update.error}>
        {['idle', 'latest', 'checking'].includes(update.phase) ? <button type="button" disabled={update.phase === 'checking'} onClick={() => p.attempt(() => window.nas.checkUpdate())}>{t('업데이트 확인')}</button> : <UpdateButton update={update} />}
      </Row>
    </>,
    about: <AboutSection version={update.current} attempt={p.attempt} />,
  }
  return (
    <dialog ref={ref} className="settings" aria-label={t('설정')} onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); p.onClose() }}>
      <nav aria-label={t('설정 종류')}>
        <h2>{t('설정')}</h2>
        {(Object.keys(SECTIONS) as Section[]).map((k) => <button key={k} type="button" className="plain" aria-current={k === section ? 'page' : undefined} onClick={() => setSection(k)}><Icon name={SECTION_ICON[k]} size={17} />{t(SECTIONS[k])}</button>)}
      </nav>
      <section aria-label={t(SECTIONS[section])}>
        <header><h2><Icon name={SECTION_ICON[section]} size={21} />{t(SECTIONS[section])}</h2><button type="button" className="plain square" aria-label={t('설정 닫기')} data-tip={t('설정 닫기')} onClick={p.onClose}><Icon name="close" /></button></header>
        <div className="rows" key={section}>{content[section]}</div>
      </section>
    </dialog>
  )
}

function Badge({ icon, color }: { icon?: IconName; color?: string }) {
  return icon && <span className="badge"><Icon name={icon} size={18} color={color} /></span>
}
function Row({ icon, color, label, hint, error, children }: { icon?: IconName; color?: string; label: string; hint?: string; error?: boolean; children: ReactNode }) {
  return <div className="setting"><Badge icon={icon} color={color} /><div className="say"><div>{label}</div>{hint && <p className={error ? 'error' : 'sub'} role={error ? 'alert' : undefined}>{hint}</p>}</div><div className="control">{children}</div></div>
}
function Toggle({ icon, label, hint, on, onChange }: { icon?: IconName; label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="setting"><Badge icon={icon} /><div className="say"><div>{label}</div>{hint && <p className="sub">{hint}</p>}</div>
      <input type="checkbox" role="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} /></label>
  )
}

function AboutSection({ version, attempt }: { version: string; attempt: Props['attempt'] }) {
  const [about, setAbout] = useState<About>()
  useEffect(() => attempt(async () => setAbout(await window.nas.about())), [])
  const link = (to: Link, label: string) => <button type="button" onClick={() => attempt(() => window.nas.openLink(to))}><Icon name="open" size={14} />{label}</button>
  return (
    <>
      <div className="about"><Logo size={64} /><div>
        <h3>NAS Drive</h3>
        <p className="sub">{t('버전 {0}', version)}</p>
        <p>{t('여러 대의 Synology NAS와 내 컴퓨터를 한 창에서 탐색기나 Finder처럼 쓰는 프로그램입니다. 파일을 옮기고, 이름으로 찾고, 영상과 사진을 바로 볼 수 있습니다.')}</p>
        <p className="sub">{t('DSM 7 이상에 바로 연결합니다. 비밀번호는 이 컴퓨터에 암호화해 저장하고 다른 곳으로 보내지 않습니다.')}</p>
        <div className="links">{link('source', 'GitHub')}{link('wiki', t('사용 설명서'))}{link('changes', t('바뀐 점'))}{link('issues', t('문제 알리기'))}</div>
      </div></div>
      <dl className="facts"><dt>{t('운영체제')}</dt><dd>{about?.os}</dd><dt>Electron</dt><dd>{about?.electron}</dd><dt>Chromium</dt><dd>{about?.chromium}</dd><dt>{t('저작권')}</dt><dd>© 2026 nuricom</dd></dl>
      <h3>{t('오픈 소스 라이선스')}</h3>
      <p className="sub">{t('NAS Drive에 들어 있는 프로그램입니다. 누르면 라이선스 전문이 보입니다.')}</p>
      {about?.licenses.map((l) => <details key={l.name} className="license"><summary><Icon name="chevron" size={12} /><span>{l.name} {l.version}</span><small>{l.license}</small></summary><pre tabIndex={0}>{l.text}</pre></details>)}
      <Row label="Chromium" hint={t('Chromium과 그 안에 든 프로그램의 라이선스입니다. 브라우저로 엽니다')}>{link('chromium', t('열기'))}</Row>
    </>
  )
}

function NasSection(p: Props) {
  const { connections } = p.state
  const [withPassword, setWithPassword] = useState(false)
  const [pass, setPass] = useState(['', ''])
  const [locked, setLocked] = useState<{ token: string; name: string }>()
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<{ name: string; text: string }>()
  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await f()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  const finish = async (token: string, passphrase?: string) => {
    const r = await window.nas.importNas(token, passphrase)
    setLocked(undefined)
    setKey('')
    p.notify(r.skipped ? 'info' : 'success', t('NAS {0}대를 가져왔습니다{1}', r.added, r.skipped ? t('. 이미 있는 {0}대는 건너뛰었습니다', r.skipped) : ''))
  }
  const doExport = () => run(async () => {
    if (withPassword && pass[0]!.length < 8) throw new Error(t('파일 암호는 8자 이상으로 정하세요'))
    if (withPassword && pass[0] !== pass[1]) throw new Error(t('두 암호가 다릅니다'))
    if (await window.nas.exportNas(withPassword ? pass[0] : undefined)) {
      setPass(['', ''])
      p.notify('success', t('NAS 설정을 내보냈습니다'))
    }
  })
  return (
    <>
      {connections.map((c) => (
        <div key={c.id} className="setting">
          <Badge icon="nas" color={nasColor(c, p.dark)} /><div className="say"><div><div>{c.name}</div><p className="sub">{fullAddress(c)}, {c.account}, {t(STATUS[c.status])}</p></div></div>
          <div className="control"><button type="button" aria-label={t('{0} 진단', c.name)} disabled={busy || c.status !== 'connected'} onClick={() => run(async () => setReport({ name: c.name, text: await window.nas.diagnose(c.id) }))}><Icon name="pulse" size={14} />{t('진단')}</button><button type="button" aria-label={t('{0} 수정', c.name)} onClick={() => p.onEdit(c)}>{t('수정')}</button><button type="button" aria-label={t('{0} 제거', c.name)} className="danger" onClick={() => p.onRemove(c)}>{t('제거')}</button></div>
        </div>
      ))}
      {report && (
        <div className="report" role="status">
          <b>{t('{0} 진단 결과', report.name)}</b><p className="sub">{t('주소, 계정, 파일 이름은 들어 있지 않습니다. 문제가 있으면 복사해서 알려 주세요')}</p>
          <pre tabIndex={0}>{report.text}</pre>
          <div className="control"><button type="button" onClick={() => void window.nas.copyText(report.text).then(() => p.notify('success', t('진단 결과를 복사했습니다')), () => setError(t('복사하지 못했습니다. 글자를 직접 선택해 복사하세요')))}><Icon name="copy" size={14} />{t('복사')}</button><button type="button" onClick={() => setReport(undefined)}>{t('닫기')}</button></div>
        </div>
      )}
      <Row icon="plus" label={t('NAS 추가')}><button type="button" onClick={p.onAdd}><Icon name="plus" size={15} />{t('추가')}</button></Row>
      <h3>{t('내보내기와 가져오기')}</h3>
      <Row icon="exportTo" label={t('NAS 설정 내보내기')} hint={withPassword ? t('저장된 비밀번호를 함께 넣고 파일을 암호로 잠급니다') : t('이름, 주소, 계정, 색을 저장합니다. 비밀번호는 넣지 않습니다')}>
        <button type="button" disabled={busy || !connections.length} onClick={doExport}>{t('내보내기')}</button>
      </Row>
      <label className="check"><input type="checkbox" checked={withPassword} onChange={(e) => setWithPassword(e.target.checked)} />{t('비밀번호도 포함')}</label>
      {withPassword && (
        <div className="pass">
          <label>{t('파일 암호')}<input type="password" autoComplete="off" value={pass[0]} onChange={(e) => setPass([e.target.value, pass[1]!])} placeholder={t('8자 이상')} /></label>
          <label>{t('암호 다시 입력')}<input type="password" autoComplete="off" value={pass[1]} onChange={(e) => setPass([pass[0]!, e.target.value])} /></label>
          <p className="sub">{t('이 암호를 잊으면 파일을 열 수 없습니다.')}</p>
        </div>
      )}
      <Row icon="importFrom" label={t('NAS 설정 가져오기')} hint={t('지금 목록에 더합니다. 이미 있는 NAS는 건너뜁니다')}>
        <button type="button" disabled={busy} onClick={() => run(async () => {
          const r = await window.nas.pickImport()
          if (r?.locked) setLocked({ token: r.token, name: r.name })
          else if (r) await finish(r.token)
        })}>{t('가져오기')}</button>
      </Row>
      {locked && (
        <form className="pass" onSubmit={(e) => { e.preventDefault(); void run(() => finish(locked.token, key)) }}>
          <label>{t('{0}의 파일 암호', locked.name)}<input type="password" autoComplete="off" autoFocus value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <button className="primary" disabled={busy || !key}>{t('열기')}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
