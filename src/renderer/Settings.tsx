import { useEffect, useRef, useState, type ReactNode } from 'react'
import { addressText } from '../shared/address.ts'
import type { ConnectionView, Settings, State } from '../shared/api.ts'
import { THEMES, themeKey, type ThemeKey } from '../shared/themes.ts'
import { UpdateButton } from './dialogs.tsx'
import { Icon } from './icons.tsx'
import { nasColor, STATUS } from './Sidebar.tsx'

const SECTIONS = { general: '일반', look: '모양', view: '보기', files: '파일 작업', nas: 'NAS', update: '업데이트' }
type Section = keyof typeof SECTIONS
type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

function Preview({ k, split }: { k: ThemeKey; split?: ThemeKey }) {
  const one = (t: (typeof THEMES)[ThemeKey]) => (
    <span className="pv" style={{ background: t.surface }}><span style={{ background: t.side }} /><span><i style={{ background: t.sel, borderRadius: t.r }} /><i style={{ background: t.track }} /><i style={{ background: t.track }} /></span></span>
  )
  return <span className="preview" aria-hidden="true" style={{ borderRadius: THEMES[k].rl }}>{one(THEMES[k])}{split && one(THEMES[split])}</span>
}

type Props = {
  state: State; dark: boolean; set: (p: Partial<Settings>) => void; attempt: (run: () => Promise<unknown>) => void; notify: (text: string) => void
  onAdd: () => void; onEdit: (c: ConnectionView) => void; onRemove: (c: ConnectionView) => void; onClose: () => void
}
export function SettingsPage(p: Props) {
  const { state: { settings: s, connections, update, autoStart }, dark, set } = p
  const ref = useRef<HTMLDialogElement>(null)
  const [section, setSection] = useState<Section>('general')
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  const platform = window.nas.platform
  const now = themeKey(s.skin, dark, platform)
  const flip = (k: ThemeKey, to: 'light' | 'dark') => k.replace(/light|dark/, to) as ThemeKey

  const flag = (key: Flag, label: string, hint?: string) => <Toggle key={key} label={label} hint={hint} on={s[key]} onChange={(v) => set({ [key]: v })} />
  const choice = <K extends 'startTabs' | 'openWith' | 'openIn'>(key: K, label: string, options: [Settings[K], string][], hint?: string) => (
    <Row label={label} hint={hint}>
      <select aria-label={label} value={s[key]} onChange={(e) => set({ [key]: e.target.value })}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </Row>
  )

  const content: Record<Section, ReactNode> = {
    general: <>
      {autoStart !== undefined && <Toggle label="Windows를 시작할 때 자동으로 실행" hint="창은 열지 않고 트레이에서 시작해 NAS에 미리 연결합니다" on={autoStart} onChange={(v) => p.attempt(() => window.nas.setAutoStart(v))} />}
      {platform !== 'darwin' && flag('closeToTray', '창을 닫으면 트레이로 보내기', '끄면 창을 닫을 때 앱을 종료합니다')}
      {choice('startTabs', '앱을 열 때', [['first', '첫 번째 NAS 보기'], ['last', '지난번에 열었던 탭 복원']])}
      {choice('openWith', '항목 여는 방법', [['double', '두 번 클릭해서 열기'], ['single', '한 번 클릭해서 열기']], s.openWith === 'single' ? '여러 개를 고를 때는 Ctrl(⌘)이나 Shift를 누르고 클릭하세요' : undefined)}
      {flag('treeFollow', '왼쪽 목록을 현재 폴더까지 펼치기')}
    </>,
    look: <>
      <fieldset><legend>스타일</legend>
        {([['auto', '자동'], ['win', 'Windows 11'], ['mac', 'Mac']] as const).map(([v, label]) => <label key={v} className="option"><Preview k={themeKey(v, dark, platform)} /><span><input type="radio" name="skin" checked={s.skin === v} onChange={() => set({ skin: v })} />{label}</span></label>)}
      </fieldset>
      <fieldset><legend>밝기</legend>
        {([['system', '시스템 설정'], ['light', '라이트'], ['dark', '다크']] as const).map(([v, label]) => <label key={v} className="option">{v === 'system' ? <Preview k={flip(now, 'light')} split={flip(now, 'dark')} /> : <Preview k={flip(now, v)} />}<span><input type="radio" name="mode" checked={s.mode === v} onChange={() => set({ mode: v })} />{label}</span></label>)}
      </fieldset>
    </>,
    view: <>
      {flag('showExt', '파일 확장명 표시')}
      {flag('showHidden', '숨김 항목 표시', '점(.)으로 시작하는 이름과 @eaDir, #snapshot')}
      {flag('foldersFirst', '폴더를 항상 먼저 표시')}
      {flag('checkboxes', '항목 확인란 사용', '확인란을 눌러 여러 개를 고릅니다')}
      {flag('compact', '항목 간격 줄이기')}
      {flag('relativeDate', '최근 날짜를 오늘, 어제로 표시')}
      {flag('infoPane', '정보 창 표시', '창이 좁으면 자동으로 숨깁니다')}
    </>,
    files: <>
      {choice('openIn', '영상, 음악, 이미지, PDF 열기', [['app', 'NAS Drive에서 보기'], ['outside', '컴퓨터의 기본 앱으로 열기']], s.openIn === 'outside' ? '파일을 모두 받은 뒤 읽기 전용 사본으로 엽니다' : undefined)}
      <Row label="다운로드 위치" hint={s.downloadFolder || '받을 때마다 폴더를 고릅니다'}>
        {s.downloadFolder && <button type="button" onClick={() => set({ downloadFolder: '' })}>매번 묻기</button>}
        <button type="button" onClick={() => p.attempt(() => window.nas.pickDownloadFolder())}>폴더 지정</button>
      </Row>
      {flag('confirmDelete', '삭제하기 전에 확인', s.confirmDelete ? undefined : 'NAS의 휴지통이 꺼져 있으면 바로 사라집니다')}
      {flag('warnExt', '확장명을 바꾸기 전에 경고')}
    </>,
    nas: <NasSection {...p} />,
    update: <>
      {flag('autoUpdate', '새 버전 자동 확인', '앱을 켤 때와 6시간마다 확인합니다')}
      <Row label={`버전 ${update.current}`} hint={update.error ?? (update.phase === 'latest' ? '최신 버전입니다' : update.phase === 'checking' ? '확인하는 중' : update.manual && update.phase === 'available' ? '내려받는 페이지를 엽니다' : undefined)} error={!!update.error}>
        {['idle', 'latest', 'checking'].includes(update.phase) ? <button type="button" disabled={update.phase === 'checking'} onClick={() => p.attempt(() => window.nas.checkUpdate())}>업데이트 확인</button> : <UpdateButton update={update} />}
      </Row>
    </>,
  }
  return (
    <dialog ref={ref} className="settings" aria-label="설정" onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); p.onClose() }}>
      <nav aria-label="설정 종류">
        <h2>설정</h2>
        {(Object.keys(SECTIONS) as Section[]).map((k) => <button key={k} type="button" className="plain" aria-current={k === section ? 'page' : undefined} onClick={() => setSection(k)}>{SECTIONS[k]}</button>)}
      </nav>
      <section aria-label={SECTIONS[section]}>
        <header><h2>{SECTIONS[section]}</h2><button type="button" className="plain square" aria-label="설정 닫기" title="설정 닫기" onClick={p.onClose}><Icon name="close" /></button></header>
        <div className="rows" key={section}>{content[section]}</div>
      </section>
    </dialog>
  )
}

function Row({ label, hint, error, children }: { label: string; hint?: string; error?: boolean; children: ReactNode }) {
  return <div className="setting"><div><div>{label}</div>{hint && <p className={error ? 'error' : 'sub'} role={error ? 'alert' : undefined}>{hint}</p>}</div><div className="control">{children}</div></div>
}
function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="setting"><div><div>{label}</div>{hint && <p className="sub">{hint}</p>}</div>
      <input type="checkbox" role="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} /></label>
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
    p.notify(`NAS ${r.added}대를 가져왔습니다${r.skipped ? `. 이미 있는 ${r.skipped}대는 건너뛰었습니다` : ''}`)
  }
  const doExport = () => run(async () => {
    if (withPassword && pass[0]!.length < 8) throw new Error('파일 암호는 8자 이상으로 정하세요')
    if (withPassword && pass[0] !== pass[1]) throw new Error('두 암호가 다릅니다')
    if (await window.nas.exportNas(withPassword ? pass[0] : undefined)) {
      setPass(['', ''])
      p.notify('NAS 설정을 내보냈습니다')
    }
  })
  return (
    <>
      {connections.map((c) => (
        <div key={c.id} className="setting">
          <div className="nasline"><Icon name="nas" size={22} color={nasColor(c, p.dark)} /><div><div>{c.name}</div><p className="sub">{c.protocol}://{addressText(c)}{c.protocol === 'http' ? `:${c.port}` : ''}, {c.account}, {STATUS[c.status]}</p></div></div>
          <div className="control"><button type="button" aria-label={`${c.name} 수정`} onClick={() => p.onEdit(c)}>수정</button><button type="button" aria-label={`${c.name} 제거`} className="danger" onClick={() => p.onRemove(c)}>제거</button></div>
        </div>
      ))}
      <Row label="NAS 추가"><button type="button" onClick={p.onAdd}><Icon name="plus" size={15} />추가</button></Row>
      <h3>내보내기와 가져오기</h3>
      <Row label="NAS 설정 내보내기" hint={withPassword ? '저장된 비밀번호를 함께 넣고 파일을 암호로 잠급니다' : '이름, 주소, 계정, 색을 저장합니다. 비밀번호는 넣지 않습니다'}>
        <button type="button" disabled={busy || !connections.length} onClick={doExport}>내보내기</button>
      </Row>
      <label className="check"><input type="checkbox" checked={withPassword} onChange={(e) => setWithPassword(e.target.checked)} />비밀번호도 포함</label>
      {withPassword && (
        <div className="pass">
          <label>파일 암호<input type="password" autoComplete="off" value={pass[0]} onChange={(e) => setPass([e.target.value, pass[1]!])} placeholder="8자 이상" /></label>
          <label>암호 다시 입력<input type="password" autoComplete="off" value={pass[1]} onChange={(e) => setPass([pass[0]!, e.target.value])} /></label>
          <p className="sub">이 암호를 잊으면 파일을 열 수 없습니다.</p>
        </div>
      )}
      <Row label="NAS 설정 가져오기" hint="지금 목록에 더합니다. 이미 있는 NAS는 건너뜁니다">
        <button type="button" disabled={busy} onClick={() => run(async () => {
          const r = await window.nas.pickImport()
          if (r?.locked) setLocked({ token: r.token, name: r.name })
          else if (r) await finish(r.token)
        })}>가져오기</button>
      </Row>
      {locked && (
        <form className="pass" onSubmit={(e) => { e.preventDefault(); void run(() => finish(locked.token, key)) }}>
          <label>{locked.name}의 파일 암호<input type="password" autoComplete="off" autoFocus value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <button className="primary" disabled={busy || !key}>열기</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
