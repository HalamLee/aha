/**
 * 구글 로그인과 가입(LIVE-PLAN 2.3·2.4절, 2.6절 변경 상자, 8.2절 auth.test.ts). 담당: W1.
 * ADMIN_EMAILS는 없다(변경 상자 7번): 역할은 언제나 MEMBER로 시작하고, 관리자는 DB에서 지정한다.
 * 회원 행 생성·정지·동의 전 검사의 기본은 app.test.ts에 있고, 여기서는 로그인 주소와 가입 뒤 상태를 본다.
 */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BootstrapResponse } from '../../src/live/contract.js';
import { cookiesOf } from '../../server/fakeGoogle.js';
import { APP_URL, emptyTables, errorOf, openApp, openTestDb } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

const meOf = async (call: ReturnType<typeof openApp>['call'], cookie: string) =>
  ((await (await call('/api/bootstrap', { cookie })).json()) as BootstrapResponse).me;

describe('가입과 역할', () => {
  it('처음 가입하면 MEMBER·STUDENT·동의 전이고, me에 구글 이름이 있다', async () => {
    const { call, enter } = openApp(pool);
    const cookie = await enter('member01@example.com');
    expect(await meOf(call, cookie)).toMatchObject({
      googleName: '구글 이름',
      role: 'MEMBER',
      type: 'STUDENT',
      status: 'active',
      consentedAt: null,
      hasProfile: false,
      notifRead: [],
    });
  });

  it('DB에서 ADMIN으로 지정한 사람은 다시 로그인해도 ADMIN이다', async () => {
    const { call, join, signIn } = openApp(pool);
    const { id } = await join('admin@example.com');
    await pool.query(`update member set role = 'ADMIN' where user_id = $1`, [id]);
    const again = await signIn({ email: 'admin@example.com' });
    expect(again.headers.get('location')).toBe('/#/login');
    expect(await meOf(call, cookiesOf(again))).toMatchObject({ id, role: 'ADMIN' });
  });

  it('가입한 뒤에 강사·매니저 이메일로 등록돼도 다시 로그인만으로는 유형이 바뀌지 않는다(관리자 주소가 바꾼다)', async () => {
    const { call, join, signIn } = openApp(pool);
    const { id } = await join('late@example.com');
    await pool.query(`insert into staff_email (email, type) values ('late@example.com', 'MANAGER')`);
    const again = await signIn({ email: 'late@example.com' });
    expect(await meOf(call, cookiesOf(again))).toMatchObject({ id, type: 'STUDENT' });
  });

  it('같은 구글 계정으로 두 번 들어와도 회원은 한 명이다', async () => {
    const { call, enter } = openApp(pool);
    await meOf(call, await enter('member02@example.com'));
    await meOf(call, await enter('member02@example.com'));
    expect((await pool.query('select count(*)::int as n from member')).rows).toEqual([{ n: 1 }]);
    expect((await pool.query('select count(*)::int as n from account')).rows).toEqual([{ n: 1 }]);
  });
});

describe('로그인 주소', () => {
  it('구글 로그인 주소는 계정 고르기 화면으로 보낸다', async () => {
    const { call } = openApp(pool);
    const response = await call('/api/auth/sign-in/social', { method: 'POST', body: { provider: 'google' } });
    expect(response.status).toBe(200);
    const url = new URL(((await response.json()) as { url: string }).url);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('prompt')).toBe('select_account');
    expect(url.searchParams.get('redirect_uri')).toBe(`${APP_URL}/api/auth/callback/google`);
  });

  it('구글이 아닌 방식은 400이고, 열지 않은 /api/auth 주소는 404다', async () => {
    const { call } = openApp(pool);
    expect(await errorOf(await call('/api/auth/sign-in/social', { method: 'POST', body: { provider: 'github' } }))).toBe('bad_request');
    const closed = [
      ['GET', '/api/auth/get-session'],
      ['POST', '/api/auth/sign-up/email'],
      ['POST', '/api/auth/sign-in/email'],
      ['GET', '/api/auth/list-sessions'],
    ];
    for (const [method, path] of closed) {
      expect((await call(path!, { method: method!, ...(method === 'POST' ? { body: {} } : {}) })).status, path).toBe(404);
    }
  });

  it('로그인 쿠키는 HttpOnly·Secure·SameSite=Lax이고 30일이다', async () => {
    const response = await openApp(pool).signIn({ email: 'member03@example.com' });
    const session = response.headers.getSetCookie().find((cookie) => cookie.includes('session_token='));
    expect(session).toBeDefined();
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/Secure/i);
    expect(session).toMatch(/SameSite=Lax/i);
    expect(session).toMatch(new RegExp(`Max-Age=${30 * 24 * 60 * 60}`));
  });

  it('구글에서 취소하고 돌아오면 /?error=access_denied, 모르는 오류와 상태가 맞지 않는 요청은 server_error로 보낸다', async () => {
    const { call } = openApp(pool);
    const started = await call('/api/auth/sign-in/social', { method: 'POST', body: { provider: 'google' } });
    const state = new URL(((await started.json()) as { url: string }).url).searchParams.get('state') ?? '';
    const cancelled = await call(`/api/auth/callback/google?${new URLSearchParams({ error: 'access_denied', state })}`, {
      cookie: cookiesOf(started),
    });
    expect(cancelled.status).toBe(302);
    expect(cancelled.headers.get('location')).toBe('/?error=access_denied');

    const forged = await call(`/api/auth/callback/google?${new URLSearchParams({ code: 'x', state: 'forged' })}`);
    expect(forged.headers.get('location')).toBe('/?error=server_error');
    expect((await pool.query('select 1 from "user"')).rowCount).toBe(0);
  });
});

describe('동의 전', () => {
  it('bootstrap·동의·로그아웃만 되고 프로필 저장과 사진은 403 needs_consent', async () => {
    const { call, enter } = openApp(pool);
    const cookie = await enter('member04@example.com');
    expect((await call('/api/bootstrap', { cookie })).status).toBe(200);
    expect(await errorOf(await call('/api/me/profile', { method: 'PUT', cookie, body: { name: '가' } }))).toBe('needs_consent');
    expect(await errorOf(await call('/api/photos/anyone', { cookie }))).toBe('needs_consent');
    expect((await call('/api/me/consent', { method: 'POST', cookie, body: { termsVersion: 'v1' } })).status).toBe(200);
    expect(await errorOf(await call('/api/me/profile', { method: 'PUT', cookie, body: {} }))).toBe('bad_request');
    expect((await call('/api/auth/sign-out', { method: 'POST', cookie })).status).toBe(200);
    expect(await meOf(call, cookie)).toBeNull();
  });
});
