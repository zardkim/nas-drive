import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Certificate, ConnectionView, Policy, Settings, UpdateView } from '../shared/api.ts'
import { addressText, type Protocol } from '../shared/address.ts'
import { freeColor, NAS_COLORS, THEMES, themeKey, type ThemeKey } from '../shared/themes.ts'

export function Modal({ title, onClose, children, width = 460 }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} style={{ width }} onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <h2>{title}</h2>
      {children}
    </dialog>
  )
}

export function ConfirmDialog({ title, text, action, danger, onYes, onClose }: { title: string; text: string; action: string; danger?: boolean; onYes: () => void; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p>{text}</p>
      <div className="actions">
        <button type="button" onClick={onClose} autoFocus>취소</button>
        <button type="button" className={danger ? 'danger' : 'primary'} onClick={() => { onClose(); onYes() }}>{action}</button>
      </div>
    </Modal>
  )
}

export function NameDialog({ title, initial, action, isDir, onSubmit, onClose }: { title: string; initial: string; action: string; isDir: boolean; onSubmit: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const dot = isDir ? -1 : initial.lastIndexOf('.')
    input.current!.focus()
    input.current!.setSelectionRange(0, dot > 0 ? dot : initial.length)
  }, [initial, isDir])
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return setError('이름을 입력하세요')
    if (n === initial && action !== '만들기') return onClose()
    setBusy(true)
    try {
      await onSubmit(n)
      onClose()
    } catch (x) {
      setError((x as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <label>이름<input ref={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={255} spellCheck={false} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button type="button" onClick={onClose}>취소</button><button className="primary" disabled={busy}>{action}</button></div>
      </form>
    </Modal>
  )
}

export function ConflictDialog({ names, keep, onPick, onClose }: { names: string[]; keep: boolean; onPick: (p: Policy) => void; onClose: () => void }) {
  const pick = (p: Policy) => () => { onClose(); onPick(p) }
  return (
    <Modal title="같은 이름이 이미 있습니다" onClose={onClose}>
      <ul className="names">{names.slice(0, 5).map((n) => <li key={n}>{n}</li>)}{names.length > 5 && <li>외 {names.length - 5}개</li>}</ul>
      <p className="sub">폴더는 안의 파일끼리 비교해 합칩니다. 덮어쓴 파일은 되돌릴 수 없습니다.</p>
      <div className="actions">
        <button type="button" onClick={onClose} autoFocus>취소</button>
        <button type="button" onClick={pick('skip')}>건너뛰기</button>
        {keep && <button type="button" onClick={pick('keep')}>둘 다 유지</button>}
        <button type="button" className="danger" onClick={pick('overwrite')}>덮어쓰기</button>
      </div>
    </Modal>
  )
}

export function ConnectDialog({ edit, others, dark, onDone, onClose }: { edit?: ConnectionView; others: ConnectionView[]; dark: boolean; onDone: (id: string) => void; onClose: () => void }) {
  const [f, setF] = useState({ name: edit?.name ?? '', protocol: edit?.protocol ?? ('https' as Protocol), host: edit ? addressText(edit) : '', port: String(edit?.protocol === 'http' ? edit.port : 5000), account: edit?.account ?? '', password: '', otp: '', save: edit?.save ?? true, useOtp: edit?.useOtp ?? false, remember: edit?.remember ?? false, color: edit?.color ?? freeColor(others.map((c) => c.color)) })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cert, setCert] = useState<Certificate>()
  const approved = useRef<string>(undefined)
  const alive = useRef(true)
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }))
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])

  const connect = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await window.nas.connect({ ...f, id: edit?.id, port: Number(f.port), approve: approved.current })
      if (!alive.current) return
      if (r.ok) return onDone(r.id)
      if (r.reason === 'certificate') setCert(r.certificate)
      else {
        if (r.reason === 'otp') {
          set({ otp: '', useOtp: true })
        }
        setError(r.message)
      }
    } catch (e) {
      if (alive.current) setError((e as Error).message)
    }
    if (alive.current) setBusy(false)
  }

  if (cert) {
    return (
      <Modal title={cert.changed ? 'NAS의 인증서가 바뀌었습니다' : 'NAS의 인증서를 확인하세요'} onClose={onClose}>
        <p>{cert.changed
          ? '인증서를 새로 만든 적이 없다면 다른 장비가 NAS인 척하는 것일 수 있습니다. 확실하지 않으면 취소하세요.'
          : '공인 인증서가 아니라서 자동으로 확인할 수 없습니다. 내 NAS가 맞으면 이 인증서만 신뢰합니다.'}</p>
        <dl className="cert"><dt>주소</dt><dd>{f.host}</dd><dt>이름</dt><dd>{cert.subject || '없음'}</dd><dt>만료</dt><dd>{cert.validTo}</dd><dt>SHA-256</dt><dd className="mono">{cert.fingerprint}</dd></dl>
        <div className="actions">
          <button type="button" onClick={onClose} autoFocus>취소</button>
          <button type="button" className={cert.changed ? 'danger' : 'primary'} onClick={() => { approved.current = cert.fingerprint; setCert(undefined); void connect() }}>이 인증서 신뢰</button>
        </div>
      </Modal>
    )
  }
  const field = (label: string, key: 'name' | 'host' | 'port' | 'account' | 'password' | 'otp', span: number, hint: string, extra: object = {}) => (
    <label style={{ gridColumn: `span ${span}` }}>{label}
      <input value={f[key]} onChange={(e) => {
        // 승인은 그 주소와 포트에만 유효하다
        if (key === 'host' || key === 'port') approved.current = undefined
        // 브라우저에서 복사한 주소를 그대로 붙여 넣어도 된다
        const url = key === 'host' ? /^(https?):\/\/([^/]*)/i.exec(e.target.value.trim()) : null
        set(url ? { protocol: url[1]!.toLowerCase() as Protocol, host: url[2]! } : { [key]: e.target.value })
      }} placeholder={hint} autoComplete="off" spellCheck={false} {...extra} />
    </label>
  )
  return (
    <Modal title={edit ? 'NAS 연결 정보' : 'NAS 추가'} onClose={onClose}>
      <p className="sub">Synology DSM 7 이상에 연결합니다.</p>
      <form onSubmit={(e) => { e.preventDefault(); void connect() }}>
        <div className="fields">
          {field('표시 이름', 'name', 6, '예: 집 NAS', { autoFocus: !edit })}
          <fieldset className="protocol"><legend>연결 방식</legend>
            {(['https', 'http'] as const).map((v) => <label key={v} className="check"><input type="radio" name="protocol" checked={f.protocol === v} onChange={() => { approved.current = undefined; set({ protocol: v }) }} />{v}</label>)}
          </fieldset>
          {field('주소', 'host', f.protocol === 'https' ? 6 : 4, f.protocol === 'https' ? '예: nas.example.com' : '예: 192.168.0.10', { required: true })}
          {f.protocol === 'http' && field('포트', 'port', 2, '5000', { required: true, inputMode: 'numeric' })}
          <p className="sub hint">{f.protocol === 'https' ? '포트는 443을 씁니다. DSM에 바로 연결하면 주소 뒤에 :5001을 붙이세요.' : '비밀번호와 파일이 암호화되지 않습니다. 집이나 사무실 안의 네트워크에서만 쓰세요.'}</p>
          {field('계정', 'account', 3, 'DSM 계정', { required: true })}
          {field('비밀번호', 'password', 3, edit?.save ? '바꿀 때만 입력' : '', { type: 'password', autoFocus: !!edit })}
        </div>
        <label className="check"><input type="checkbox" checked={f.save} onChange={(e) => set({ save: e.target.checked })} />로그인 정보 저장</label>
        <label className="check"><input type="checkbox" checked={f.useOtp} onChange={(e) => set({ useOtp: e.target.checked, otp: '' })} />OTP 사용</label>
        {f.useOtp && (
          <div className="otp">
            {field('OTP 번호', 'otp', 6, edit?.useOtp && edit.remember && edit.status !== 'login' ? '다시 인증할 때만 입력' : '인증 앱의 6자리 숫자', { inputMode: 'numeric', autoFocus: true, required: !(edit?.useOtp && edit.remember) })}
            <label className="check"><input type="checkbox" checked={f.save && f.remember} disabled={!f.save} onChange={(e) => set({ remember: e.target.checked })} />이 기기에서 다시 묻지 않기</label>
            <p className="sub hint">{!f.save ? '로그인 정보를 저장해야 고를 수 있습니다.' : f.remember ? '다음부터 OTP 없이 연결합니다.' : '앱을 켤 때마다 OTP를 묻습니다.'}</p>
          </div>
        )}
        <fieldset className="colors"><legend>아이콘 색</legend>
          {NAS_COLORS.map((c, i) => <label key={c.name} title={c.name}><input type="radio" name="color" aria-label={c.name} checked={f.color === i} onChange={() => set({ color: i })} /><span style={{ background: dark ? c.dark : c.light }} /></label>)}
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button type="button" onClick={onClose}>취소</button><button className="primary" disabled={busy}>{busy ? '연결하는 중' : '연결'}</button></div>
      </form>
    </Modal>
  )
}

function Preview({ k, split }: { k: ThemeKey; split?: ThemeKey }) {
  const one = (t: (typeof THEMES)[ThemeKey]) => (
    <span className="pv" style={{ background: t.surface }}><span style={{ background: t.side }} /><span><i style={{ background: t.sel, borderRadius: t.r }} /><i style={{ background: t.track }} /><i style={{ background: t.track }} /></span></span>
  )
  return <span className="preview" aria-hidden="true" style={{ borderRadius: THEMES[k].rl }}>{one(THEMES[k])}{split && one(THEMES[split])}</span>
}
/** 눌러서 받고 다시 시작하는 버튼. 새 버전이 없으면 보이지 않는다 */
export function UpdateButton({ update: u }: { update: UpdateView }) {
  if (!['available', 'downloading', 'ready', 'installing'].includes(u.phase)) return null
  const label = u.phase === 'downloading' ? `업데이트 받는 중 ${u.progress ?? 0}%` : u.phase === 'installing' ? '다시 시작하는 중' : u.phase === 'ready' ? '다시 시작해 업데이트' : `${u.next} 버전으로 업데이트`
  return <button type="button" className="primary" disabled={u.phase === 'downloading' || u.phase === 'installing'} onClick={() => void window.nas.runUpdate()}>{label}</button>
}

export function SettingsDialog({ settings, update, dark, set, onClose }: { settings: Settings; update: UpdateView; dark: boolean; set: (p: Partial<Settings>) => void; onClose: () => void }) {
  const platform = window.nas.platform
  const now = themeKey(settings.skin, dark, platform)
  const flip = (k: ThemeKey, to: 'light' | 'dark') => k.replace(/light|dark/, to) as ThemeKey
  const skins: [Settings['skin'], string][] = [['auto', '자동'], ['win', 'Windows 11'], ['mac', 'Mac']]
  const modes: [Settings['mode'], string][] = [['system', '시스템 설정'], ['light', '라이트'], ['dark', '다크']]
  return (
    <Modal title="설정" onClose={onClose} width={560}>
      <fieldset><legend>스타일</legend>
        {skins.map(([v, label]) => <label key={v} className="option"><Preview k={themeKey(v, dark, platform)} /><span><input type="radio" name="skin" checked={settings.skin === v} onChange={() => set({ skin: v })} />{label}</span></label>)}
      </fieldset>
      <fieldset><legend>밝기</legend>
        {modes.map(([v, label]) => <label key={v} className="option">{v === 'system' ? <Preview k={flip(now, 'light')} split={flip(now, 'dark')} /> : <Preview k={flip(now, v)} />}<span><input type="radio" name="mode" checked={settings.mode === v} onChange={() => set({ mode: v })} />{label}</span></label>)}
      </fieldset>
      {platform !== 'darwin' && <label className="check"><input type="checkbox" checked={settings.closeToTray} onChange={(e) => set({ closeToTray: e.target.checked })} />창을 닫으면 종료하지 않고 트레이로 보내기</label>}
      <div className="version">
        <span>버전 {update.current}</span>
        <span className={update.error ? 'error' : 'sub'} role="status">{update.error ?? (update.phase === 'latest' ? '최신 버전입니다' : update.phase === 'checking' ? '확인하는 중' : update.manual && update.phase === 'available' ? '내려받는 페이지를 엽니다' : '')}</span>
        {['idle', 'latest', 'checking'].includes(update.phase) ? <button type="button" disabled={update.phase === 'checking'} onClick={() => void window.nas.checkUpdate()}>업데이트 확인</button> : <UpdateButton update={update} />}
      </div>
      <div className="actions"><button type="button" className="primary" onClick={onClose}>완료</button></div>
    </Modal>
  )
}
