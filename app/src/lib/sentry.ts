// 화면 오류 수집(Sentry) — docs/MONITORING.md
//
// 켜지는 조건(둘 다): VITE_APP_MODE === 'live' && VITE_SENTRY_DSN이 있음. 데모 빌드에서는 조건이 항상 거짓이라
// 빌드가 Sentry 코드를 통째로 지워요. 세션 리플레이·성능 추적은 켜지 않아요.
// 개인정보: 사용자 정보·IP 추론·쿠키·헤더·본문·질의 문자열을 모으지 않고(dataCollection),
// 보내기 직전에 monitoringPrivacy.ts로 한 번 더 지워요.
import * as Sentry from '@sentry/react'
import type { RootOptions } from 'react-dom/client'
import { scrubBreadcrumb, scrubEvent, sentryEnvironment } from './monitoringPrivacy'

const DSN = ((import.meta.env.VITE_SENTRY_DSN as string | undefined) ?? '').trim()

/** Sentry를 켜고, createRoot에 넘길 React 오류 처리기를 돌려줘요. 꺼져 있으면 빈 객체예요. transport는 테스트에서만 넘겨요. */
export function startSentry(transport?: Sentry.BrowserOptions['transport']): RootOptions {
  if (import.meta.env.VITE_APP_MODE !== 'live' || !DSN) return {}
  Sentry.init({
    dsn: DSN,
    ...(transport ? { transport } : {}),
    environment: sentryEnvironment(import.meta.env.VITE_APP_ENV as string | undefined),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    },
    // 콘솔·클릭 기록은 화면 글자가 섞일 수 있어 끄고, 화면 이동·서버 요청 기록만 남겨요.
    integrations: (defaults) => [
      ...defaults.filter((integration) => integration.name !== 'Console' && integration.name !== 'Breadcrumbs'),
      Sentry.breadcrumbsIntegration({ dom: false }),
    ],
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    beforeSend: (event) => scrubEvent(event),
  })
  // 오류 경계에 잡히지 않은 렌더링 오류를 컴포넌트 위치와 함께 보내요. 그 밖의 오류는 전역 처리기가 잡아요.
  return { onUncaughtError: Sentry.reactErrorHandler() }
}
