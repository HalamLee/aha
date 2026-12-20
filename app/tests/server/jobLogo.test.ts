/**
 * 회사 로고(SPEC ADMIN-01): 로고 파일은 저장하지 않고 원본 주소(logoUrl)만 담는다.
 * 허용한 호스트의 https 주소만. PUT에서 빼면 그대로, ''이면 지운다.
 */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { JobInput, LiveJob } from '../../src/live/contract.js';
import { LOGO_HOSTS } from '../../src/lib/imageUrls.js';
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

const A = `https://${LOGO_HOSTS[0]}/logo/a.png`;
const B = `https://${LOGO_HOSTS[0]}/logo/b.png`;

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

describe('회사 로고 주소', () => {
  it('등록하면 상세·목록에 오고, 안 넣으면 칸이 없다', async () => {
    const { asAdmin, listed } = await setup();
    const created = await asAdmin('/api/admin/jobs', 'POST', job({ logoUrl: A }));
    expect(created.status).toBe(201);
    const j = await jobOf(created);
    expect(j.logoUrl).toBe(A);
    expect((await jobOf(await asAdmin(`/api/jobs/${j.id}`))).logoUrl).toBe(A);
    expect((await listed()).logoUrl).toBe(A);

    for (const [n, over] of [[2, {}], [3, { logoUrl: '' }]] as const) {
      const plain = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ ...over, url: `https://www.wanted.co.kr/wd/${n}` })));
      expect(plain).not.toHaveProperty('logoUrl');
    }
  });

  it.each([
    ['http', `http://${LOGO_HOSTS[0]}/a.png`],
    ['허용하지 않은 호스트', 'https://images.example.com/a.png'],
    ['비슷한 호스트', `https://${LOGO_HOSTS[0]}.example.com/a.png`],
    ['500자 넘음', `https://${LOGO_HOSTS[0]}/${'a'.repeat(500)}.png`],
    ['data 주소', 'data:image/png;base64,AAAA'],
    ['글자가 아님', 1],
    ['null', null],
  ])('%s는 POST·PUT 모두 400 logoUrl이고 저장하지 않는다', async (_name, logoUrl) => {
    const { asAdmin } = await setup();
    const bad = job({ logoUrl: logoUrl as string });
    const posted = await asAdmin('/api/admin/jobs', 'POST', bad);
    expect(posted.status).toBe(400);
    expect(await posted.json()).toMatchObject({ error: { code: 'bad_request', field: 'logoUrl' } });
    expect((await pool.query('select 1 from job')).rowCount).toBe(0);

    const { id } = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ logoUrl: A })));
    expect((await asAdmin(`/api/admin/jobs/${id}`, 'PUT', bad)).status).toBe(400);
    expect((await jobOf(await asAdmin(`/api/jobs/${id}`))).logoUrl).toBe(A);
  });

  it('PUT에서 빼면 그대로, 새 주소는 바꾸고, 빈 글자는 지운다', async () => {
    const { asAdmin } = await setup();
    const { id } = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ logoUrl: A })));
    const put = (over: Partial<JobInput>) => asAdmin(`/api/admin/jobs/${id}`, 'PUT', job(over));

    expect((await jobOf(await put({ title: '제목만 고침' }))).logoUrl).toBe(A);
    expect((await jobOf(await put({ logoUrl: B }))).logoUrl).toBe(B);
    expect(await jobOf(await put({ logoUrl: '' }))).not.toHaveProperty('logoUrl');
  });
});
