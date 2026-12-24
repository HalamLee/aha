import type { ReactNode } from 'react'
import { Icon } from './Icon'

/** 게시판·채용공고·소식 목록의 검색창. 두 글자부터 찾아요(부르는 쪽이 같은 규칙으로 걸러요). wide면 줄 안에서 길게 늘어나고, children(필터 등)은 같은 줄 오른쪽에 놓여요 */
export default function SearchBox({ label, placeholder, value, onChange, wide, children }: { label: string; placeholder: string; value: string; onChange: (v: string) => void; wide?: boolean; children?: ReactNode }) {
  return (
    <div className={wide ? 'board-tools wide' : 'board-tools'}>
      <label className="search"><span className="sr-only">{label}</span><Icon name="search" /><input className="input" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} /></label>
      {children}
      {value.trim().length === 1 && <span className="help">두 글자 이상 입력해 주세요</span>}
    </div>
  )
}
