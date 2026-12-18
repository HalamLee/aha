import { useEffect, useState } from 'react'

// 해시 라우팅: "#/board/p14?x=1" → { path: "/board/p14", query }
// Vercel에서 어느 주소로 새로고침해도 index.html 하나로 열려서 404가 나지 않아요.

export interface Route { path: string; query: URLSearchParams; href: string }

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, '') || '/'
  const [path, qs = ''] = raw.split('?')
  return { path: path || '/', query: new URLSearchParams(qs), href: raw }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const on = () => { setRoute(parse()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export const navigate = (to: string) => { window.location.hash = to }
export const replace = (to: string) => { window.location.replace(`#${to}`); window.dispatchEvent(new HashChangeEvent('hashchange')) }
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
