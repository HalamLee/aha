/**
 * 알림 읽음: POST /read(LIVE-PLAN 4.1절). 경로는 /api/notifications 아래다.
 * 담당: W3. 지금은 S0가 만든 빈 모양이다. app.ts가 이미 '/api/notifications'에 붙여 두었으니 app.ts는 고치지 않아도 된다.
 * 각 주소에는 guards.ts의 검사 하나(needLogin·needConsent·needProfile)를 붙인다. 입력은 zod로 검사한다.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../http.js';
import type { RouteDeps } from './deps.js';

export function notificationRoutes(_deps: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  return app;
}
