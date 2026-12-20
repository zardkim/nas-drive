import { useEffect, useRef, useState } from 'react'

// 메뉴 항목은 글자가 다 보이고, 풍선이 아래 항목을 가리므로 뺀다
const WITH_TIP = '[data-tip],button:not([role=menuitem]),select,input,summary,progress'
/** 따로 적은 설명이 없으면 이름표나 보이는 글자를 쓴다 */
function words(e: HTMLElement): string {
  const label = (e as HTMLInputElement).labels?.[0]
  return (e.dataset.tip ?? e.getAttribute('aria-label') ?? (label ? label.innerText : e.matches('input') ? (e as HTMLInputElement).placeholder : e.innerText)).trim()
}

/** 모든 단추와 칸의 설명 풍선. 마우스를 잠시 멈추거나 Tab 키로 옮겨 가면 나온다 */
export function Tooltips() {
  const ref = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const target = useRef<HTMLElement | undefined>(undefined)
  useEffect(() => {
    let timer = 0
    let tabbed = false
    let quiet: HTMLElement | undefined // 누른 단추는 마우스가 떠날 때까지 다시 설명하지 않는다
    let [x, y] = [-1, -1]
    const hide = () => {
      clearTimeout(timer)
      target.current = undefined
      setText('')
    }
    const plan = (e: HTMLElement | undefined, wait: number) => {
      if (e === target.current) return
      hide()
      if (!e || e === quiet) return
      target.current = e
      timer = window.setTimeout(() => e.isConnected && setText(words(e)), wait)
    }
    const find = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>(WITH_TIP) ?? undefined
    const move = (e: PointerEvent) => {
      // 화면이 바뀌어 마우스 아래에 새 단추가 온 것은 사람이 움직인 것이 아니다
      if (e.clientX === x && e.clientY === y) return
      ;[x, y] = [e.clientX, e.clientY]
      const t = e.buttons ? undefined : find(e)
      if (t !== quiet) quiet = undefined
      plan(t, 500)
    }
    const press = (e: Event) => { quiet = find(e); hide() }
    const key = (e: KeyboardEvent) => { tabbed = e.key === 'Tab'; hide() }
    const focus = (e: FocusEvent) => { if (tabbed) plan(find(e), 300); tabbed = false }
    const on = { capture: true, passive: true }
    document.addEventListener('pointermove', move, on)
    document.addEventListener('pointerdown', press, on)
    document.addEventListener('keydown', key, on)
    document.addEventListener('focusin', focus, on)
    document.addEventListener('scroll', hide, on)
    document.documentElement.addEventListener('pointerleave', hide)
    addEventListener('blur', hide)
    return () => {
      hide()
      document.removeEventListener('pointermove', move, on)
      document.removeEventListener('pointerdown', press, on)
      document.removeEventListener('keydown', key, on)
      document.removeEventListener('focusin', focus, on)
      document.removeEventListener('scroll', hide, on)
      document.documentElement.removeEventListener('pointerleave', hide)
      removeEventListener('blur', hide)
    }
  }, [])
  useEffect(() => {
    const [tip, e] = [ref.current!, target.current]
    if (!text || !e) return tip.hidePopover()
    tip.showPopover() // 열려 있는 대화상자보다 위에 보인다
    const [a, b] = [e.getBoundingClientRect(), tip.getBoundingClientRect()]
    const below = a.bottom + 6
    tip.style.left = `${Math.max(6, Math.min(a.left + a.width / 2 - b.width / 2, innerWidth - b.width - 6))}px`
    tip.style.top = `${below + b.height + 6 <= innerHeight ? below : Math.max(6, a.top - b.height - 6)}px`
  }, [text])
  return <div ref={ref} popover="manual" role="tooltip" className="tooltip">{text}</div>
}
