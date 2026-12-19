import { useEffect, useRef } from 'react'
import { blockRoute, currentHref, navigate } from './router'

/**
 * SPEC 3절 "작성 중 나가기": 입력이 있는데 다른 화면으로 가려 하면 확인을 받아요.
 * 링크·메뉴·뒤로 가기 모두 주소가 바뀌니, 화면보다 먼저(router.blockRoute) 듣고 주소를 되돌린 뒤 물어요. 새로고침·탭 닫기는 브라우저 확인 창이에요.
 * 저장·[나중에 하기]처럼 묻지 않고 나갈 때는 돌려주는 함수를 먼저 불러요.
 */
export function useLeaveGuard(dirty: boolean, ask: (go: () => void) => void): () => void {
  const free = useRef(false)
  const askRef = useRef(ask)
  askRef.current = ask
  useEffect(() => {
    if (!dirty) return
    // 방문 기록에서의 위치(Navigation API). 알 수 있으면 간 만큼 되돌아가서 뒤로 가기 기록이 겹치지 않아요
    const at = () => (window as { navigation?: { currentEntry?: { index: number } | null } }).navigation?.currentEntry?.index
    const from = currentHref()
    const fromAt = at()
    let restoring = false
    const change = (e: Event) => {
      if (restoring) { restoring = false; e.stopImmediatePropagation(); return }
      const to = currentHref()
      if (free.current || to === from) return
      e.stopImmediatePropagation()
      const moved = (at() ?? NaN) - (fromAt ?? NaN) || 0
      if (moved) { restoring = true; window.history.go(-moved) } else window.history.replaceState(window.history.state, '', `#${from}`)
      askRef.current(() => { free.current = true; if (moved) window.history.go(moved); else navigate(to) })
    }
    const unload = (e: BeforeUnloadEvent) => e.preventDefault()
    const unblock = blockRoute(change)
    window.addEventListener('beforeunload', unload)
    return () => {
      unblock()
      window.removeEventListener('beforeunload', unload)
    }
  }, [dirty])
  return () => { free.current = true }
}
