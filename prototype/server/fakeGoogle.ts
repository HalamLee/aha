/**
 * 로컬(pnpm dev:server)과 서버 테스트에서 구글 대신 답하는 곳. 실제 배포(api/index.ts)는 이 파일을 쓰지 않는다.
 * 구글 서버만 바꿔치기하므로 state, 코드 교환, 가입 검사, 저장까지 실제 로그인과 같은 길을 지난다.
 */
import { randomInt } from 'node:crypto';

export interface GooglePerson {
  email: string;
  email_verified?: boolean;
  /** 구글 계정의 고유 번호. 적지 않으면 이메일로 정한다. */
  sub?: string;
  name?: string;
  picture?: string;
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** 구글이 로그인한 사람에게 주는 일회용 코드. 여기서는 사람의 정보를 그대로 담는다. */
export const codeFor = (person: GooglePerson): string => encode(person);

/**
 * 이 프로세스의 fetch를 바꾼다. 구글 토큰 주소에는 여기서 답한다.
 * 다른 주소는 others가 있으면 그것으로 보내고, 없으면 막는다(로컬과 시험).
 */
export function installFakeGoogle(others?: typeof fetch): void {
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== 'https://oauth2.googleapis.com/token') {
      if (others) return others(input, init);
      throw new Error('가짜 구글을 쓰는 동안에는 밖으로 연결하지 않습니다');
    }
    const text = input instanceof Request ? await input.text() : String(init?.body);
    const code = new URLSearchParams(text).get('code') ?? '';
    const person = JSON.parse(Buffer.from(code, 'base64url').toString()) as GooglePerson;
    const claims = {
      email_verified: true,
      sub: `sub-${person.email.toLowerCase()}`,
      name: '구글 이름',
      picture: 'https://img.example.com/photo.png',
      ...person,
    };
    return Response.json({
      access_token: 'fake-access-token',
      refresh_token: 'fake-refresh-token',
      id_token: `${encode({ alg: 'none' })}.${encode(claims)}.fake-signature`,
      expires_in: 3600,
      scope: 'openid email profile',
      token_type: 'Bearer',
    });
  };
}

/** 응답이 심은 쿠키를 다음 요청에 보낼 모양으로 바꾼다. */
export const cookiesOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0] ?? '')
    .filter((cookie) => !cookie.endsWith('='))
    .join('; ');

interface Requestable {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>;
}

/** 로그인을 시작하고 구글에서 돌아오는 데까지 하고, 마지막 응답을 돌려준다. */
export async function signInWithGoogle(
  app: Requestable,
  appUrl: string,
  person: GooglePerson,
): Promise<Response> {
  const started = await app.request('/api/auth/sign-in/social', {
    method: 'POST',
    headers: {
      Origin: appUrl,
      'Content-Type': 'application/json',
      // 여러 사람이 잇달아 들어와도 횟수 제한에 걸리지 않게 사람마다 다른 주소에서 온 것으로 한다.
      'X-Forwarded-For': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`,
    },
    body: JSON.stringify({ provider: 'google' }),
  });
  if (!started.ok) return started;
  const { url } = (await started.json()) as { url: string };
  const query = new URLSearchParams({
    code: codeFor(person),
    state: new URL(url).searchParams.get('state') ?? '',
  });
  return app.request(`/api/auth/callback/google?${query}`, {
    headers: { Cookie: cookiesOf(started) },
  });
}
