import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react'
import { t } from '../shared/i18n.ts'

const N = 6
const digits = (s: string) => s.normalize('NFKC').replace(/\D/g, '')

/** 숫자 하나에 한 칸. 입력하면 다음 칸으로 가고, 여섯 자리를 한 번에 붙여 넣어도 된다 */
export function OtpInput({ value, onChange, required, hint }: { value: string; onChange: (v: string) => void; required: boolean; hint: string }) {
  const box = useRef<(HTMLInputElement | null)[]>([])
  // 칸을 옮기는 일은 화면이 다시 그려지기 전에 일어난다. 그래서 최신 값을 따로 들고 있다
  const now = useRef(value)
  now.current = value
  const change = (v: string) => { now.current = v; onChange(v) }
  const focus = (i: number) => { const e = box.current[Math.max(0, Math.min(i, N - 1))]; e?.focus(); e?.select() }
  // 틀려서 비워지면 처음 칸부터 다시 입력한다
  useEffect(() => { if (!value) focus(0) }, [!value])
  const put = (i: number, typed: string) => {
    const d = digits(typed)
    if (!d) return
    const at = Math.min(i, now.current.length)
    change((now.current.slice(0, at) + d + now.current.slice(at + d.length)).slice(0, N))
    focus(at + d.length)
  }
  const onKey = (i: number) => (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const at = e.key === 'Backspace' && !now.current[i] ? i - 1 : i
    if (/^\d$/.test(e.key)) put(i, e.key)
    else if (e.key === 'Backspace' || e.key === 'Delete') {
      change(now.current.slice(0, Math.max(0, at)) + now.current.slice(at + 1))
      focus(at)
    } else if (e.key === 'ArrowLeft') focus(i - 1)
    else if (e.key === 'ArrowRight') focus(Math.min(i + 1, now.current.length))
    else return
    e.preventDefault()
  }
  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault()
    const d = digits(e.clipboardData.getData('text')).slice(0, N)
    if (!d) return
    change(d)
    focus(d.length)
  }
  return (
    <div className="otpbox" role="group" aria-label={t('OTP 번호')}>
      <span>{t('OTP 번호')}</span>
      <div>{Array.from({ length: N }, (_, i) => (
        <input key={i} ref={(e) => { box.current[i] = e }} aria-label={t('{0}번째 숫자', i + 1)} inputMode="numeric" autoComplete={i ? 'off' : 'one-time-code'} required={required} value={value[i] ?? ''}
          onKeyDown={onKey(i)} onPaste={onPaste} onFocus={(e) => (i > now.current.length ? focus(now.current.length) : e.target.select())}
          onChange={(e) => put(i, value[i] && e.target.value.length > 1 ? e.target.value.replace(value[i]!, '') : e.target.value)} />
      ))}</div>
      <p className="sub hint">{hint}</p>
    </div>
  )
}
