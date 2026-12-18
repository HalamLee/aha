import { useStore } from '../store/AppStore'
import { useUi } from './Ui'

/**
 * SPEC 2.2 권한 표를 화면에서 지키는 도우미.
 * need('login')  : 비로그인이면 로그인 필요 창
 * need('profile'): 비로그인이면 로그인 창, 미등록이면 프로필 등록 창
 * 통과하면 true를 돌려줘요.
 */
export function useGuard() {
  const { state } = useStore()
  const ui = useUi()
  return (level: 'login' | 'profile', next?: string, loginText?: string): boolean => {
    if (state === 'guest') { ui.gate('login', next, loginText); return false }
    if (level === 'profile' && state === 'noprofile') { ui.gate('profile', next); return false }
    return true
  }
}
