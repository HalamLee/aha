import { useState, useSyncExternalStore } from 'react'
import Dropdown from './Dropdown'
import { Icon } from './Icon'

// 채용·소식 목록의 카드/표 보기(SPEC JOB-01·NEWS-01). 고른 보기와 표의 한 페이지 개수는 목록마다 따로 이 브라우저에 기억해요.

export const PAGE_SIZES = [10, 20, 50, 100]
const DEFAULT_SIZE = 20
const NARROW = '(max-width: 767px)'

const read = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* 저장을 못 하면 이번 화면에서만 기억해요 */ } }

/** 767px 이하인지. 창 폭을 바꾸면 따라가요 */
function useNarrow() {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia?.(NARROW)
      m?.addEventListener('change', onChange)
      return () => m?.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(NARROW).matches ?? false,
  )
}

export function useListView(list: 'jobs' | 'news') {
  const narrow = useNarrow()
  const [view, setView] = useState(() => read(`aha:view:${list}`))
  const [size, setSize] = useState(() => PAGE_SIZES.find((n) => String(n) === read(`aha:size:${list}`)) ?? DEFAULT_SIZE)
  return {
    narrow,
    table: !narrow && view === 'table',
    size,
    setTable: (table: boolean) => { const v = table ? 'table' : 'cards'; setView(v); write(`aha:view:${list}`, v) },
    setSize: (n: number) => { setSize(n); write(`aha:size:${list}`, String(n)) },
  }
}

/** 머리말 오른쪽의 보기 전환(+표일 때 개수 선택). 바꾸면 onChange로 알려요(1쪽으로 보내요) */
export function ViewControls({ view, onChange }: { view: ReturnType<typeof useListView>; onChange: () => void }) {
  if (view.narrow) return null
  const button = (table: boolean, label: string) => (
    <button type="button" className="icon-btn" aria-label={label} title={label} aria-pressed={view.table === table}
      onClick={() => { if (view.table !== table) { view.setTable(table); onChange() } }}><Icon name={table ? 'list' : 'grid'} /></button>
  )
  return (
    <div className="view-controls">
      {view.table && (
        <Dropdown label="한 페이지에 볼 개수" value={String(view.size)} align="right" marks={false} options={PAGE_SIZES.map((n): [string, string] => [String(n), `${n}개씩`])}
          onChange={(v) => { view.setSize(Number(v)); onChange() }} />
      )}
      <div className="view-toggle" role="group" aria-label="보기 방식">{button(false, '카드 보기')}{button(true, '표 보기')}</div>
    </div>
  )
}
