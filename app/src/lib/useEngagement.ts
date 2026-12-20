// 목록 검색·본문 읽기 깊이 이벤트를 보내는 훅 (ANALYTICS 4.3·4.4절)
import { useEffect, useRef, type RefObject } from 'react'
import { track } from './analytics'

const SEARCH_IDLE_MS = 800 // 입력이 이 시간 멈추면 한 번 검색한 것으로 봐요(글자마다 보내지 않아요)
const MIN_TERM = 2 // 목록 검색은 두 글자부터라 같은 규칙을 써요

/** 검색어가 두 글자 이상이고 입력이 멈추면 search 1번. 같은 검색어는 다시 보내지 않아요. 검색어 자체는 보내지 않고 길이와 결과 수만 보내요 */
export function useSearchTrack(target: 'board' | 'job', term: string, resultCount: number): void {
  const last = useRef('')
  const count = useRef(resultCount)
  count.current = resultCount
  const clean = term.trim()
  useEffect(() => {
    if (clean.length < MIN_TERM) { last.current = ''; return }
    if (clean === last.current) return
    const t = window.setTimeout(() => {
      last.current = clean
      track('search', { search_target: target, term_length: clean.length, result_count: count.current })
    }, SEARCH_IDLE_MS)
    return () => window.clearTimeout(t)
  }, [clean, target])
}

/**
 * 화면 묶음(ref) 안의 본문(.doc-body)을 50%·100% 지점까지 읽었을 때 detail_scroll 각 1번(한 번 열 때마다).
 * 본문이 아직 없으면(ready=false) 세지 않아요. 주소가 바뀌어 다른 글이 되면(key) 처음부터 다시 세요.
 */
export function useReadDepth(ref: RefObject<HTMLElement | null>, type: 'job' | 'news', id: string, ready: boolean): void {
  useEffect(() => {
    if (!ready) return
    const seen = { d50: false, d100: false }
    const check = () => {
      const el = ref.current?.querySelector<HTMLElement>('.doc-body')
      if (!el) return
      const r = el.getBoundingClientRect()
      if (r.height <= 0) return
      const depth = (window.innerHeight - r.top) / r.height // 화면 아래 끝이 본문의 어디까지 왔는지
      const expanded = !el.querySelector('button.btn-block') // 접힌 본문은 [더 보기] 버튼이 남아 있어요
      if (!seen.d50 && depth >= 0.5) { seen.d50 = true; track('detail_scroll', { content_type: type, content_id: id, depth_pct: 50, is_expanded: expanded }) }
      if (!seen.d100 && depth >= 1) { seen.d100 = true; track('detail_scroll', { content_type: type, content_id: id, depth_pct: 100, is_expanded: expanded }) }
      if (seen.d50 && seen.d100) window.removeEventListener('scroll', check)
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    return () => window.removeEventListener('scroll', check)
  }, [ref, type, id, ready])
}
