import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Certificate, ConnectionView, Nearby, Policy, UpdateView } from '../shared/api.ts'
import { addressText, portIn, quickConnect, type Protocol } from '../shared/address.ts'
import { CLOUDS, googleClient, REDIRECT, type CloudKind } from '../shared/cloud.ts'
import { OtpInput } from './OtpInput.tsx'
import { Check, IconButton, Modal, withCopy } from './ui.tsx'
import { Icon } from './icons.tsx'
import { freeColor, NAS_COLORS } from '../shared/themes.ts'
import { t } from '../shared/i18n.ts'

export function ConfirmDialog({ title, text, action, danger, onYes, onClose }: { title: string; text: string; action: string; danger?: boolean; onYes: () => void; onClose: () => void }) {
  return (
    <Modal title={title} warn={danger} onClose={onClose}>
      <p>{text}</p>
      <div className="actions">
        <button type="button" onClick={onClose} autoFocus>{t('취소')}</button>
        <button type="button" className={danger ? 'danger' : 'primary'} onClick={() => { onClose(); onYes() }}>{action}</button>
      </div>
    </Modal>
  )
}

export function NameDialog({ title, initial, action, isDir, warnExt, onSubmit, onClose }: { warnExt?: boolean; title: string; initial: string; action: string; isDir: boolean; onSubmit: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const warned = useRef('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const dot = isDir ? -1 : initial.lastIndexOf('.')
    input.current!.focus()
    input.current!.setSelectionRange(0, dot > 0 ? dot : initial.length)
  }, [initial, isDir])
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return setError(t('이름을 입력하세요'))
    if (n === initial && action !== t('만들기')) return onClose()
    const ext = (x: string) => /[^.]\.([^.]*)$/.exec(x)?.[1]?.toLowerCase() ?? ''
    if (warnExt && !isDir && ext(n) !== ext(initial) && warned.current !== n) {
      warned.current = n
      return setError(t('확장명이 바뀌면 파일을 열지 못할 수 있습니다. 그래도 바꾸려면 \'{0}\'을 한 번 더 누르세요', action))
    }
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
        <label>{t('이름')}<input ref={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={255} spellCheck={false} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button type="button" onClick={onClose}>{t('취소')}</button><button className="primary" disabled={busy}>{action}</button></div>
      </form>
    </Modal>
  )
}

export function ConflictDialog({ names, keep, onPick, onClose }: { names: string[]; keep: boolean; onPick: (p: Policy) => void; onClose: () => void }) {
  const pick = (p: Policy) => () => { onClose(); onPick(p) }
  return (
    <Modal warn title={t('같은 이름이 이미 있습니다')} onClose={onClose}>
      <ul className="names">{names.slice(0, 5).map((n) => <li key={n}>{n}</li>)}{names.length > 5 && <li>{t('외 {0}개', names.length - 5)}</li>}</ul>
      <p className="sub">{t('폴더는 안의 파일끼리 비교해 합칩니다. 덮어쓴 파일은 되돌릴 수 없습니다.')}</p>
      <div className="actions">
        <button type="button" onClick={onClose} autoFocus>{t('취소')}</button>
        <button type="button" data-tip={t('같은 이름은 그대로 두고 나머지만 옮깁니다')} onClick={pick('skip')}>{t('건너뛰기')}</button>
        {keep && <button type="button" data-tip={t('이름에 번호를 붙여 함께 둡니다')} onClick={pick('keep')}>{t('둘 다 유지')}</button>}
        <button type="button" className="danger" data-tip={t('원래 파일을 새 파일로 바꿉니다. 되돌릴 수 없습니다')} onClick={pick('overwrite')}>{t('덮어쓰기')}</button>
      </div>
    </Modal>
  )
}

type Kind = 'nas' | CloudKind
/** 새로 추가할 때 NAS와 클라우드 중에 고르고, 클라우드면 서비스를 고른다. 고른 것 옆의 물음표로 등록 방법을 연다 */
function KindPick({ kind, onKind, onHelp }: { kind: Kind; onKind: (k: Kind) => void; onHelp: (k: Kind) => void }) {
  const [last, setLast] = useState<CloudKind>(kind === 'nas' ? 'onedrive' : kind)
  const cloud = (k: CloudKind) => { setLast(k); onKind(k) }
  return (
    <>
      <fieldset className="protocol"><legend>{t('종류')}</legend>
        <span className="pick"><label className="check"><input type="radio" name="kind" checked={kind === 'nas'} onChange={() => onKind('nas')} />Synology NAS</label>{kind === 'nas' && <HelpButton label={t('NAS 추가 방법')} onClick={() => onHelp('nas')} />}</span>
        <label className="check"><input type="radio" name="kind" checked={kind !== 'nas'} onChange={() => onKind(last)} />{t('클라우드')}</label>
      </fieldset>
      {kind !== 'nas' && (
        <fieldset className="protocol"><legend>{t('서비스')}</legend>
          {(Object.entries(CLOUDS) as [CloudKind, (typeof CLOUDS)[CloudKind]][]).map(([v, c]) => (
            <span key={v} className="pick"><label className="check"><input type="radio" name="cloud" checked={kind === v} onChange={() => cloud(v)} />{c.name}</label>{kind === v && <HelpButton label={t('{0} 등록 방법', c.name)} onClick={() => onHelp(v)} />}</span>
          ))}
        </fieldset>
      )}
    </>
  )
}
const HelpButton = ({ label, onClick }: { label: string; onClick: () => void }) => <IconButton icon="help" label={label} size={16} className="helpme" onClick={onClick} />
function ColorPick({ color, dark, onColor }: { color: number; dark: boolean; onColor: (c: number) => void }) {
  return (
    <fieldset className="colors"><legend>{t('아이콘 색')}</legend>
      {NAS_COLORS.map((c, i) => <label key={c.name} data-tip={t(c.name)}><input type="radio" name="color" aria-label={t(c.name)} checked={color === i} onChange={() => onColor(i)} /><span style={{ background: dark ? c.dark : c.light }} /></label>)}
    </fieldset>
  )
}

type DialogProps = { edit?: ConnectionView; others: ConnectionView[]; dark: boolean; onDone: (id: string) => void; onClose: () => void; /** 도움말의 등록 방법을 연다 */ onHelp: (k: Kind) => void }

/** 클라우드: 기본 브라우저에서 로그인하면 돌아와 연결된다 */
function CloudDialog({ kind, edit, others, dark, onKind, onHelp, onDone, onClose }: DialogProps & { kind: CloudKind; onKind: (k: Kind) => void }) {
  const info = CLOUDS[kind]
  const [f, setF] = useState({ name: edit?.name ?? '', clientId: edit?.clientId ?? others.find((c) => c.cloud === kind && c.clientId)?.clientId ?? '', clientSecret: '', color: edit?.color ?? freeColor(others.map((c) => c.color)) })
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  const json = useRef<HTMLInputElement>(null)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; void window.nas.cancelLogin() }
  }, [])
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }))
  const run = async (login: boolean) => {
    setBusy(true)
    setWaiting(login)
    setError('')
    try {
      const r = await window.nas.cloudLogin({ ...(edit ? { id: edit.id } : {}), kind, name: f.name, clientId: f.clientId.trim(), ...(f.clientSecret ? { clientSecret: f.clientSecret } : {}), color: f.color, login })
      if (!alive.current) return
      if (r.ok) return onDone(r.id)
      setError(r.message)
    } catch (e) {
      if (alive.current) setError((e as Error).message)
    }
    if (alive.current) { setBusy(false); setWaiting(false) }
  }
  if (waiting) {
    return (
      <Modal title={t('브라우저에서 로그인하세요')} onClose={() => void window.nas.cancelLogin()}>
        <p>{t('{0} 로그인 페이지를 기본 브라우저에 열었습니다. 로그인하고 권한을 허락하면 자동으로 돌아옵니다.', info.name)}</p>
        <div className="actions"><button type="button" onClick={() => void window.nas.cancelLogin()} autoFocus>{t('취소')}</button></div>
      </Modal>
    )
  }
  const changed = !!edit && f.clientId.trim() !== edit.clientId
  return (
    <Modal title={edit ? t('{0} 연결 정보', info.name) : t('드라이브 추가')} onClose={onClose}>
      <p className="sub">{t('개인 계정만 연결합니다. 회사나 학교 계정은 쓸 수 없습니다.')}</p>
      <form onSubmit={(e) => { e.preventDefault(); void run(true) }}>
        <div className="fields">
          {!edit && <KindPick kind={kind} onKind={onKind} onHelp={onHelp} />}
          <label style={{ gridColumn: 'span 6' }}>{t('표시 이름')}<input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={info.name} autoComplete="off" spellCheck={false} autoFocus={!edit} /></label>
          <label style={{ gridColumn: `span ${info.secret ? 3 : 6}` }}>{info.appKey ? t('앱 키') : t('클라이언트 ID')}<input value={f.clientId} onChange={(e) => set({ clientId: e.target.value })} required autoComplete="off" spellCheck={false} /></label>
          {info.secret && <label style={{ gridColumn: 'span 3' }}>{t('클라이언트 비밀키')}<input type="password" value={f.clientSecret} onChange={(e) => set({ clientSecret: e.target.value })} placeholder={edit && !changed ? t('바꿀 때만 입력') : ''} required={!edit || changed} autoComplete="off" /></label>}
          {kind === 'google' && <p className="sub hint" style={{ gridColumn: 'span 6' }}><button type="button" className="link" onClick={() => json.current?.click()}>{t('Google에서 받은 JSON 파일에서 가져오기')}</button><input ref={json} type="file" accept=".json,application/json" hidden onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void file.text().then((text) => {
              const c = file.size <= 64 * 1024 ? googleClient(text) : undefined
              if (c) { set(c); setError('') } else setError(t('Google에서 받은 OAuth 클라이언트 JSON 파일이 아닙니다'))
            }, () => setError(t('파일을 읽지 못했습니다')))
          }} /></p>}
          <p className="sub hint">{withCopy(t('{0}에 직접 등록한 앱의 값입니다. 등록할 때 돌아올 주소는 {1} 로 넣으세요.', info.name, REDIRECT), REDIRECT, t('눌러서 복사'), t('복사했습니다'))} <button type="button" className="link" onClick={() => onHelp(kind)}>{t('등록 방법 보기')}</button></p>
        </div>
        <ColorPick color={f.color} dark={dark} onColor={(color) => set({ color })} />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t('취소')}</button>
          {edit && <button type="button" disabled={busy || changed} onClick={() => void run(false)}>{t('저장')}</button>}
          <button className="primary" disabled={busy}>{edit ? t('다시 로그인') : t('브라우저로 로그인')}</button>
        </div>
      </form>
    </Modal>
  )
}

export function ConnectDialog(p: DialogProps) {
  const [kind, setKind] = useState<Kind>(p.edit?.cloud ?? 'nas')
  return kind === 'nas' ? <NasDialog {...p} onKind={setKind} /> : <CloudDialog key={kind} {...p} kind={kind} onKind={setKind} />
}

/** 같은 네트워크의 Synology NAS를 찾아 고르면 주소를 채운다 */
function Nearby({ onPick }: { onPick: (n: Nearby) => void }) {
  const [found, setFound] = useState<Nearby[]>()
  const [busy, setBusy] = useState(false)
  const look = () => {
    setBusy(true)
    void window.nas.discoverNas().then(setFound, () => setFound([])).finally(() => setBusy(false))
  }
  return (
    <div className="nearby" style={{ gridColumn: 'span 6' }}>
      <button type="button" disabled={busy} onClick={look}><Icon name="search" size={14} />{busy ? t('찾는 중') : t('네트워크에서 NAS 찾기')}</button>
      {found && !busy && (found.length
        ? <ul aria-label={t('찾은 NAS')}>{found.map((n) => <li key={`${n.host}-${n.name}`}><button type="button" className="plain" onClick={() => onPick(n)}><b>{n.name}</b><span className="sub">{[n.model, n.host].filter(Boolean).join(' · ')}</span></button></li>)}</ul>
        : <p className="sub hint">{t('찾지 못했습니다. 같은 네트워크에 있는지, DSM의 파일 서비스 고급 설정에서 Bonjour 서비스 검색이 켜져 있는지 확인하세요.')}</p>)}
    </div>
  )
}

function NasDialog({ edit, others, dark, onDone, onClose, onKind, onHelp }: DialogProps & { onKind: (k: Kind) => void }) {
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
    if (f.useOtp && f.otp && f.otp.length < 6) return setError(t('OTP 6자리를 모두 입력하세요'))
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
      <Modal title={cert.changed ? t('NAS의 인증서가 바뀌었습니다') : t('NAS의 인증서를 확인하세요')} onClose={onClose}>
        <p>{cert.changed
          ? t('인증서를 새로 만든 적이 없다면 다른 장비가 NAS인 척하는 것일 수 있습니다. 확실하지 않으면 취소하세요.')
          : t('공인 인증서가 아니라서 자동으로 확인할 수 없습니다. 내 NAS가 맞으면 이 인증서만 신뢰합니다.')}</p>
        <dl className="cert"><dt>{t('주소')}</dt><dd>{f.host}</dd><dt>{t('이름')}</dt><dd>{cert.subject || t('없음')}</dd><dt>{t('만료')}</dt><dd>{cert.validTo}</dd><dt>SHA-256</dt><dd className="mono">{cert.fingerprint}</dd></dl>
        <div className="actions">
          <button type="button" onClick={onClose} autoFocus>{t('취소')}</button>
          <button type="button" className={cert.changed ? 'danger' : 'primary'} onClick={() => { approved.current = cert.fingerprint; setCert(undefined); void connect() }}>{t('이 인증서 신뢰')}</button>
        </div>
      </Modal>
    )
  }
  const field = (label: string, key: 'name' | 'host' | 'port' | 'account' | 'password', span: number, hint: string, extra: object = {}) => (
    <label style={{ gridColumn: `span ${span}` }}>{label}
      <input value={f[key]} onChange={(e) => {
        // 승인은 그 주소와 포트에만 유효하다
        if (key === 'host' || key === 'port') approved.current = undefined
        // 브라우저에서 복사한 주소를 그대로 붙여 넣어도 된다
        const v = e.target.value
        if (key !== 'host') return set({ [key]: v })
        const quick = quickConnect(v)
        if (quick) return set({ protocol: 'quickconnect', host: quick })
        const url = /^(https?):\/\/([^/]*)/i.exec(v.trim())
        if (!url) return set({ host: v })
        const protocol = url[1]!.toLowerCase() as Protocol
        const port = protocol === 'http' ? portIn(url[2]!) : undefined
        set({ protocol, host: port ? url[2]!.replace(/:\d+$/, '') : url[2]!, ...(port ? { port: String(port) } : {}) })
      }} placeholder={hint} autoComplete="off" spellCheck={false} {...extra} />
    </label>
  )
  return (
    <Modal title={edit ? t('NAS 연결 정보') : t('드라이브 추가')} onClose={onClose}>
      <p className="sub">{t('Synology DSM 7 이상에 연결합니다.')}</p>
      <form onSubmit={(e) => { e.preventDefault(); void connect() }}>
        <div className="fields">
          {!edit && <KindPick kind="nas" onKind={onKind} onHelp={onHelp} />}
          {field(t('표시 이름'), 'name', 6, t('예: 집 NAS'), { autoFocus: !edit })}
          <fieldset className="protocol"><legend>{t('연결 방식')}</legend>
            {([['https', 'https'], ['http', 'http'], ['quickconnect', 'QuickConnect']] as const).map(([v, text]) => <label key={v} className="check"><input type="radio" name="protocol" checked={f.protocol === v} onChange={() => { approved.current = undefined; set({ protocol: v }) }} />{text}</label>)}
          </fieldset>
          {field(f.protocol === 'quickconnect' ? 'QuickConnect ID' : t('주소'), 'host', f.protocol === 'http' ? 4 : 6, { https: t('예: nas.example.com, mynas.synology.me:5001'), http: t('예: 192.168.0.10'), quickconnect: t('예: mynas') }[f.protocol], { required: true })}
          {f.protocol === 'http' && field(t('포트'), 'port', 2, '5000', { required: true, inputMode: 'numeric' })}
          <p className="sub hint">{f.protocol === 'https' ? t('포트를 적지 않으면 443과 5001 중 DSM이 있는 쪽을 찾습니다. 다른 포트는 주소 뒤에 :번호로 적으세요.') : f.protocol === 'quickconnect' ? t('집에서는 바로, 밖에서는 필요할 때 Synology 릴레이로 연결합니다. 릴레이는 느릴 수 있습니다.') : t('비밀번호와 파일이 암호화되지 않습니다. 집이나 사무실 안의 네트워크에서만 쓰세요.')}</p>
          {!edit && <Nearby onPick={(n) => { approved.current = undefined; set({ ...(n.https ? { protocol: 'https', host: `${n.host}:${n.https}` } : { protocol: 'http', host: n.host, port: String(n.http ?? 5000) }), ...(f.name ? {} : { name: n.name }) }) }} />}
          {field(t('계정'), 'account', 3, t('DSM 계정'), { required: true })}
          {field(t('비밀번호'), 'password', 3, edit?.save ? t('바꿀 때만 입력') : '', { type: 'password', autoFocus: !!edit })}
        </div>
        <Check on={f.save} onChange={(save) => set({ save })}>{t('로그인 정보 저장')}</Check>
        <Check on={f.useOtp} onChange={(useOtp) => set({ useOtp, otp: '' })}>{t('OTP 사용')}</Check>
        {f.useOtp && (
          <div className="otp">
            <OtpInput value={f.otp} onChange={(otp) => set({ otp })} required={!(edit?.useOtp && edit.remember)} hint={edit?.useOtp && edit.remember && edit.status !== 'login' ? t('다시 인증할 때만 입력하세요') : t('인증 앱에 나온 6자리 숫자를 입력하세요')} />
            <Check on={f.save && f.remember} disabled={!f.save} onChange={(remember) => set({ remember })}>{t('이 기기에서 다시 묻지 않기')}</Check>
            <p className="sub hint">{!f.save ? t('로그인 정보를 저장해야 고를 수 있습니다.') : f.remember ? t('다음부터 OTP 없이 연결합니다.') : t('앱을 켤 때마다 OTP를 묻습니다.')}</p>
          </div>
        )}
        <ColorPick color={f.color} dark={dark} onColor={(color) => set({ color })} />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button type="button" onClick={onClose}>{t('취소')}</button><button className="primary" disabled={busy}>{busy ? t('연결하는 중') : t('연결')}</button></div>
      </form>
    </Modal>
  )
}

/** 눌러서 받고 다시 시작하는 버튼. 새 버전이 없으면 보이지 않는다 */
export function UpdateButton({ update: u }: { update: UpdateView }) {
  if (!['available', 'downloading', 'ready', 'installing'].includes(u.phase)) return null
  const label = u.phase === 'downloading' ? t('업데이트 받는 중 {0}%', u.progress ?? 0) : u.phase === 'installing' ? t('다시 시작하는 중') : u.phase === 'ready' ? t('다시 시작해 업데이트') : t('{0} 버전으로 업데이트', u.next)
  return <button type="button" className="primary" disabled={u.phase === 'downloading' || u.phase === 'installing'} onClick={() => void window.nas.runUpdate()}>{label}</button>
}
