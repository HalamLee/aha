import { Icon } from './Icon'

/** 게시판·채용공고 목록의 검색창. 두 글자부터 찾아요(부르는 쪽이 같은 규칙으로 걸러요) */
export default function SearchBox({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="board-tools">
      <label className="search"><span className="sr-only">{label}</span><Icon name="search" /><input className="input" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} /></label>
      {value.trim().length === 1 && <span className="help">두 글자 이상 입력해 주세요</span>}
    </div>
  )
}
