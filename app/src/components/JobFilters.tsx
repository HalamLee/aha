import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

// 채용공고 목록 필터(도메인·경력·지역): 버튼을 누르면 목록이 펼쳐져요. 여러 개 고를 수 있고, 고른 것은 버튼 옆 칩으로 보여요.
// 핸드폰에서는 화면 아래에서 올라오는 시트로 열려요.
export interface FilterGroup {
  key: string
  label: string
  options: [string, string][]
  counts: Record<string, number>
  value: string[]
}

interface Props {
  groups: FilterGroup[]
  onChange: (key: string, next: string[]) => void
  onClear: () => void
}

export default function JobFilters({ groups, onChange, onClear }: Props) {
  const [open, setOpen] = useState<string | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const toggle = (g: FilterGroup, c: string) => onChange(g.key, g.value.includes(c) ? g.value.filter((x) => x !== c) : [...g.value, c])

  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => { if (!(e.target as Element).closest('.dfilter-one') || !wrap.current?.contains(e.target as Node)) setOpen(null) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }
    document.addEventListener('mousedown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc) }
  }, [open])

  return (
    <div className="dfilter" ref={wrap}>
      {groups.map((g) => (
        <div key={g.key} className="dfilter-one">
          <button className={`dfilter-btn${g.value.length ? ' on' : ''}`} aria-expanded={open === g.key} aria-controls={`dfilter-${g.key}`} onClick={() => setOpen(open === g.key ? null : g.key)}>
            {g.label}{g.value.length > 0 && <span className="dfilter-n">{g.value.length}</span>}<Icon name="chevron-down" size="sm" />
          </button>
          {open === g.key && (
            <>
              <div className="dfilter-dim" onClick={() => setOpen(null)} />
              <div id={`dfilter-${g.key}`} className="dfilter-panel" role="group" aria-label={`${g.label} 고르기`}>
                <div className="dfilter-head"><b>{g.label}</b><span>여러 개 고를 수 있어요</span></div>
                <div className="dfilter-grid">
                  {g.options.map(([c, n]) => (
                    <label key={c} className={g.value.includes(c) ? 'on' : ''}>
                      <input type="checkbox" checked={g.value.includes(c)} onChange={() => toggle(g, c)} />
                      <span className="dfilter-name">{n}</span><span className="dfilter-count">{g.counts[c] ?? 0}</span>
                    </label>
                  ))}
                </div>
                <div className="dfilter-foot">
                  <button className="btn btn-secondary btn-sm" onClick={() => onChange(g.key, [])} disabled={!g.value.length}>초기화</button>
                  <button className="btn btn-primary btn-sm" onClick={() => setOpen(null)}>닫기</button>
                </div>
              </div>
            </>
          )}
        </div>
      ))}
      {groups.flatMap((g) => g.value.map((c) => {
        const name = g.options.find(([k]) => k === c)?.[1] ?? c
        return <button key={`${g.key}:${c}`} className="dfilter-chip" onClick={() => toggle(g, c)} aria-label={`${name} 필터 빼기`}>{name}<Icon name="x" size="sm" /></button>
      }))}
      {groups.some((g) => g.value.length > 0) && <button className="dfilter-clear" onClick={onClear}>모두 지우기</button>}
    </div>
  )
}
