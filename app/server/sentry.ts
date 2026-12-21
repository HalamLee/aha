/**
 * 서버 오류 수집(Sentry, docs/MONITORING.md). api/index.ts가 SENTRY_DSN이 있을 때만 불러온다(없으면 @sentry/node를 읽지도 않는다).
 *
 * 자동 계측(OpenTelemetry·HTTP 추적)은 켜지 않고, app.ts의 onError가 넘긴 오류만 보낸다.
 * 개인정보: 사용자 정보·쿠키·헤더·본문·질의 문자열·지역 변수를 모으지 않고(dataCollection), 보내기 직전에 한 번 더 지운다.
 */
import * as Sentry from '@sentry/node';
import { waitUntil } from '@vercel/functions';
import { scrubEvent, sentryEnvironment } from '../src/lib/monitoringPrivacy.js';
import type { Monitor } from './http.js';

/** transport는 테스트가 보낼 내용을 가로챌 때만 넘긴다. */
export function startSentry(dsn: string, appEnv: string | undefined, transport?: Sentry.NodeOptions['transport']): Monitor {
  Sentry.init({
    dsn,
    ...(transport ? { transport } : {}),
    environment: sentryEnvironment(appEnv),
    enableOpenTelemetrySetup: false,
    enableRuntimeChannelInjection: false,
    // 기본 계측(HTTP·DB·콘솔 등)은 쓰지 않는다. 오류를 묶고 겹친 것을 거르는 것만 둔다.
    defaultIntegrations: false,
    integrations: [Sentry.linkedErrorsIntegration(), Sentry.dedupeIntegration(), Sentry.functionToStringIntegration()],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },
    beforeBreadcrumb: () => null,
    beforeSend: (event) => scrubEvent(event),
  });
  return {
    captureError(error, { method, route }) {
      Sentry.withScope((scope) => {
        scope.setTag('route', `${method} ${route}`);
        Sentry.captureException(error);
      });
      // 함수가 응답 뒤 멈추기 전에 보내기를 마친다.
      waitUntil(Sentry.flush(2000));
    },
    // 느린 요청은 오류가 아니라 경고로 보낸다. 같은 주소는 한 이슈로 묶여서(fingerprint) Slack 알림은 처음 한 번만 온다.
    captureSlow({ method, route, totalMs, steps }) {
      Sentry.withScope((scope) => {
        scope.setLevel('warning');
        scope.setTag('route', `${method} ${route}`);
        scope.setFingerprint(['slow-request', method, route]);
        scope.setContext('timing', { totalMs, ...steps });
        Sentry.captureMessage(`느린 요청 ${method} ${route}`);
      });
      waitUntil(Sentry.flush(2000));
    },
  };
}
