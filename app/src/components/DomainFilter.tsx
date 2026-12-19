import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

// 채용 도메인 필터: [도메인 ▾] 버튼을 누르면 목록이 펼쳐져요. 여러 개 고를 수 있고, 고른 것은 버튼 옆 칩으로 보여요.
// 핸드폰에서는 화면 아래에서 올라오는 시트로 열려요.
interface Props {
  options: [string, string][]
  counts: Record<string, number>
  value: string[]
  onChange: (next: string[]) => void
}

export default function DomainFilter({ options, counts, value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const name = (c: string) => options.find(([k]) => k === c)?.[1] ?? c
  const toggle = (c: string) => onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c])

  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc) }
  }, [open])

  return (
    <div className="dfilter" ref={wrap}>
      <button className={`dfilter-btn${value.length ? ' on' : ''}`} aria-expanded={open} aria-controls="dfilter-panel" onClick={() => setOpen(!open)}>
        도메인{value.length > 0 && <span className="dfilter-n">{value.length}</span>}<Icon name="chevron-down" size="sm" />
      </button>
      {value.map((c) => (
        <button key={c} className="dfilter-chip" onClick={() => toggle(c)} aria-label={`${name(c)} 필터 빼기`}>{name(c)}<Icon name="x" size="sm" /></button>
      ))}
      {value.length > 0 && <button className="dfilter-clear" onClick={() => onChange([])}>모두 지우기</button>}
      {open && (
        <>
          <div className="dfilter-dim" onClick={() => setOpen(false)} />
          <div id="dfilter-panel" className="dfilter-panel" role="group" aria-label="도메인 고르기">
            <div className="dfilter-head"><b>도메인</b><span>여러 개 고를 수 있어요</span></div>
            <div className="dfilter-grid">
              {options.map(([c, n]) => (
                <label key={c} className={value.includes(c) ? 'on' : ''}>
                  <input type="checkbox" checked={value.includes(c)} onChange={() => toggle(c)} />
                  <span className="dfilter-name">{n}</span><span className="dfilter-count">{counts[c] ?? 0}</span>
                </label>
              ))}
            </div>
            <div className="dfilter-foot">
              <button className="btn btn-secondary btn-sm" onClick={() => onChange([])} disabled={!value.length}>초기화</button>
              <button className="btn btn-primary btn-sm" onClick={() => setOpen(false)}>닫기</button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
