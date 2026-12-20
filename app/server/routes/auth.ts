/**
 * 밖에 여는 로그인 주소 세 개(LIVE-PLAN 2.3절, 참고 구현 그대로). 요청을 그대로 넘기지 않고 필요한 것만 담아 새로 만든다.
 * 그래서 돌아올 주소, ID 토큰, 더 넓은 권한처럼 Better Auth가 받아 주는 다른 값은 들어갈 수 없다.
 */
import { Hono, type Context } from 'hono';
import { SIGN_IN_ERRORS, type Auth } from '../auth.js';
import { fail, logError, readBody } from '../http.js';

/** 로그인에 성공하면 화면이 기억한 주소로 보내는 곳. 실패하면 /?error=코드로 간다. */
const SIGN_IN = { provider: 'google', callbackURL: '/#/login', errorCallbackURL: '/' };

const COPIED_HEADERS = ['cookie', 'user-agent', 'x-forwarded-for'];

export function authRoutes(auth: Auth, appUrl: string): Hono {
  const send = (c: Context, path: string, method: 'GET' | 'POST', body?: object) => {
    const headers = new Headers({ Origin: appUrl });
    for (const name of COPIED_HEADERS) {
      const value = c.req.header(name);
      if (value !== undefined) headers.set(name, value);
    }
    if (body) headers.set('Content-Type', 'application/json');
    return auth.handler(
      new Request(`${appUrl}/api/auth${path}`, {
        method,
        headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
  };
  const refuse = (c: Context, { status }: Response) =>
    status === 429
      ? fail(c, 429, 'too_many', 'too many requests')
      : fail(c, 500, 'server_error', 'unexpected error');

  const app = new Hono();

  app.post('/sign-in/social', async (c) => {
    const body = await readBody(c);
    if (body?.provider !== 'google') {
      return fail(c, 400, 'bad_request', 'provider must be google');
    }
    // 임의의 돌아갈 주소는 받지 않고, 개발계 여부로 같은 사이트의 고정 주소만 정한다.
    const target = body.analytics === 'off'
      ? { ...SIGN_IN, callbackURL: '/?analytics=off#/login', errorCallbackURL: '/?analytics=off' }
      : SIGN_IN;
    const response = await send(c, '/sign-in/social', 'POST', target);
    return response.ok ? response : refuse(c, response);
  });

  app.get('/callback/google', async (c) => {
    if (c.req.method !== 'GET') return c.notFound(); // HEAD도 여기로 온다.
    // 사람이 주소창으로 들어오는 곳이라 실패하거나 횟수 제한(429)에 걸려도 JSON 대신 첫 화면으로 보낸다.
    const response = await send(c, `/callback/google${new URL(c.req.url).search}`, 'GET').catch(
      (error: unknown) => {
        logError(c, 500, error);
        return new Response(null, { status: 500 });
      },
    );
    // 주소창에는 화면이 아는 코드만 남긴다. 구글이나 다른 사람이 붙인 값과 설명은 버린다.
    const to = new URL(response.headers.get('location') ?? '/?error=server_error', appUrl);
    const reason = to.searchParams.get('error');
    const error = SIGN_IN_ERRORS.find((code) => code === reason) ?? 'server_error';
    const qa = to.origin === new URL(appUrl).origin && to.searchParams.get('analytics') === 'off';
    const query = new URLSearchParams(qa ? { analytics: 'off', error } : { error });
    const headers = new Headers({
      Location: reason === null ? (qa ? '/?analytics=off#/login' : SIGN_IN.callbackURL) : `/?${query}`,
    });
    for (const cookie of response.headers.getSetCookie()) headers.append('Set-Cookie', cookie);
    return new Response(null, { status: 302, headers });
  });

  app.post('/sign-out', async (c) => {
    const response = await send(c, '/sign-out', 'POST');
    return response.ok ? response : refuse(c, response);
  });

  return app;
}
