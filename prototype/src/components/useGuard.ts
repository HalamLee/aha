import { useStore } from '../store/AppStore'
import { useUi } from './Ui'

/**
 * SPEC 2.2 권한 표를 화면에서 지키는 도우미.
 * need('login')  : 비로그인이면 로그인 필요 창(글 읽기처럼 승인 대기도 되는 것)
 * need('profile'): 비로그인이면 로그인 창, 승인 대기면 승인 대기 안내 창, 미등록이면 프로필 등록 창
 * 통과하면 true를 돌려줘요.
 */
export function useGuard() {
  const { state } = useStore()
  const ui = useUi()
  // trigger: 막힌 동작의 이용 통계 코드(ANALYTICS 4.1 gate_view). scrapTarget은 trigger가 scrap일 때만
  return (level: 'login' | 'profile', next?: string, loginText?: string, trigger?: string, scrapTarget?: string): boolean => {
    if (state === 'guest') { ui.gate('login', next, loginText, trigger, scrapTarget); return false }
    if (level === 'profile' && state === 'pending') { ui.gate('pending', next, undefined, trigger, scrapTarget); return false }
    if (level === 'profile' && state === 'noprofile') { ui.gate('profile', next, undefined, trigger, scrapTarget); return false }
    return true
  }
}
