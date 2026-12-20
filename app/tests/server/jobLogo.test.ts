/** 회사 로고(2026-12-20 사용자 결정으로 없앰): 012의 logo_url 칸은 남지만 받지도 내보내지도 않는다. */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { JobInput, LiveJob } from '../../src/live/contract.js';
import { loadViewer } from '../../server/guards.js';
import { loadFeeds } from '../../server/load/feeds.js';
import { emptyTables, openApp, openTestDb } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

const job = (over: Partial<JobInput> = {}): JobInput => ({
  platform: 'saramin',
  company: '(주)가상핀테크',
  title: '서비스 기획자(신입)',
  url: 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1',
  content: '본문',
  hidden: false,
  ...over,
});

async function setup() {
  const o = openApp(pool);
  const admin = await o.join('admin@example.com', { role: 'ADMIN' });
  const member = await o.join('member@example.com');
  const asAdmin = (path: string, method = 'GET', body?: unknown) => o.call(path, { method, cookie: admin.cookie, body });
  const listed = async () => {
    const v = (await loadViewer(pool, member.id))!;
    return (await loadFeeds(pool, { id: v.id, role: v.role, type: v.type, consented: v.consented, hasProfile: v.hasProfile, approval: v.approval })).jobs[0]!;
  };
  return { asAdmin, listed };
}

const jobOf = async (r: Response) => ((await r.json()) as { job: LiveJob }).job;

describe('회사 로고는 쓰지 않아요', () => {
  it('logoUrl을 보내면 400이고, 응답에는 칸이 없다', async () => {
    const { asAdmin, listed } = await setup();
    const sent = await asAdmin('/api/admin/jobs', 'POST', { ...job(), logoUrl: 'https://static.wanted.co.kr/a.png' });
    expect(sent.status).toBe(400);
    const created = await asAdmin('/api/admin/jobs', 'POST', job());
    expect(created.status).toBe(201);
    expect(await jobOf(created)).not.toHaveProperty('logoUrl');
    // 012 칸에 남은 값도 내보내지 않는다
    await pool.query("update job set logo_url = 'https://static.wanted.co.kr/a.png'");
    expect(await listed()).not.toHaveProperty('logoUrl');
  });
});
