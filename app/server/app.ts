/**
 * 요청을 받는 앱. 어디서 켜는지(Vercel, 로컬, 테스트)는 모른다. 검사 순서(LIVE-PLAN 2.4절)는 이 파일 한곳에서만 정한다.
 *
 * 1. 모든 /api 응답 Cache-Control: no-store(사진만 예외)
 * 2. GET·HEAD가 아닌 요청은 Origin === APP_URL, 본문은 application/json(403 bad_origin / bad_content_type)
 * 3. 본문 크기: 기본 64KB, 게시글·소식 128KB, 프로필(사진 포함) 256KB(413 too_long)
 * 4. 로그인 없이 되는 주소: /api/health, /api/auth/* 세 개. bootstrap과 news/:id는 세션이 있으면 읽고, 없어도 통과
 * 5. 세션이 있으면 viewer를 붙인다. 정지면 세션을 지우고 403 suspended, X-User-Id가 다르면 409 account_changed,
 *    동의 전이면 BEFORE_CONSENT 주소만(403 needs_consent)
 * 6. 로그인 없이 부르는 읽기(bootstrap, news/:id)는 IP마다 1분 120번(429 too_many, SECURITY-REVIEW M3)
 * 7. 주소별 검사(guards.ts): needLogin → needConsent → needProfile. /api/admin/*은 needAdmin(404)
 *
 * 주소 파일은 아래 mount 표대로 붙어 있다. 각 워커는 자기 routes/*.ts만 채우면 되고 이 파일은 고치지 않는다.
 * 경로를 바꾸면 BEFORE_CONSENT·BODY_LIMITS의 글자도 함께 바꿔야 한다(matchedRoutes의 경로 패턴과 글자 그대로 비교).
 */
import { Hono, type Context } from 'hono';
import { timingSafeEqual } from 'node:crypto';
import { collectAll } from './collect/all.js';
import { DEVELOPMENT_URL } from './collect/geeknews.js';
import { bodyLimit } from 'hono/body-limit';
import { matchedRoutes, routePath } from 'hono/route';
import type { Pool } from 'pg';
import type { SlackSend, Stage } from './alerts.js';
import { createAuth, type AuthEnv } from './auth.js';
import { loadViewer, needAdmin } from './guards.js';
import { fail, logError, PHOTO_CACHE, type AppEnv, type Monitor } from './http.js';
import type { JiraCreate } from './jira.js';
import { clientIp, hitLimit } from './rateLimit.js';
import { serverTiming, startTiming } from './timing.js';
import { syncReceiver } from './geeknewsSync.js';
import { adminRoutes } from './routes/admin.js';
import { adminPublishRoutes } from './routes/adminPublish.js';
import { adminGeeknewsRoutes } from './routes/adminGeeknews.js';
import { authRoutes } from './routes/auth.js';
import { bootstrapRoutes } from './routes/bootstrap.js';
import { commentRoutes } from './routes/comments.js';
import type { RouteDeps } from './routes/deps.js';
import { feedRoutes } from './routes/feeds.js';
import { sentryHookRoutes } from './routes/hooks.js';
import { meRoutes } from './routes/me.js';
import { notificationRoutes } from './routes/notifications.js';
import { photoRoutes } from './routes/photos.js';
import { postRoutes } from './routes/posts.js';
import { reactionRoutes } from './routes/reactions.js';

const KB = 1024;
/** 본문 크기(2.4절 3번). 적지 않은 주소는 기본값 */
const DEFAULT_BODY_BYTES = 64 * KB;
const BODY_LIMITS: Record<string, number> = {
  // 본문 HTML 60,000자(한글이면 3바이트씩 최대 약 180KB)까지 들어가야 해요.
  'POST /api/posts': 256 * KB,
  'PUT /api/posts/:id': 256 * KB,
  // 원문 20,000자와 콜아웃 1,500자를 함께 보내면 64KB를 넘을 수 있어요.
  'POST /api/admin/news': 128 * KB,
  'PUT /api/admin/news/:id': 128 * KB,
  'PUT /api/admin/news/:id/insight': 128 * KB,
  'PUT /api/me/profile': 256 * KB,
};

/** 가입 동의 전에도 되는 주소(2.4절 끝). 로그아웃은 /api/auth라 이 검사 앞에서 끝난다. */
const BEFORE_CONSENT = ['GET /api/bootstrap', 'HEAD /api/bootstrap', 'GET /api/news/:id', 'HEAD /api/news/:id', 'GET /api/jobs/:id', 'HEAD /api/jobs/:id', 'POST /api/me/consent'];

/** 로그인 없이 부를 수 있는 읽기 주소. 세션이 없으면 IP마다 센다(6번). 두 주소가 한 통을 함께 쓴다. */
const GUEST_LIMITED = ['GET /api/bootstrap', 'HEAD /api/bootstrap', 'GET /api/news/:id', 'HEAD /api/news/:id', 'GET /api/jobs/:id', 'HEAD /api/jobs/:id'];
export const GUEST_LIMIT = { max: 120, windowSeconds: 60 };
/** 로그인한 사람(가입 동의 전 포함)은 IP가 아니라 사람마다 센다(SECURITY-REVIEW R-1). 화면은 1분에 한 번쯤 불러서 넉넉하다. */
export const USER_LIMIT = { max: 60, windowSeconds: 60 };

const routesOf = (c: Context): string[] => matchedRoutes(c).map(({ method, path }) => `${method} ${path}`);

/** 다른 사이트의 화면이 보낸 요청인지. 주소창에 직접 친 요청은 none이고, 이 머리글이 없는 브라우저도 있다. */
const isFromElsewhere = (c: Context, appUrl: string): boolean =>
  !['same-origin', 'none', undefined].includes(c.req.header('sec-fetch-site')) ||
  ![appUrl, undefined].includes(c.req.header('origin'));

/** 요청 하나가 이만큼 걸리면 느린 요청으로 본다(2026-12-21 운영에서 10초 걸린 요청이 나왔다). */
export const SLOW_REQUEST_MS = 5000;
/** 원래 오래 걸리는 주소(요즘IT는 글마다 5초 간격으로 읽는다)는 더 긴 기준을 쓴다. 사용자 값이 들지 않는 고정 경로만 둔다. */
export const LONG_REQUEST_MS: Readonly<Record<string, number>> = {
  'POST /api/admin/geeknews/collect': 120_000,
  'GET /api/cron/geeknews': 120_000,
};

export interface AppDeps {
  pool: Pool;
  env: AuthEnv;
  cronSecret?: string;
  /** Vercel Production이 예약 실행에 사용하는 이 배포의 고유 origin. 서버 설정만 전달한다. */
  cronDeploymentOrigin?: string;
  /** 서버 오류 수집(SENTRY_DSN이 있을 때만) */
  monitor?: Monitor;
  /** Slack 알림(SLACK_WEBHOOK_URL이 있을 때만) */
  slack?: SlackSend;
  /** 문의/건의 새 글을 Jira CS 이슈로 만든다(JIRA_* 설정이 있을 때만) */
  jira?: JiraCreate;
  /** 알림에 적을 배포. 기본 local */
  stage?: Stage;
  /** Sentry 알림 웹훅 서명 확인용 비밀 값(SENTRY_WEBHOOK_SECRET) */
  sentryHookSecret?: string;
  /** 개발계 → 운영 GeekNews 게시 서명 키(GEEKNEWS_PUBLISH_SECRET). 없으면 게시 기능이 꺼진다. */
  publishSecret?: string;
  /** 테스트에서 바꿔 끼우는 외부 호출. 기본은 fetch */
  fetchImpl?: typeof fetch;
  /** 이 시간(ms)을 넘긴 요청은 단계별 시간을 로그로 남기고 monitor에 알린다. 기본 5000 */
  slowMs?: number;
}

export function createApp({ pool, env, cronSecret, cronDeploymentOrigin, monitor, slack, jira, stage = 'local', sentryHookSecret, publishSecret, fetchImpl, slowMs = SLOW_REQUEST_MS }: AppDeps): Hono<AppEnv> {
  const appUrl = env.APP_URL;
  const auth = createAuth(pool, env);
  const deps: RouteDeps = { pool, auth, appUrl, slack, jira, publishSecret, fetchImpl, stage };
  const app = new Hono<AppEnv>();

  // 0. 단계별 시간을 재고, 느린 요청은 알린다. 사용자 값은 남기지 않고 경로 패턴·상태·시간·연결 수만 남긴다.
  app.use('/api/*', async (c, next) => {
    const timing = startTiming();
    c.set('timing', timing);
    await next();
    const totalMs = timing.totalMs();
    const steps = timing.steps();
    c.header('Server-Timing', serverTiming(steps, totalMs));
    // 이 미들웨어 자신이 아니라 실제로 답한 주소(마지막으로 맞은 것)
    const route = routePath(c, -1);
    if (totalMs < Math.max(slowMs, LONG_REQUEST_MS[`${c.req.method} ${new URL(c.req.url).pathname}`] ?? 0)) return;
    console.warn(
      JSON.stringify({
        event: 'slow_request',
        method: c.req.method,
        route,
        status: c.res.status,
        totalMs,
        steps,
        pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount },
      }),
    );
    monitor?.captureSlow?.({ method: c.req.method, route, totalMs, steps });
  });

  // 1. 저장하지 않게 한다. 사진 주소만 자기 캐시 머리글을 쓴다.
  app.use(async (c, next) => {
    await next();
    if (c.res.headers.get('Cache-Control') !== PHOTO_CACHE) c.header('Cache-Control', 'no-store');
  });

  // Sentry 알림 웹훅은 Origin이 없어서 2번 검사보다 앞에 붙인다. 서명으로 확인한다(routes/hooks.ts).
  app.route('/api/hooks', sentryHookRoutes({ pool, secret: sentryHookSecret, slack }));
  // 개발계 서버가 보내는 게시(GeekNews·채용공고·뉴스레터)도 브라우저가 아니라서 Origin이 없다. 세션·Origin이 아니라 서명으로 확인한다(운영에서만 켜진다).
  // 본문 크기 제한은 이 주소 안에서 건다(3번 검사보다 앞이라 BODY_LIMITS를 못 거친다).
  app.route('/', syncReceiver(pool, appUrl, publishSecret));

  // 2. 우리 화면이 보낸 요청인지와 본문의 종류. 로그인 쿠키는 같은 도메인의 다른 사이트에서 보낸 요청에도 붙는다.
  app.use('/api/*', async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') return next();
    if (c.req.header('origin') !== appUrl) return fail(c, 403, 'bad_origin', 'origin is not allowed');
    const type = c.req.header('content-type');
    const hasBody =
      type !== undefined ||
      Number(c.req.header('content-length') ?? 0) > 0 ||
      c.req.header('transfer-encoding') !== undefined;
    if (hasBody && type?.split(';')[0]!.trim().toLowerCase() !== 'application/json') {
      return fail(c, 403, 'bad_content_type', 'body must be application/json');
    }
    return next();
  });

  // 3. 본문 크기. 주소마다 한 번 만든 검사를 쓴다.
  const limiters = new Map<number, ReturnType<typeof bodyLimit>>();
  const limiterFor = (maxSize: number) => {
    const found = limiters.get(maxSize);
    if (found) return found;
    const made = bodyLimit({ maxSize, onError: (c) => fail(c, 413, 'too_long', 'request body is too large') });
    limiters.set(maxSize, made);
    return made;
  };
  app.use('/api/*', (c, next) => {
    const special = routesOf(c).map((route) => BODY_LIMITS[route]).find((size) => size !== undefined);
    return limiterFor(special ?? DEFAULT_BODY_BYTES)(c, next);
  });

  // 4. 로그인하지 않아도 되는 주소. 누구나 부를 수 있어서 DB를 깨우지 않는다.
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/auth', authRoutes(auth, appUrl));
  app.all('/api/auth/*', (c) => c.notFound());

  // Vercel 예약 요청은 세션 쿠키가 없으므로 별도 비밀 값으로 확인한다.
  app.get('/api/cron/geeknews', async (c) => {
    if (c.req.method !== 'GET') return c.json({ error: { code: 'method_not_allowed' } }, 405);
    const origin = new URL(c.req.url).origin;
    if (appUrl !== DEVELOPMENT_URL || (origin !== DEVELOPMENT_URL && origin !== cronDeploymentOrigin)) return c.notFound();
    const expected = Buffer.from(`Bearer ${cronSecret ?? ''}`);
    const supplied = Buffer.from(c.req.header('authorization') ?? '');
    if (!cronSecret?.trim() || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      return c.json({ error: { code: 'unauthorized' } }, 401);
    }
    try {
      const result = await collectAll(pool);
      console.info(JSON.stringify({ event: 'geeknews_collected', ...result }));
      return c.json({ ok: true, ...result });
    } catch {
      console.error('geeknews_collection_failed');
      return c.json({ error: { code: 'feed_unavailable' } }, 502);
    }
  });

  // 5. 세션이 있으면 요청한 사람을 붙인다. 없으면 null이고, 주소별 검사가 막는다.
  app.use('/api/*', async (c, next) => {
    // 검사만 걸려 있고 답할 곳이 없는 주소는 누구에게나 404다.
    if (matchedRoutes(c).every(({ method }) => method === 'ALL')) return c.notFound();

    const timing = c.get('timing');
    const { headers, response: session } = await auth.api.getSession({
      headers: c.req.raw.headers,
      // 다른 사이트가 보낸 조회로 로그인 기간이 늘어나지 않게 한다.
      query: { disableRefresh: isFromElsewhere(c, appUrl) },
      returnHeaders: true,
    });
    // 30일 연장과 만료된 쿠키 비우기가 브라우저에도 전해지게 한다.
    for (const cookie of headers.getSetCookie()) c.header('Set-Cookie', cookie, { append: true });
    timing.mark('session');
    if (!session) {
      c.set('viewer', null);
      return next();
    }

    const viewer = await loadViewer(pool, session.user.id);
    timing.mark('viewer');
    // 세션을 확인한 바로 뒤에 계정이 지워졌다.
    if (!viewer) return fail(c, 401, 'signed_out', 'account was deleted');
    if (viewer.status === 'suspended') {
      await pool.query('delete from session where "userId" = $1', [viewer.id]);
      return fail(c, 403, 'suspended', 'account is suspended');
    }
    // 다른 탭에서 계정을 바꾼 뒤 앞사람의 글이 저장되는 사고를 막는다. <img>가 부르는 사진 주소는 이 머리글이 없다.
    const expected = c.req.header('x-user-id');
    if (expected !== undefined && expected !== viewer.id) {
      return fail(c, 409, 'account_changed', 'signed in as another account');
    }
    if (!viewer.consented && !routesOf(c).some((route) => BEFORE_CONSENT.includes(route))) {
      return fail(c, 403, 'needs_consent', 'agree to the terms first');
    }
    const { status: _status, ...rest } = viewer;
    c.set('viewer', rest);
    return next();
  });

  // 6. 요청마다 표를 여러 개 읽는 bootstrap·소식 상세는 반복 호출로 DB 사용량이 바닥나지 않게 센다(M3).
  //    로그인한 사람(가입 동의 전 포함)은 사람마다 센다(R-1). 구글 계정 하나로 무제한 부르는 길을 막는다.
  //    로그인 없는 요청은 IP마다 센다. IP를 못 읽으면 세지 않는다. 모두를 한 통에 넣으면 한 사람이 전체를 막을 수 있어서다(그때는 Vercel 방화벽이 막는다).
  app.use('/api/*', async (c, next) => {
    if (!routesOf(c).some((route) => GUEST_LIMITED.includes(route))) return next();
    const viewer = c.get('viewer');
    const ip = viewer === null ? clientIp(c.req.raw, auth.options) : null;
    const allowed =
      viewer !== null
        ? await hitLimit(pool, `user:${viewer.id}`, USER_LIMIT.max, USER_LIMIT.windowSeconds)
        : ip === null || (await hitLimit(pool, `guest:${ip}`, GUEST_LIMIT.max, GUEST_LIMIT.windowSeconds));
    c.get('timing').mark('limit');
    if (!allowed) return fail(c, 429, 'too_many', 'too many requests, try again later');
    return next();
  });

  // 7. 관리자 주소는 관리자가 아니면 모두 404(비로그인·미등록 포함)
  app.use('/api/admin/*', needAdmin);

  // 주소 파일(담당 워커): bootstrap·me·photos = W1, posts·comments·reactions = W2, feeds·notifications·admin = W3
  app.route('/api', bootstrapRoutes(deps)); // GET /api/bootstrap
  app.route('/api/me', meRoutes(deps)); // POST /api/me/consent, POST /api/me/type, PUT /api/me/profile
  app.route('/api/photos', photoRoutes(deps)); // GET /api/photos/:userId
  app.route('/api', postRoutes(deps)); // POST /api/posts, PUT·DELETE /api/posts/:id, POST /api/posts/:id/view
  app.route('/api', commentRoutes(deps)); // POST /api/posts/:id/comments, PUT·DELETE /api/comments/:id
  app.route('/api', reactionRoutes(deps)); // PUT /api/hearts, PUT /api/scraps
  app.route('/api', feedRoutes(deps)); // GET /api/jobs/:id, GET /api/news/:id
  app.route('/api/notifications', notificationRoutes(deps)); // POST /api/notifications/read
  app.route('/api/admin', adminRoutes(deps)); // /api/admin/jobs, news, users/:id, approvals
  app.route('/api/admin', adminGeeknewsRoutes(deps)); // 개발계 전용: /api/admin/geeknews/collect, publishable, publish
  app.route('/api/admin', adminPublishRoutes(deps)); // 개발계 전용: /api/admin/publish/status, job, news

  app.notFound((c) => fail(c, 404, 'not_found', 'not found'));
  app.onError((error, c) => {
    logError(c, 500, error);
    monitor?.captureError(error, { method: c.req.method, route: routePath(c) });
    return fail(c, 500, 'server_error', 'unexpected error');
  });

  return app;
}

