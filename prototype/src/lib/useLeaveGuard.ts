import { useEffect, useRef } from 'react'
import { currentHref, navigate } from './router'

/**
 * SPEC 3절 "작성 중 나가기": 입력이 있는데 다른 화면으로 가려 하면 확인을 받아요.
 * 링크·메뉴·뒤로 가기 모두 주소가 바뀌니, 화면보다 먼저(capture) 듣고 주소를 되돌린 뒤 물어요. 새로고침·탭 닫기는 브라우저 확인 창이에요.
 * 저장·[나중에 하기]처럼 묻지 않고 나갈 때는 돌려주는 함수를 먼저 불러요.
 */
export function useLeaveGuard(dirty: boolean, ask: (go: () => void) => void): () => void {
  const free = useRef(false)
  const askRef = useRef(ask)
  askRef.current = ask
  useEffect(() => {
    if (!dirty) return
    const from = currentHref()
    const change = (e: Event) => {
      const to = currentHref()
      if (free.current || to === from) return
      e.stopImmediatePropagation()
      window.history.replaceState(window.history.state, '', `#${from}`)
      askRef.current(() => { free.current = true; navigate(to) })
    }
    const unload = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('hashchange', change, true)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('hashchange', change, true)
      window.removeEventListener('beforeunload', unload)
    }
  }, [dirty])
  return () => { free.current = true }
}
