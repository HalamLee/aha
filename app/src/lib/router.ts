import { useEffect, useState } from 'react'

// 경로 라우팅: "/board/p14?x=1" → { path: "/board/p14", query }
// 어느 주소로 새로고침해도 vercel.json의 rewrites가 index.html을 돌려줘요.

export interface Route { path: string; query: URLSearchParams; href: string }

/** 분석을 끄는 ?analytics=off는 화면 주소가 아니라서 빼고 읽고, 이동할 때는 그대로 달고 가요 */
const keepsOff = () => new URLSearchParams(window.location.search).get('analytics') === 'off'

export function currentHref(): string {
  const { pathname, search } = window.location
  if (!keepsOff()) return pathname + search
  const query = new URLSearchParams(search)
  query.delete('analytics')
  const rest = query.toString()
  return rest ? `${pathname}?${rest}` : pathname
}

function urlOf(to: string): string {
  if (!keepsOff()) return to
  const url = new URL(to, window.location.origin)
  url.searchParams.set('analytics', 'off')
  return url.pathname + url.search
}

function parse(): Route {
  const href = currentHref()
  const [path, qs = ''] = href.split('?')
  return { path: path || '/', query: new URLSearchParams(qs), href }
}

/** 주소가 바뀌면 뒤로 가기와 같은 popstate 하나로 알려요 */
const changed = () => window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))

/** 예전에 공유한 "#/board/p14" 주소는 "/board/p14"로 바꿔요. 바꿨으면 true */
function upgradeHashUrl(): boolean {
  if (!window.location.hash.startsWith('#/')) return false
  const url = new URL(window.location.hash.slice(1), window.location.origin)
  new URLSearchParams(window.location.search).forEach((value, key) => { if (!url.searchParams.has(key)) url.searchParams.set(key, value) })
  window.history.replaceState(window.history.state, '', url.pathname + url.search)
  return true
}
upgradeHashUrl()
// 아래 리스너들보다 먼저 붙여, 열어 둔 탭에 예전 주소를 넣어도 바뀐 주소를 읽게 해요
window.addEventListener('popstate', () => { upgradeHashUrl() })
window.addEventListener('hashchange', () => { if (upgradeHashUrl()) changed() })

// 나가기 확인은 화면보다 먼저 들어야 해요. 크롬은 window 리스너를 capture여도 붙인 순서대로 돌려서,
// 화면 리스너가 먼저 돌면 폼이 사라지며 가드도 떨어져요. 그래서 이 모듈을 읽을 때 한 번 붙여 둬요.
let blocker: ((e: Event) => void) | null = null
window.addEventListener('popstate', (e) => blocker?.(e))
export function blockRoute(fn: (e: Event) => void): () => void {
  blocker = fn
  return () => { if (blocker === fn) blocker = null }
}

const QUERY_EVENT = 'aha:query'

export function useRoute(): Route {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const on = () => { setRoute(parse()); window.scrollTo(0, 0) }
    const query = () => setRoute((prev) => { const next = parse(); return next.href === prev.href ? prev : next })
    window.addEventListener('popstate', on)
    window.addEventListener(QUERY_EVENT, query)
    // 주소 알림은 바로 와서, 안쪽 화면의 효과(로그인 화면의 이동 등)가 여기서 듣기 전에 옮겼을 수 있어요
    query()
    return () => { window.removeEventListener('popstate', on); window.removeEventListener(QUERY_EVENT, query) }
  }, [])
  return route
}

export const navigate = (to: string) => {
  if (to === currentHref()) return
  window.history.pushState(null, '', urlOf(to))
  changed()
}
/** 화면이 스스로 보내는 이동(로그인이 끝남·권한이 바뀜). 나가기 확인 없이 가요. 막으면 폼이 이미 사라져 빈 화면이 돼요 */
export const replace = (to: string) => { blocker = null; window.history.replaceState(null, '', urlOf(to)); changed() }
/** 검색어를 입력할 때: 뒤로 가기 기록을 늘리지 않고, 맨 위로 올리지 않고 주소의 query만 바꿔요 */
export const replaceQuery = (to: string) => { window.history.replaceState(window.history.state, '', urlOf(to)); window.dispatchEvent(new Event(QUERY_EVENT)) }

// 화면 안 링크는 새로 불러오지 않고 옮겨요. 새 탭·보조 키·바깥 주소·파일·/api는 브라우저에 맡겨요
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || !a.getAttribute('href')!.startsWith('/')) return
  const url = new URL(a.href)
  if (url.origin !== window.location.origin || url.pathname.startsWith('/api/') || /\.[a-z0-9]+$/i.test(url.pathname)) return
  e.preventDefault()
  navigate(url.pathname + url.search)
})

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
