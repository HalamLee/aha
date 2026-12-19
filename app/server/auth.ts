/**
 * Better Auth 설정(LIVE-PLAN 2.3절, 참고 구현 auth.ts에서 초대·메일을 뺐다). 들어올 수 있는 길은 구글 하나다.
 * 가입 승인과 초대 명단은 없다: 구글이 확인한(verified) 이메일이면 누구나 가입된다.
 * 밖에서 부를 수 있는 주소는 routes/auth.ts가 정한다. 회원 행(member)은 첫 요청 때 guards.ts의 ensureMember가 만든다.
 */
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import type { Pool } from 'pg';
import type { SignInError } from '../src/live/contract.js';
import type { EnvName } from './env.js';
import { errorCode } from './errorCode.js';

export type AuthEnv = Record<Extract<EnvName, 'APP_URL' | 'BETTER_AUTH_SECRET' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>, string>;

/** 로그인에 실패해 '/?error=코드'로 보낼 때 쓰는 코드. 이 밖의 값은 server_error로 바꾼다. */
export const SIGN_IN_ERRORS: readonly SignInError[] = ['access_denied', 'suspended', 'email_not_verified', 'server_error'];

const DAY = 60 * 60 * 24;

/** 다시 로그인하는 회원이 정지됐는지. 회원 행이 아직 없으면 정지가 아니다. */
async function isSuspended(pool: Pool, userId: string | undefined): Promise<boolean> {
  if (userId === undefined) return false;
  const { rows } = await pool.query<{ status: string }>('select status from member where user_id = $1', [userId]);
  return rows[0]?.status === 'suspended';
}

export const authOptions = (pool: Pool, env: AuthEnv) =>
  ({
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: pool,
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: 'select_account',
        disableIdTokenSignIn: true,
      },
    },
    // cookieCache는 켜지 않는다. 켜면 정지한 사람이 몇 분 더 쓸 수 있다. 30일, 하루에 한 번 연장(SPEC 3절)
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    account: { updateAccountOnSignIn: false, accountLinking: { enabled: false } },
    // 서버 함수끼리 메모리를 나누지 않아서 DB에 센다.
    // 로그인 시작은 구글로 보낼 주소만 만들어서(맞힐 비밀번호가 없다) 넉넉하게 연다. 기본 규칙(10초 3번)이면
    // 공인 IP 하나를 함께 쓰는 교실에서 동시에 누를 때 429가 쏟아진다(SECURITY-REVIEW M2).
    rateLimit: { enabled: true, storage: 'database', customRules: { '/sign-in/social': { window: 60, max: 60 } } },
    user: {
      validateUserInfo: async ({ user, source }) => {
        try {
          if (source.oauth?.providerId !== 'google') return { error: 'access_denied' };
          if (user.emailVerified !== true) return { error: 'email_not_verified' };
          if (source.action === 'sign-in' && (await isSuspended(pool, user.id))) return { error: 'suspended' };
          return undefined;
        } catch (error) {
          console.error(`admission failed ${errorCode(error)}`);
          return { error: 'server_error' };
        }
      },
    },
    databaseHooks: {
      // 구글 사진은 쓰지 않는다. 이름은 남겨 프로필 이름 칸을 미리 채우는 데 쓴다(SPEC PROF-01).
      user: { create: { before: async (user) => ({ data: { ...user, image: null } }) } },
      // 구글 토큰은 로그인을 확인하는 데만 쓰고 저장하지 않는다.
      account: {
        create: {
          before: async (account) => ({
            data: {
              ...account,
              accessToken: null,
              refreshToken: null,
              idToken: null,
              accessTokenExpiresAt: null,
              refreshTokenExpiresAt: null,
              scope: null,
            },
          }),
        },
      },
    },
    // 테스트에서는 돌아올 주소 검사가 꺼지는 것이 기본값이라 직접 켠다.
    advanced: { disableOriginCheck: false },
    onAPIError: { errorURL: '/' },
    // 원래 글에는 주소나 이메일이 섞일 수 있어 오류의 종류만 남긴다.
    logger: {
      log: (level, _message, ...args: unknown[]) =>
        console.error(`auth ${level} ${errorCode(args.find((arg) => arg instanceof Error))}`),
    },
  }) satisfies BetterAuthOptions;

export const createAuth = (pool: Pool, env: AuthEnv) => betterAuth(authOptions(pool, env));
export type Auth = ReturnType<typeof createAuth>;
