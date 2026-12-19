/** 검사 순서(LIVE-PLAN 2.4절)와 공통 응답, 데모·실제 모드의 입구(api/index.ts). 주소별 기능 테스트는 W1~W3 파일에 있다. */
import type { Context, Hono } from 'hono';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app.js';
import { cookiesOf } from '../../server/fakeGoogle.js';
import { needConsent, needLogin, needProfile, viewerOf } from '../../server/guards.js';
import type { AppEnv } from '../../server/http.js';
import { APP_URL, emptyTables, errorOf, openApp, openTestDb, testEnv } from './helpers.js';

const SECRET = 'password authentication failed for hunter2 at db.example.com';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));
afterEach(() => vi.restoreAllMocks());

/** 시험용 주소를 더한 앱. 앱을 한 번 부르기 전에만 더할 수 있다. */
function probed() {
  const opened = openApp(pool);
  const app = opened.app as Hono<AppEnv>;
  const ok = (c: Context<AppEnv>) => c.json({ id: c.get('viewer')?.id ?? null });
  app.get('/api/probe/open', ok);
  app.get('/api/probe/login', needLogin, ok);
  app.get('/api/probe/consent', needConsent, ok);
  app.get('/api/probe/profile', needProfile, (c) => c.json({ id: viewerOf(c).id }));
  app.get('/api/admin/probe', ok);
  app.post('/api/posts', (c) => c.json({ ok: true }));
  app.post('/api/probe/write', needLogin, ok);
  app.get('/api/probe/broken/:id', () => {
    throw new Error(SECRET);
  });
  return opened;
}

const jsonPost = (body: string, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { Origin: APP_URL, 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)), ...headers },
  body,
});

describe('공통 응답', () => {
  it('GET /api/health는 로그인 없이 200이고 DB를 부르지 않는다', async () => {
    const query = vi.fn(async () => {
      throw new Error(SECRET);
    });
    const app = createApp({ pool: { query, connect: query } as unknown as Pool, env: testEnv });
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(query).not.toHaveBeenCalled();
  });

  it.each(['/api', '/api/a', '/api/a/b', '/api/health/more', '/api/auth/get-session', '/api/admin/jobs'])(
    '없는 주소 %s는 JSON 404다',
    async (path) => {
      const response = await probed().call(path);
      expect(response.status).toBe(404);
      expect(response.headers.get('content-type')).toContain('application/json');
      expect(await response.json()).toEqual({ error: { code: 'not_found', message: 'not found' } });
    },
  );

  it('모든 응답이 no-store다(성공, 404, 오류)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { call } = probed();
    for (const path of ['/api/health', '/api/nothing', '/api/probe/broken/1', '/api/bootstrap']) {
      expect((await call(path)).headers.get('cache-control'), path).toBe('no-store');
    }
  });

  it('예상하지 못한 오류는 500이고, 응답과 로그에 내부 정보와 주소의 값이 없다', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await probed().call('/api/probe/broken/moa@example.com');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: 'server_error', message: 'unexpected error' } });
    expect(log.mock.calls).toEqual([['GET /api/probe/broken/:id 500 Error']]);
  });
});

describe('쓰기 요청의 출처와 본문 종류', () => {
  it('Origin이 다르거나 없으면 403 bad_origin', async () => {
    const { app } = probed();
    const elsewhere = await app.request('/api/probe/write', jsonPost('{}', { Origin: 'https://evil.example.com' }));
    expect(elsewhere.status).toBe(403);
    expect(await errorOf(elsewhere)).toBe('bad_origin');
    const slash = await app.request('/api/probe/write', jsonPost('{}', { Origin: `${APP_URL}/` }));
    expect(await errorOf(slash)).toBe('bad_origin');
    const none = await app.request('/api/probe/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(none.status).toBe(403);
    expect(await errorOf(none)).toBe('bad_origin');
  });

  it('JSON이 아닌 본문은 403 bad_content_type(폼 전송으로는 못 보낸다)', async () => {
    const { app } = probed();
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      const response = await app.request('/api/probe/write', jsonPost('{}', { 'Content-Type': type }));
      expect(response.status, type).toBe(403);
      expect(await errorOf(response)).toBe('bad_content_type');
    }
  });

  it('출처와 종류가 맞으면 다음 검사(로그인)로 간다', async () => {
    const response = await probed().app.request('/api/probe/write', jsonPost('{}'));
    expect(response.status).toBe(401);
    expect(await errorOf(response)).toBe('signed_out');
  });
});

describe('본문 크기', () => {
  const sized = (bytes: number) => JSON.stringify({ text: 'a'.repeat(bytes - 11) });

  it('기본은 64KB까지, 넘으면 413 too_long', async () => {
    const { app } = probed();
    expect((await app.request('/api/probe/write', jsonPost(sized(64 * 1024)))).status).toBe(401);
    const over = await app.request('/api/probe/write', jsonPost(sized(64 * 1024 + 1)));
    expect(over.status).toBe(413);
    expect(await errorOf(over)).toBe('too_long');
  });

  it('게시글 저장(POST /api/posts)은 128KB까지', async () => {
    const { app } = probed();
    // 실제 게시글 주소(W2)가 붙은 뒤로는 로그인 검사가 먼저 답하므로(401), 크기 검사를 지났는지만 본다.
    expect((await app.request('/api/posts', jsonPost(sized(128 * 1024)))).status).toBe(401);
    expect((await app.request('/api/posts', jsonPost(sized(128 * 1024 + 1)))).status).toBe(413);
  });
});

describe('세션과 요청한 사람', () => {
  it('비로그인은 bootstrap이 열리고 me는 null, 로그인이 필요한 주소는 401', async () => {
    const { call } = probed();
    const response = await call('/api/bootstrap');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      me: null,
      db: { users: [], posts: [], comments: [], hearts: {}, scraps: [], jobs: [], news: [], sources: [] },
    });
    expect(await errorOf(await call('/api/probe/login'))).toBe('signed_out');
    expect(await (await call('/api/probe/open')).json()).toEqual({ id: null });
  });

  it('처음 가입하면 첫 요청에서 회원 행이 생긴다: 역할 MEMBER, 구분 없음(가입 동의 때 고름), 동의 전', async () => {
    const { call, enter, idOf } = probed();
    const cookie = await enter('member01@example.com');
    const id = await idOf('member01@example.com');
    expect((await pool.query('select 1 from member where user_id = $1', [id])).rowCount).toBe(0);
    expect((await call('/api/bootstrap', { cookie })).status).toBe(200);
    const { rows } = await pool.query('select role, type, status, consented_at from member where user_id = $1', [id]);
    expect(rows).toEqual([{ role: 'MEMBER', type: null, status: 'active', consented_at: null }]);
  });

  it('구글 토큰과 사진은 저장하지 않고 이름은 남긴다', async () => {
    const { signIn } = probed();
    await signIn({ email: 'member02@example.com', name: '구글 이름' });
    const { rows: accounts } = await pool.query('select "accessToken", "refreshToken", "idToken", scope from account');
    expect(accounts).toEqual([{ accessToken: null, refreshToken: null, idToken: null, scope: null }]);
    const { rows: users } = await pool.query('select name, image from "user"');
    expect(users).toEqual([{ name: '구글 이름', image: null }]);
  });

  it('구글이 확인하지 않은 이메일은 가입을 거절한다', async () => {
    const response = await probed().signIn({ email: 'unverified@example.com', email_verified: false });
    expect(response.headers.get('location')).toBe('/?error=email_not_verified');
    expect((await pool.query('select 1 from "user"')).rowCount).toBe(0);
  });

  it('동의 전에는 bootstrap(과 동의·로그아웃)만, 나머지는 403 needs_consent', async () => {
    const { call, join } = probed();
    const { cookie } = await join('member03@example.com', { consented: false, profile: false });
    expect((await call('/api/bootstrap', { cookie })).status).toBe(200);
    expect(await errorOf(await call('/api/probe/login', { cookie }))).toBe('needs_consent');
    expect(await errorOf(await call('/api/probe/open', { cookie }))).toBe('needs_consent');
  });

  it('주소별 검사: 동의만 했으면 needProfile에서 403 needs_profile, 등록하면 통과', async () => {
    const { call, join } = probed();
    const plain = await join('member04@example.com', { profile: false });
    expect(await (await call('/api/probe/consent', { cookie: plain.cookie })).json()).toEqual({ id: plain.id });
    expect(await errorOf(await call('/api/probe/profile', { cookie: plain.cookie }))).toBe('needs_profile');
    const done = await join('member05@example.com');
    expect(await (await call('/api/probe/profile', { cookie: done.cookie })).json()).toEqual({ id: done.id });
  });

  it('승인 대기·거절인 강사·매니저는 프로필이 있어도 needProfile에서 403 needs_approval, 승인되면 통과', async () => {
    const { call, join } = probed();
    const waiting = await join('teacher@example.com', { type: 'INSTRUCTOR', approval: 'pending' });
    expect(await (await call('/api/probe/consent', { cookie: waiting.cookie })).json()).toEqual({ id: waiting.id });
    expect(await errorOf(await call('/api/probe/profile', { cookie: waiting.cookie }))).toBe('needs_approval');
    await pool.query(`update member set approval = 'rejected' where user_id = $1`, [waiting.id]);
    expect(await errorOf(await call('/api/probe/profile', { cookie: waiting.cookie }))).toBe('needs_approval');
    await pool.query(`update member set approval = 'approved' where user_id = $1`, [waiting.id]);
    expect((await call('/api/probe/profile', { cookie: waiting.cookie })).status).toBe(200);
  });

  it('수강생은 수강생 항목까지 있어야, 매니저·강사는 공통 프로필만 있으면 등록 상태다', async () => {
    const { call, join } = probed();
    const staff = await join('manager@example.com', { type: 'MANAGER' });
    expect((await call('/api/probe/profile', { cookie: staff.cookie })).status).toBe(200);
    const student = await join('member06@example.com');
    await pool.query('delete from student_profile where user_id = $1', [student.id]);
    expect(await errorOf(await call('/api/probe/profile', { cookie: student.cookie }))).toBe('needs_profile');
  });

  it('X-User-Id가 세션의 사람과 다르면 409 account_changed, 같으면 통과', async () => {
    const { call, join } = probed();
    const { cookie, id } = await join('member07@example.com');
    const other = await call('/api/probe/login', { cookie, headers: { 'X-User-Id': 'someone-else' } });
    expect(other.status).toBe(409);
    expect(await errorOf(other)).toBe('account_changed');
    expect((await call('/api/probe/login', { cookie, headers: { 'X-User-Id': id } })).status).toBe(200);
  });

  it('정지된 사람은 다음 요청에서 403 suspended이고 세션이 지워지며, 다시 로그인할 수 없다', async () => {
    const { call, join, signIn } = probed();
    const { cookie, id } = await join('member08@example.com');
    await pool.query(`update member set status = 'suspended' where user_id = $1`, [id]);
    const response = await call('/api/bootstrap', { cookie });
    expect(response.status).toBe(403);
    expect(await errorOf(response)).toBe('suspended');
    expect((await pool.query('select 1 from session where "userId" = $1', [id])).rowCount).toBe(0);
    expect(await errorOf(await call('/api/probe/login', { cookie }))).toBe('signed_out');
    expect((await signIn({ email: 'member08@example.com' })).headers.get('location')).toBe('/?error=suspended');
  });

  it('로그아웃하면 세션이 끝난다', async () => {
    const { call, join } = probed();
    const { cookie } = await join('member09@example.com');
    const out = await call('/api/auth/sign-out', { method: 'POST', cookie });
    expect(out.status).toBe(200);
    const cleared = cookiesOf(out);
    expect(await errorOf(await call('/api/probe/login', { cookie: cleared || cookie }))).toBe('signed_out');
  });
});

describe('관리자 주소', () => {
  it('비로그인·미등록·일반 회원에게는 404, ADMIN에게만 열린다', async () => {
    const { call, join } = probed();
    expect((await call('/api/admin/probe')).status).toBe(404);
    const fresh = await join('member10@example.com', { profile: false });
    expect((await call('/api/admin/probe', { cookie: fresh.cookie })).status).toBe(404);
    const member = await join('member11@example.com');
    const refused = await call('/api/admin/probe', { cookie: member.cookie });
    expect(refused.status).toBe(404);
    expect(await errorOf(refused)).toBe('not_found');
    const admin = await join('member12@example.com', { role: 'ADMIN' });
    expect(await (await call('/api/admin/probe', { cookie: admin.cookie })).json()).toEqual({ id: admin.id });
  });
});

describe('입구(api/index.ts)', () => {
  const keys = ['VITE_APP_MODE', 'DATABASE_URL', 'APP_URL', 'BETTER_AUTH_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'];
  beforeEach(() => {
    vi.resetModules();
    for (const key of keys) vi.stubEnv(key, '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(['', 'demo'])('VITE_APP_MODE=%s(데모)면 설정 없이 모든 /api에 JSON 404', async (mode) => {
    vi.stubEnv('VITE_APP_MODE', mode);
    const { default: app } = (await import('../../api/index.js')) as { default: Hono };
    for (const path of ['/api/health', '/api/bootstrap', '/api/auth/sign-in/social']) {
      const response = await app.request(path, { method: path.includes('sign-in') ? 'POST' : 'GET' });
      expect(response.status, path).toBe(404);
      expect(await response.json()).toEqual({ error: { code: 'not_found', message: 'not found' } });
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('live인데 설정이 없으면 이름만 알리고 멈춘다(값은 없다)', async () => {
    vi.stubEnv('VITE_APP_MODE', 'live');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', SECRET);
    const error = await import('../../api/index.js').catch((reason: unknown) => reason);
    expect(String(error)).toContain('DATABASE_URL, APP_URL');
    expect(String(error)).toContain('GOOGLE_CLIENT_ID');
    expect(String(error)).not.toContain('GOOGLE_CLIENT_SECRET');
    expect(String(error)).not.toContain(SECRET);
  });

  it('모르는 모드 값은 조용히 데모가 되지 않고 멈춘다', async () => {
    vi.stubEnv('VITE_APP_MODE', 'Live');
    expect(String(await import('../../api/index.js').catch((reason: unknown) => reason))).toContain('VITE_APP_MODE');
  });
});
