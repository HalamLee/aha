// LiveStore에서 한 줄로 부르는 훅: 내 정보가 생기거나 바뀌면 identify, 로그아웃이면 reset (LIVE-PLAN 5.5절)
// 화면 이동 page_view도 한 곳에서 보내도록 useAnalyticsPageView를 함께 둬요(N2에서 App에 붙여요).
import { useEffect, useLayoutEffect } from 'react'
import { identify, pageView, reset, screenIdOf, track, type AnalyticsMe } from './analytics'

export function useAnalyticsIdentity(me: AnalyticsMe | null | undefined): void {
  const id = me?.id
  const type = me?.type
  const role = me?.role
  const hasProfile = me?.hasProfile
  const consentedAt = me?.consentedAt
  // 프로필을 고치면 수정 시각이 바뀌어요 → 사용자 속성을 다시 설정
  const profileKey = me?.profile ? `${me.profile.registeredAt}|${me.profile.updatedAt}` : ''
  useEffect(() => {
    if (id && me) identify(me)
    else reset()
    // me 객체 전체가 아니라 위 값들이 바뀔 때만 (bootstrap을 60초마다 다시 불러도 같은 값이면 다시 보내지 않아요)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, type, role, hasProfile, consentedAt, profileKey])
}

/** 해시 주소(쿼리 포함)가 바뀔 때마다 page_view 1번. 탭 제목은 App이 정한 고정 문구를 써요 */
// 레이아웃 효과로 보내요: 같은 화면 안의 이벤트(post_view 등, 일반 효과)보다 먼저 screen_id가 바뀌어야 해서예요.
export function useAnalyticsPageView(href: string): void {
  useLayoutEffect(() => { pageView(href) }, [href])
}

// 게시판·채용·소식 목록의 쪽 번호·이전·다음(.pager 안 링크)을 누를 때 list_page_change 1번 (ANALYTICS 4.4절)
const LIST_OF_SCREEN: Record<string, 'board' | 'job' | 'news'> = { 'SCR-BOARD-01': 'board', 'SCR-JOB-01': 'job', 'SCR-NEWS-01': 'news' }
export function useAnalyticsPager(): void {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('.pager a[href]') as HTMLAnchorElement | null
      if (!a) return
      const list = LIST_OF_SCREEN[screenIdOf(window.location.pathname)]
      if (!list) return
      const page = Number(new URL(a.href, window.location.origin).searchParams.get('page')) || 1
      track('list_page_change', { list_type: list, page })
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])
}
