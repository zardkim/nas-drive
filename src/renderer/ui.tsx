// 여러 화면이 같이 쓰는 부품. 모양은 style.css, 글자는 부르는 쪽이 정한다.
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type DOMAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Icon, type IconName } from './icons.tsx'

export const count = (n: number): string => n.toLocaleString('ko-KR')

/** 조건에 맞는지 계속 지켜본다. 예: useMedia('(min-width: 1081px)') */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const look = () => setOn(m.matches)
    m.addEventListener('change', look)
    return () => m.removeEventListener('change', look)
  }, [query])
  return on
}

// ---- 단추와 칸 ----

/** 그림만 있는 단추. 화면 읽기와 설명 풍선에 쓸 이름을 반드시 적는다 */
export function IconButton({ icon, label, tip = label, size, className = '', children, ...rest }: { icon: IconName; label: string; tip?: string; size?: number } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'>) {
  return <button type="button" className={`plain square ${className}`.trim()} aria-label={label} data-tip={tip} {...rest}><Icon name={icon} size={size} />{children}</button>
}

/** 누르면 클립보드에 복사되는 글자. tip은 누르기 전, done은 복사한 뒤의 설명이다 */
export function CopyText({ value, tip, done }: { value: string; tip: string; done: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(id)
  }, [copied])
  return (
    <button type="button" className="copytext" data-tip={copied ? done : tip} onClick={() => void window.nas.copyText(value).then(() => setCopied(true), () => {})}>
      <code>{value}</code><Icon name={copied ? 'check' : 'copy'} size={12} /><span className="sronly" aria-live="polite">{copied ? done : ''}</span>
    </button>
  )
}
/** 문장 속의 value를 복사 단추로 바꾼다 */
export const withCopy = (text: string, value: string, tip: string, done: string): ReactNode =>
  text.split(value).flatMap((part, i) => (i ? [<CopyText key={i} value={value} tip={tip} done={done} />, part] : [part]))

/** 여럿 중 하나를 고르는 단추 묶음 */
export function Segmented<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: { value: V; label: string; icon?: IconName; tip?: string }[]; onChange: (v: V) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} aria-label={o.icon && o.label} data-tip={o.tip} onClick={() => onChange(o.value)}>{o.icon ? <Icon name={o.icon} size={16} /> : o.label}</button>)}
    </div>
  )
}

export function Check({ on, onChange, disabled, children }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; children: ReactNode }) {
  return <label className="check"><input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />{children}</label>
}

// ---- 대화상자 ----

/** 모든 대화상자의 바탕. Esc로 닫히고, 안에서 누른 키가 뒤의 파일 목록으로 가지 않는다 */
export function Dialog({ label, className, style, onClose, onKey, children }: { label: string; className?: string; style?: CSSProperties; onClose: () => void; onKey?: (e: KeyboardEvent) => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return <dialog ref={ref} className={className} style={style} aria-label={label} onKeyDown={(e) => { e.stopPropagation(); onKey?.(e) }} onCancel={(e) => { e.preventDefault(); onClose() }}>{children}</dialog>
}

/** 제목과 내용이 있는 작은 창 */
export function Modal({ title, onClose, children, warn }: { title: string; /** 되돌릴 수 없는 일을 묻는다 */ warn?: boolean; onClose: () => void; children: ReactNode }) {
  return <Dialog label={title} style={{ width: 460 }} onClose={onClose}><h2 className={warn ? 'warn' : undefined}>{warn && <Icon name="warn" size={22} />}{title}</h2>{children}</Dialog>
}

/** 왼쪽에 차례, 오른쪽에 내용이 있는 큰 창. 설정과 도움말이 쓴다 */
export function PagesDialog<K extends string>({ title, navLabel, closeLabel, className = '', pages, page, onPage, onClose, children }: { title: string; navLabel: string; closeLabel: string; className?: string; pages: Record<K, { label: string; icon: IconName; /** 앞 장에 딸린 장. 들여 쓴다 */ sub?: boolean }>; page: K; onPage: (k: K) => void; onClose: () => void; children: ReactNode }) {
  const now = pages[page]
  return (
    <Dialog label={title} className={`settings ${className}`.trim()} onClose={onClose}>
      <nav aria-label={navLabel}>
        <h2>{title}</h2>
        {(Object.keys(pages) as K[]).map((k) => <button key={k} type="button" className={pages[k].sub ? 'plain sub' : 'plain'} aria-current={k === page ? 'page' : undefined} onClick={() => onPage(k)}><Icon name={pages[k].icon} size={17} />{pages[k].label}</button>)}
      </nav>
      <section aria-label={now.label}>
        <header><h2><Icon name={now.icon} size={21} />{now.label}</h2><IconButton icon="close" label={closeLabel} onClick={onClose} /></header>
        <div className="rows" key={page} tabIndex={-1}>{children}</div>
      </section>
    </Dialog>
  )
}

// ---- 설정 줄 ----

export function Badge({ icon, color }: { icon?: IconName; color?: string }) {
  return icon && <span className="badge"><Icon name={icon} size={18} color={color} /></span>
}
export function Row({ icon, color, label, hint, error, children }: { icon?: IconName; color?: string; label: string; hint?: string; error?: boolean; children: ReactNode }) {
  return <div className="setting"><Badge icon={icon} color={color} /><div className="say"><div>{label}</div>{hint && <p className={error ? 'error' : 'sub'} role={error ? 'alert' : undefined}>{hint}</p>}</div><div className="control">{children}</div></div>
}
export function Toggle({ icon, label, hint, on, onChange }: { icon?: IconName; label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="setting"><Badge icon={icon} /><div className="say"><div>{label}</div>{hint && <p className="sub">{hint}</p>}</div>
      <input type="checkbox" role="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} /></label>
  )
}

// ---- 알림과 메뉴 ----

/** 목록 대신 보여 주는 안내 */
export function Empty({ title, text, icon, children }: { title?: string; text: string; icon?: ReactNode; children?: ReactNode }) {
  return <div className="empty">{icon}{title && <h2>{title}</h2>}<p>{text}</p>{children}</div>
}

/** 끌어 놓을 수 있는 곳이 받는 이벤트 */
export type DropProps = Pick<DOMAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'>

export type NoticeKind = 'success' | 'info' | 'warn' | 'error'
const NOTICE_ICON: Record<NoticeKind, IconName> = { success: 'online', info: 'info', warn: 'warn', error: 'offline' }
/** 열려 있는 대화상자보다 위에 보이도록 popover로 띄운다 */
export function Notice({ kind, text, closeLabel, onClose }: { kind: NoticeKind; text: string; closeLabel: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current!.showPopover(), [])
  return <div ref={ref} popover="manual" className={`notice ${kind}`} role={kind === 'error' || kind === 'warn' ? 'alert' : 'status'}><Icon name={NOTICE_ICON[kind]} size={20} /><span>{text}</span><IconButton icon="close" size={14} label={closeLabel} onClick={onClose} /></div>
}

/** null은 구분선 */
export type MenuItem = { label: string; icon: IconName; keys?: string; off?: boolean; run: () => void; /** 우클릭했을 때 */ more?: (e: MouseEvent) => void } | null
export function PopupMenu({ x, y, items, label, onClose }: { x: number; y: number; items: MenuItem[]; label?: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<CSSProperties>({ left: x, top: y, visibility: 'hidden' })
  const onKey = (e: globalThis.KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); return onClose() }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const all = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
    const i = all.indexOf(document.activeElement as HTMLElement)
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
  }
  // 화면에 나타날 때는 이미 자리와 초점이 정해져 있어야 바로 누른 Esc도 듣는다
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect()
    setAt({ left: Math.max(4, Math.min(x, innerWidth - r.width - 4)), top: Math.max(4, Math.min(y, innerHeight - r.height - 4)) })
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    document.addEventListener('mousedown', out, true)
    document.addEventListener('keydown', onKey, true)
    addEventListener('blur', onClose)
    return () => {
      document.removeEventListener('mousedown', out, true)
      document.removeEventListener('keydown', onKey, true)
      removeEventListener('blur', onClose)
    }
  }, [])
  useLayoutEffect(() => { if (!at.visibility) ref.current!.querySelector<HTMLElement>('button:not(:disabled)')?.focus() }, [at])
  return (
    <div ref={ref} className="menu" role="menu" aria-label={label} style={at} onContextMenu={(e) => e.preventDefault()}>
      {items.map((m, i) => m ? <button key={i} type="button" role="menuitem" disabled={m.off} onContextMenu={m.more} onClick={() => { onClose(); m.run() }}><Icon name={m.icon} size={17} /><span className="clip">{m.label}</span><small className="clip">{m.keys}</small></button> : <hr key={i} />)}
    </div>
  )
}
