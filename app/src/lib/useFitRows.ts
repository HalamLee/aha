import { useLayoutEffect, useRef, useState } from 'react'

export const MIN_ROWS = 5

/**
 * 홈 카드 목록에 넣을 행 수(SPEC HOME-01): 카드 높이에 온전히 들어가는 만큼, 최소 5개.
 * 목록이 남는 높이를 채우는 폭(CSS가 overflow: hidden을 준 768px 이상)에서만 늘려요. 세로로 쌓이는 폭은 5개예요.
 */
export function useFitRows(total: number) {
  const ref = useRef<HTMLUListElement>(null)
  const [rows, setRows] = useState(MIN_ROWS)
  useLayoutEffect(() => {
    const ul = ref.current
    if (!ul || !window.ResizeObserver) return
    const fit = () => {
      const row = Math.max(0, ...[...ul.children].map((li) => (li as HTMLElement).offsetHeight))
      const fills = !!row && getComputedStyle(ul).overflowY === 'hidden'
      // 목록은 내용 크기를 카드에 알리지 않아서(flex-basis 0), 최소 5줄 높이는 여기서 잡아요. 행을 늘려도 카드 높이는 그대로예요
      ul.style.minHeight = fills ? `${row * Math.min(MIN_ROWS, total)}px` : ''
      setRows(fills ? Math.max(MIN_ROWS, Math.floor(ul.clientHeight / row)) : MIN_ROWS)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(ul)
    return () => observer.disconnect()
  }, [total])
  return { ref, rows }
}
