// 화면이 열릴 때 한 번 보내는 이벤트용 훅. key가 바뀔 때만 fn을 불러요(null이면 아직 보낼 때가 아니에요).
// 개발 모드(StrictMode)에서 효과가 두 번 돌아도, 데이터가 다시 와도 같은 key로는 한 번만 보내요.
import { useEffect, useRef } from 'react'

export function useTrackOnce(key: string | null, fn: () => void): void {
  const sent = useRef<string | null>(null)
  useEffect(() => {
    if (key === null || sent.current === key) return
    sent.current = key
    fn()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
