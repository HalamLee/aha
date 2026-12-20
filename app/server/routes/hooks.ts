/**
 * POST /api/hooks/sentry — Sentry 내부 연동(Internal Integration)의 알림 웹훅을 받아 Slack으로 옮긴다(docs/MONITORING.md).
 *
 * Sentry 무료 요금제에는 Slack 연동이 없어서, 알림 규칙(새 오류·다시 생긴 오류)이 이 주소를 부르게 했다.
 * - 로그인 쿠키가 없고 Origin도 없는 요청이라 app.ts의 Origin 검사보다 앞에 붙는다. 대신 연동 비밀 값으로 만든 서명을 확인한다.
 * - Sentry는 1초 안에 답을 기다리므로 바로 200을 주고, Slack 전송은 응답 뒤에 한다.
 * - 같은 오류가 반복되면 Sentry 규칙이 새 오류·재발일 때만 부르고, 여기서도 1시간에 SENTRY_ALERTS_PER_HOUR개까지만 보낸다
 *   (화면 DSN은 공개라 누군가 가짜 오류를 많이 보내도 채널이 도배되지 않게).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import type { Pool } from 'pg';
import { notifyLater, sentryMessage, type SentryAlertEvent, type SlackSend } from '../alerts.js';
import { fail, type AppEnv } from '../http.js';
import { hitLimit } from '../rateLimit.js';

export const SENTRY_ALERTS_PER_HOUR = 20;
const MAX_BYTES = 1024 * 1024;

export interface SentryHookDeps {
  pool: Pool;
  /** Sentry 내부 연동의 Client Secret. 없으면 이 주소는 404 */
  secret?: string;
  slack?: SlackSend;
}

/** sentry-hook-signature: 받은 본문 그대로를 Client Secret으로 만든 HMAC-SHA256(16진수) */
export function validSignature(body: string, signature: string | undefined, secret: string): boolean {
  if (!signature) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(body, 'utf8').digest('hex'));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const eventOf = (payload: unknown): SentryAlertEvent | null => {
  const data = (payload as { data?: { event?: unknown } } | null)?.data;
  return typeof data?.event === 'object' && data.event !== null ? (data.event as SentryAlertEvent) : null;
};

export function sentryHookRoutes({ pool, secret, slack }: SentryHookDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.post('/sentry', async (c) => {
    if (!secret?.trim()) return c.notFound();
    if (Number(c.req.header('content-length') ?? 0) > MAX_BYTES) return fail(c, 413, 'too_long', 'request body is too large');
    const body = await c.req.text();
    if (body.length > MAX_BYTES) return fail(c, 413, 'too_long', 'request body is too large');
    if (!validSignature(body, c.req.header('sentry-hook-signature'), secret)) {
      return c.json({ error: { code: 'unauthorized' } }, 401);
    }
    // 알림 규칙이 부른 것(event_alert)만 옮긴다. 설치·이슈 변경 같은 다른 웹훅은 받기만 한다.
    if (c.req.header('sentry-hook-resource') !== 'event_alert') return c.json({ ok: true });
    let payload: unknown = null;
    try {
      payload = JSON.parse(body);
    } catch {
      return fail(c, 400, 'bad_request', 'body must be JSON');
    }
    const event = eventOf(payload);
    if (!event) return fail(c, 400, 'bad_request', 'event is missing');
    notifyLater(slack, 'sentry', async () =>
      (await hitLimit(pool, 'slack:sentry', SENTRY_ALERTS_PER_HOUR, 3600)) ? sentryMessage(event) : null,
    );
    return c.json({ ok: true });
  });
  return app;
}
