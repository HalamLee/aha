import { useEffect, useState } from 'react'
import Dropdown from './Dropdown'

export const PAGE_SIZES = [10, 20, 50, 100] as const

/** 관리자 표용 쪽 나누기: 한 쪽에 몇 개를 보일지, 지금 몇 쪽인지를 들고 있어요. 목록이 줄면 마지막 쪽으로 당겨요. */
export function usePaged<T>(rows: T[], resetKey = '') {
  const [size, setSize] = useState<number>(20)
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(rows.length / size))
  useEffect(() => { setPage(1) }, [resetKey, size])
  const current = Math.min(page, pages)
  const from = (current - 1) * size
  return { items: rows.slice(from, from + size), total: rows.length, size, setSize, page: current, setPage, pages, from }
}

type PagerProps = Pick<ReturnType<typeof usePaged>, 'total' | 'size' | 'setSize' | 'page' | 'setPage' | 'pages' | 'from'> & { shown: number }

export function Pager({ total, size, setSize, page, setPage, pages, from, shown }: PagerProps) {
  if (total === 0) return null
  return (
    <div className="pager">
      <p className="pager-info">전체 {total}개 중 {from + 1}–{from + shown}</p>
      <div className="pager-size">
        <span>한 번에</span>
        <Dropdown label="한 번에 볼 개수" value={String(size)} marks={false} up options={PAGE_SIZES.map((n): [string, string] => [String(n), `${n}개`])} onChange={(v) => setSize(Number(v))} />
      </div>
      <div className="pager-nav">
        <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
        <span className="pager-page" aria-live="polite">{page} / {pages}</span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>다음</button>
      </div>
    </div>
  )
}
