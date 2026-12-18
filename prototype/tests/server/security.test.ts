/**
 * 보안 검토(docs/SECURITY-REVIEW.md) 발견을 고친 뒤, 재현하던 요청이 막히는지 본다. 항목 ID별로 describe를 나눈다.
 * M2(로그인 시작 횟수)는 auth.test.ts, L7(사진 메타데이터)은 photo.test.ts에 있다.
 */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BootstrapResponse } from '../../src/live/contract.js';
import { GUEST_LIMIT } from '../../server/app.js';
import { emptyTables, errorOf, openApp, openTestDb } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

const fromIp = (ip: string) => ({ 'X-Forwarded-For': ip });

describe('M3 로그인 없이 부르는 읽기의 IP별 제한', () => {
  it('같은 IP의 비로그인 bootstrap은 1분 120번까지 200이고, 121번째는 429 too_many다', async () => {
    const { call } = openApp(pool);
    for (let i = 0; i < GUEST_LIMIT.max; i += 1) {
      expect((await call('/api/bootstrap', { headers: fromIp('203.0.113.7') })).status).toBe(200);
    }
    const over = await call('/api/bootstrap', { headers: fromIp('203.0.113.7') });
    expect(over.status).toBe(429);
    expect(await errorOf(over)).toBe('too_many');
    // 소식 한 건도 같은 통을 쓴다.
    expect((await call('/api/news/00000000-0000-0000-0000-000000000000', { headers: fromIp('203.0.113.7') })).status).toBe(429);
    // 다른 IP는 따로 센다.
    expect((await call('/api/bootstrap', { headers: fromIp('198.51.100.9') })).status).toBe(200);
  });

  it('로그인한 사람은 같은 IP여도 세지 않는다', async () => {
    const { call, join } = openApp(pool);
    const { cookie } = await join('member01@example.com');
    await pool.query(`insert into app_rate (key, count) values ('guest:203.0.113.7', $1)`, [GUEST_LIMIT.max]);
    expect((await call('/api/bootstrap', { headers: fromIp('203.0.113.7') })).status).toBe(429);
    expect((await call('/api/bootstrap', { cookie, headers: fromIp('203.0.113.7') })).status).toBe(200);
  });

  it('1분이 지나면 다시 1번부터 센다', async () => {
    const { call } = openApp(pool);
    await pool.query(
      `insert into app_rate (key, count, window_start) values ('guest:203.0.113.7', $1, now() - interval '61 seconds')`,
      [GUEST_LIMIT.max],
    );
    expect((await call('/api/bootstrap', { headers: fromIp('203.0.113.7') })).status).toBe(200);
    const { rows } = await pool.query(`select count from app_rate where key = 'guest:203.0.113.7'`);
    expect(rows).toEqual([{ count: 1 }]);
  });
});

/** 가상 작성자가 글 하나와 댓글 하나를 쓴다. */
async function writePostAndComment(app: ReturnType<typeof openApp>, cookie: string) {
  const made = await app.call('/api/posts', { method: 'POST', cookie, body: { category: 'free', title: '가상 제목', body: '<p>가상 본문</p>' } });
  const { post } = (await made.json()) as { post: { id: string } };
  await app.call(`/api/posts/${post.id}/comments`, { method: 'POST', cookie, body: { body: '가상 댓글' } });
  return post.id;
}

describe('L1 가입 동의 전 계정의 bootstrap', () => {
  it('동의 전이면 me만 받고 글 본문·댓글·회원 이름은 비로그인처럼 받지 않는다', async () => {
    const app = openApp(pool);
    const writer = await app.join('writer01@example.com', { name: '가상작성자' });
    await writePostAndComment(app, writer.cookie);
    const before = await app.join('before01@example.com', { consented: false, profile: false });

    const { me, db } = (await (await app.call('/api/bootstrap', { cookie: before.cookie })).json()) as BootstrapResponse;
    expect(me).toMatchObject({ id: before.id, consentedAt: null });
    expect(db.users).toEqual([]);
    expect(db.posts[0]).not.toHaveProperty('body');
    expect(db.posts[0]?.authorId).toBeNull();
    expect(db.comments[0]).not.toHaveProperty('body');
    expect(db.comments[0]).not.toHaveProperty('authorId');
    expect(db.scraps).toEqual([]);
  });

  it('동의하면 바로 본문·댓글·이름을 받는다', async () => {
    const app = openApp(pool);
    const writer = await app.join('writer01@example.com', { name: '가상작성자' });
    await writePostAndComment(app, writer.cookie);
    const after = await app.join('after01@example.com', { profile: false });

    const { db } = (await (await app.call('/api/bootstrap', { cookie: after.cookie })).json()) as BootstrapResponse;
    expect(db.posts[0]?.body).toBe('<p>가상 본문</p>');
    expect(db.comments[0]?.body).toBe('가상 댓글');
    expect(db.users).toEqual([{ id: writer.id, isAdmin: false, name: '가상작성자' }]);
  });
});
