/** POST /api/notifications/read: 읽음 키 저장은 내 것만, 201개 이상 400(LIVE-PLAN 8.2절 notifications.test.ts) */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { emptyTables, errorOf, openApp, openTestDb } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

const READ = '/api/notifications/read';
const keysOf = async (userId: string) =>
  (await pool.query<{ key: string }>('select key from notif_read where user_id = $1 order by key', [userId])).rows.map((r) => r.key);

describe('알림 읽음 저장', () => {
  it('비로그인은 401', async () => {
    const response = await openApp(pool).call(READ, { method: 'POST', body: { keys: ['comment:1'] } });
    expect(response.status).toBe(401);
    expect(await errorOf(response)).toBe('signed_out');
  });

  it('저장하면 204이고 내 행으로만 들어간다. 같은 키를 또 보내도 한 행이다', async () => {
    const { call, join } = openApp(pool);
    const a = await join('a@example.com');
    const b = await join('b@example.com');
    const send = (cookie: string, keys: string[]) => call(READ, { method: 'POST', cookie, body: { keys } });

    const first = await send(a.cookie, ['comment:c1', 'job:j1:d3', 'comment:c1']);
    expect(first.status).toBe(204);
    expect(await first.text()).toBe('');
    expect((await send(a.cookie, ['comment:c1', 'comment:c2'])).status).toBe(204);
    expect(await keysOf(a.id)).toEqual(['comment:c1', 'comment:c2', 'job:j1:d3']);
    expect(await keysOf(b.id)).toEqual([]);
  });

  it('요청 본문에 다른 사람의 ID를 보내도 받지 않는다(모르는 칸은 400)', async () => {
    const { call, join } = openApp(pool);
    const a = await join('a@example.com');
    const b = await join('b@example.com');
    const response = await call(READ, { method: 'POST', cookie: a.cookie, body: { keys: ['comment:c1'], userId: b.id } });
    expect(response.status).toBe(400);
    expect(await keysOf(b.id)).toEqual([]);
  });

  it('200개까지 되고 201개는 400, 빈 목록·빈 키·81자 키·문자열이 아닌 값도 400', async () => {
    const { call, join } = openApp(pool);
    const a = await join('a@example.com');
    const send = (keys: unknown) => call(READ, { method: 'POST', cookie: a.cookie, body: { keys } });
    const many = (n: number) => Array.from({ length: n }, (_, i) => `comment:${i}`);

    expect((await send(many(200))).status).toBe(204);
    const over = await send(many(201));
    expect(over.status).toBe(400);
    expect(await errorOf(over)).toBe('bad_request');
    for (const bad of [[], [''], ['a'.repeat(81)], [1], 'comment:1', null]) {
      expect((await send(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await send(['a'.repeat(80)])).status).toBe(204);
    expect(await keysOf(a.id)).toHaveLength(201);
  });

  it('깨진 본문은 400', async () => {
    const { app, join } = openApp(pool);
    const a = await join('a@example.com');
    const response = await app.request(READ, {
      method: 'POST',
      headers: { Origin: 'https://aha.example.com', 'Content-Type': 'application/json', Cookie: a.cookie },
      body: '{not json',
    });
    expect(response.status).toBe(400);
  });

  it('프로필 미등록 로그인 회원도 저장할 수 있다. 가입 동의 전에는 403', async () => {
    const { call, join } = openApp(pool);
    const fresh = await join('fresh@example.com', { profile: false });
    expect((await call(READ, { method: 'POST', cookie: fresh.cookie, body: { keys: ['x'] } })).status).toBe(204);
    const early = await join('early@example.com', { consented: false, profile: false });
    const blocked = await call(READ, { method: 'POST', cookie: early.cookie, body: { keys: ['x'] } });
    expect(blocked.status).toBe(403);
    expect(await errorOf(blocked)).toBe('needs_consent');
  });

  it('사람마다 1000개까지만 기억하고 오래된 것부터 지운다', async () => {
    const { call, join } = openApp(pool);
    const a = await join('a@example.com');
    const b = await join('b@example.com');
    await pool.query(
      `insert into notif_read (user_id, key, read_at) select $1, 'old:' || g, now() - interval '1 day' - g * interval '1 second' from generate_series(1, 1000) g`,
      [a.id],
    );
    await pool.query(`insert into notif_read (user_id, key) values ($1, 'mine')`, [b.id]);
    expect((await call(READ, { method: 'POST', cookie: a.cookie, body: { keys: ['new:1', 'new:2'] } })).status).toBe(204);
    const keys = await keysOf(a.id);
    expect(keys).toHaveLength(1000);
    expect(keys).toContain('new:1');
    expect(keys).not.toContain('old:1000'); // 가장 오래된 것
    expect(await keysOf(b.id)).toEqual(['mine']); // 다른 사람 것은 건드리지 않는다
  });
});
