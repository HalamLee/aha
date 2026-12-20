/**
 * 서버 테스트가 함께 쓰는 도우미(참고 구현 tests/server/helpers.ts 방식).
 * 파일마다 메모리 PGlite + 마이그레이션 + 가짜 구글. W1~W3 테스트도 이 파일을 쓴다.
 * join()은 프로필 주소(W1)를 거치지 않고 SQL로 "동의·프로필 등록을 마친 회원"을 만든다. 그래서 W2·W3가 W1을 기다리지 않아도 된다.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import type { Approval, Role, UserType } from '../../src/live/contract.js';
import { runMigrations } from '../../scripts/runMigrations.js';
import { createApp, type AppDeps } from '../../server/app.js';
import { createPool } from '../../server/db.js';
import { cookiesOf, installFakeGoogle, signInWithGoogle, type GooglePerson } from '../../server/fakeGoogle.js';
import { ensureMember } from '../../server/guards.js';
import { LOCAL_POOL, openLocalDb } from '../../server/localDb.js';

export const APP_URL = 'https://aha.example.com';

export const testEnv = {
  APP_URL,
  BETTER_AUTH_SECRET: `${randomUUID()}${randomUUID()}`,
  GOOGLE_CLIENT_ID: 'test-client',
  GOOGLE_CLIENT_SECRET: randomUUID(),
};

/** 보통은 PGlite를 쓴다. TEST_DATABASE_URL이 있으면 그 PostgreSQL에 임시 DB를 만들어 실제 동시 연결로 확인한다. */
export async function openTestDb(): Promise<{ pool: pg.Pool; close: () => Promise<void> }> {
  const server = process.env.TEST_DATABASE_URL;
  if (!server) {
    const db = await openLocalDb(0);
    return migrated(createPool(db.url, LOCAL_POOL), db.close);
  }
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: server });
  await admin.connect();
  await admin.query(`create database ${name}`);
  const url = Object.assign(new URL(server), { pathname: `/${name}` }).href;
  return migrated(createPool(url), async () => {
    await admin.query(`drop database ${name} with (force)`);
    await admin.end();
  });
}

async function migrated(pool: pg.Pool, closeDb: () => Promise<void>) {
  const client = await pool.connect();
  await runMigrations(client, 'migrations');
  client.release();
  return {
    pool,
    close: async () => {
      await pool.end();
      await closeDb();
    },
  };
}

const tableNames = async (pool: pg.Pool) =>
  (
    await pool.query<{ name: string }>(
      `select table_name as name from information_schema.tables
       where table_schema = 'public' and table_name <> 'schema_migration'`,
    )
  ).rows.map(({ name }) => name);

export async function emptyTables(pool: pg.Pool): Promise<void> {
  await pool.query(`truncate ${(await tableNames(pool)).map((name) => `"${name}"`).join(', ')}`);
}

/** 모든 표의 모든 값. 남으면 안 되는 값이 어디에도 없는지 볼 때 쓴다. */
export async function dumpTables(pool: pg.Pool): Promise<Record<string, unknown[]>> {
  const dump: Record<string, unknown[]> = {};
  for (const name of await tableNames(pool)) dump[name] = (await pool.query(`select * from "${name}"`)).rows;
  return dump;
}

export interface Call {
  method?: string;
  cookie?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

/** 수강생 항목의 올바른 예(코드는 src/mock/codes.ts의 목록에 있는 값) */
export const STUDENT_FIELDS = {
  goal: 'job',
  prevJobs: ['pm'],
  prevDomains: ['finance'],
  wantJobs: ['pm'],
  wantDomains: ['fintech'],
  sido: '서울특별시',
  sigungu: '영등포구',
  gender: 'f',
} as const;

export interface JoinOptions {
  role?: Role;
  /** 기본 STUDENT(가입 동의 때 고른 회원 구분) */
  type?: UserType;
  /** 기본 approved. 강사·매니저의 승인 대기·거절을 만들 때 */
  approval?: Approval;
  /** 기본 true. false면 가입 동의 전 */
  consented?: boolean;
  /** 기본 true. false면 프로필 미등록 */
  profile?: boolean;
  name?: string;
}

/** 앱 하나와, 그 앱을 화면처럼 부르는 함수들. 앱을 한 번 부르기 전에는 app.get(...)으로 시험용 주소를 더할 수 있다. */
export function openApp(pool: pg.Pool, extra: Omit<AppDeps, 'pool' | 'env'> = {}) {
  installFakeGoogle();
  const app = createApp({ pool, env: testEnv, ...extra });

  const call = (path: string, { method = 'GET', cookie, body, headers }: Call = {}) =>
    app.request(path, {
      method,
      headers: {
        ...(method === 'GET' || method === 'HEAD' ? {} : { Origin: APP_URL }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const signIn = (person: GooglePerson) => signInWithGoogle(app, APP_URL, person);

  /** 로그인하고 쿠키를 돌려준다. 거절되면 던진다. */
  const enter = async (email: string): Promise<string> => {
    const response = await signIn({ email });
    if (response.headers.get('location') !== '/#/login') {
      throw new Error(`로그인하지 못했습니다: ${response.headers.get('location')}`);
    }
    return cookiesOf(response);
  };

  const idOf = async (email: string): Promise<string> =>
    (await pool.query<{ id: string }>('select id from "user" where lower(email) = lower($1)', [email])).rows[0]?.id ?? '';

  /** 로그인하고 회원 행을 만든 뒤, 옵션대로 동의·유형·역할·프로필을 SQL로 채운다. */
  const join = async (email: string, options: JoinOptions = {}) => {
    const { role = 'MEMBER', type = 'STUDENT', approval = 'approved', consented = true, profile = true, name = email.split('@')[0]!.slice(0, 20) } = options;
    const cookie = await enter(email);
    const id = await idOf(email);
    await ensureMember(pool, id);
    await pool.query(
      `update member set role = $2, type = $3, requested_type = $3, approval = $5,
         requested_at = case when $5 = 'approved' then null else now() end,
         consented_at = case when $4 then now() else null end, terms_version = case when $4 then 'v1' else null end
       where user_id = $1`,
      [id, role, type, consented, approval],
    );
    if (profile) {
      await pool.query('insert into profile (user_id, name) values ($1, $2)', [id, name]);
      const { rows } = await pool.query<{ type: UserType }>('select type from member where user_id = $1', [id]);
      if (rows[0]?.type === 'STUDENT') {
        const f = STUDENT_FIELDS;
        await pool.query(
          `insert into student_profile (user_id, goal, prev_jobs, prev_domains, want_jobs, want_domains, sido, sigungu, gender)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [id, f.goal, f.prevJobs, f.prevDomains, f.wantJobs, f.wantDomains, f.sido, f.sigungu, f.gender],
        );
      }
    }
    return { cookie, id };
  };

  return { app, call, signIn, enter, idOf, join };
}

export const errorOf = async (response: Response): Promise<string | undefined> =>
  ((await response.json()) as { error?: { code: string } }).error?.code;
