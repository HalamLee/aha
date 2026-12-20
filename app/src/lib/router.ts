import { useEffect, useState } from 'react'

// 해시 라우팅: "#/board/p14?x=1" → { path: "/board/p14", query }
// Vercel에서 어느 주소로 새로고침해도 index.html 하나로 열려서 404가 나지 않아요.

export interface Route { path: string; query: URLSearchParams; href: string }

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, '') || '/'
  const [path, qs = ''] = raw.split('?')
  return { path: path || '/', query: new URLSearchParams(qs), href: raw }
}

// 나가기 확인은 화면보다 먼저 들어야 해요. 크롬은 window 리스너를 capture여도 붙인 순서대로 돌려서,
// 화면 리스너가 먼저 돌면 폼이 사라지며 가드도 떨어져요. 그래서 이 모듈을 읽을 때 한 번 붙여 둬요.
let blocker: ((e: Event) => void) | null = null
window.addEventListener('hashchange', (e) => blocker?.(e))
export function blockRoute(fn: (e: Event) => void): () => void {
  blocker = fn
  return () => { if (blocker === fn) blocker = null }
}

const QUERY_EVENT = 'aha:query'

export function useRoute(): Route {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const on = () => { setRoute(parse()); window.scrollTo(0, 0) }
    const query = () => setRoute(parse())
    window.addEventListener('hashchange', on)
    window.addEventListener(QUERY_EVENT, query)
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener(QUERY_EVENT, query) }
  }, [])
  return route
}

export const navigate = (to: string) => { window.location.hash = to }
/** 화면이 스스로 보내는 이동(로그인이 끝남·권한이 바뀜). 나가기 확인 없이 가요. 막으면 폼이 이미 사라져 빈 화면이 돼요 */
export const replace = (to: string) => { blocker = null; window.location.replace(`#${to}`); window.dispatchEvent(new HashChangeEvent('hashchange')) }
/** 검색어를 입력할 때: 뒤로 가기 기록을 늘리지 않고, 맨 위로 올리지 않고 주소의 query만 바꿔요 */
export const replaceQuery = (to: string) => { window.history.replaceState(window.history.state, '', `#${to}`); window.dispatchEvent(new Event(QUERY_EVENT)) }
export const currentHref = () => window.location.hash.replace(/^#/, '') || '/'

/** "/board/:id" 같은 패턴과 맞추기 */
export function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/').filter(Boolean)
  const b = path.split('/').filter(Boolean)
  if (a.length !== b.length) return null
  const out: Record<string, string> = {}
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) out[a[i].slice(1)] = decodeURIComponent(b[i])
    else if (a[i] !== b[i]) return null
  }
  return out
}

/** AUTH-04: 우리 서비스 경로만 허용 */
export const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/')
