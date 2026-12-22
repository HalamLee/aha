import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'

const DELAY = 250

/**
 * 버튼 하나를 감싸 마우스를 올리거나 키보드로 옮겨 가면 이름을 띄워요. 터치에서는 띄우지 않아요.
 * 버튼이 설명을 보여 주는 용도뿐이면 tap을 켜요. 그러면 누르거나 탭해도 바로 뜨고, 바깥을 누르면 닫혀요.
 * 툴바의 overflow에 잘리지 않도록 body에 fixed로 그려요.
 */
export function Tooltip({ text, tap = false, children }: { text: string; tap?: boolean; children: ReactElement }) {
  const id = useId()
  const [anchor, setAnchor] = useState<Element | null>(null)
  const tip = useRef<HTMLSpanElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const pressed = useRef(false)

  const hide = () => { window.clearTimeout(timer.current); setAnchor(null) }
  const show = (event: SyntheticEvent<HTMLElement>) => {
    const target = event.currentTarget.firstElementChild
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setAnchor(target), DELAY)
  }

  const open = (event: SyntheticEvent<HTMLElement>) => { window.clearTimeout(timer.current); setAnchor(event.currentTarget.firstElementChild) }

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useLayoutEffect(() => {
    const el = tip.current
    if (!anchor || !el) return
    const rect = anchor.getBoundingClientRect()
    const above = rect.top - el.offsetHeight - 6
    el.style.top = `${above >= 8 ? above : rect.bottom + 6}px`
    const left = rect.left + (rect.width - el.offsetWidth) / 2
    el.style.left = `${Math.max(8, Math.min(left, window.innerWidth - el.offsetWidth - 8))}px`
    // 이름과 같은 글은 화면 낭독기가 두 번 읽지 않게 설명으로 잇지 않아요.
    if (anchor.getAttribute('aria-label') !== text) anchor.setAttribute('aria-describedby', id)
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation() // 첫 ESC는 툴팁만 닫아요.
      hide()
    }
    // iOS Safari는 탭한 버튼에 초점을 주지 않아서 blur만으로는 닫히지 않아요.
    const outside = (event: Event) => { if (!anchor.contains(event.target as Node)) hide() }
    document.addEventListener('keydown', escape, true)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      anchor.removeAttribute('aria-describedby')
      document.removeEventListener('keydown', escape, true)
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [anchor, text, id])

  return (
    <span className="tooltip-anchor"
      onPointerEnter={(event) => { if (event.pointerType !== 'touch') show(event) }}
      onPointerLeave={() => { pressed.current = false; hide() }}
      onPointerDown={() => { pressed.current = true; if (!tap) hide() }}
      onClick={tap ? open : undefined}
      onFocus={(event) => { if (!pressed.current) show(event) }}
      onBlur={() => { pressed.current = false; hide() }}
      onKeyDown={() => { pressed.current = false }}>
      {children}
      {anchor && createPortal(<span ref={tip} id={id} role="tooltip" className="tooltip">{text}</span>, document.body)}
    </span>
  )
}
