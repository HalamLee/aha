import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Icon } from './Icon'

/**
 * 하나만 고르는 드롭다운(소식 뉴스레터·매체 필터, 채용공고 정렬). 기본 선택 상자 대신 채용 필터 버튼(JobFilters)과 같은 모양으로 그려요.
 * 첫 항목이 기본값이고, 다른 값을 고르면 버튼 테두리가 진해져요. 핸드폰에서는 화면 아래에서 올라오는 시트로 열려요.
 */
export default function Dropdown({ label, value, options, onChange, align = 'left', disabled = false, marks = true, up = false }: {
  label: string
  value: string
  options: [value: string, name: string][]
  onChange: (value: string) => void
  align?: 'left' | 'right'
  disabled?: boolean
  /** 화면 아래쪽(쪽 나누기)에서는 목록을 위로 열어요 */
  up?: boolean
  /** 첫 항목(기본값)이 아닌 걸 고르면 버튼 테두리를 진하게 해요. 정렬·개수처럼 "켜진 필터"가 아닌 선택은 false */
  marks?: boolean
}) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const cur = options.find(([v]) => v === value) ?? options[0]

  const items = () => [...(panel.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])]
  const close = (refocus: boolean) => { setOpen(false); if (refocus) trigger.current?.focus() }
  const pick = (v: string) => { close(true); if (v !== cur?.[0]) onChange(v) }

  // 열리면 고른 항목(없으면 첫 항목)으로 포커스를 옮겨 바로 키보드로 쓸 수 있게
  useEffect(() => {
    if (!open) return
    const all = items()
    ;(all.find((b) => b.getAttribute('aria-selected') === 'true') ?? all[0])?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', out)
    return () => document.removeEventListener('mousedown', out)
  }, [open])

  const onTriggerKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true) }
  }
  const onListKey = (e: KeyboardEvent) => {
    const all = items()
    const i = all.indexOf(document.activeElement as HTMLButtonElement)
    const go = (n: number) => { e.preventDefault(); all[Math.min(Math.max(n, 0), all.length - 1)]?.focus() }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(all.length - 1)
    else if (e.key === 'Escape') { e.preventDefault(); close(true) }
    else if (e.key === 'Tab') close(false)
  }

  return (
    <div className={`dd${align === 'right' ? ' right' : ''}${up ? ' up' : ''}`} ref={wrap}>
      <button type="button" ref={trigger} className={`dd-btn${marks && cur && cur[0] !== options[0]?.[0] ? ' on' : ''}`} aria-label={label} disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => setOpen(!open)} onKeyDown={onTriggerKey}>
        <span>{cur?.[1]}</span><Icon name="chevron-down" size="sm" />
      </button>
      {open && (
        <>
          <div className="dd-dim" onClick={() => close(true)} />
          <div ref={panel} className="dd-panel" role="listbox" aria-label={label} onKeyDown={onListKey}>
            <div className="dd-sheet-title">{label}</div>
            {options.map(([v, name]) => (
              <button type="button" key={v} role="option" aria-selected={v === cur?.[0]} className="dd-opt" onClick={() => pick(v)}>
                <span>{name}</span>{v === cur?.[0] && <Icon name="check" size="sm" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
