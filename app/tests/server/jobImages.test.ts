/**
 * 이미지 공고(SPEC ADMIN-01·JOB-05): 이미지 파일은 저장하지 않고 원본 주소(imageUrls)만 담는다.
 * 허용한 호스트의 https 주소만, 최대 10개. POST·PUT이 검사하고 상세·목록에 같은 순서로 내려간다.
 */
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

const A = 'https://pds.saramin.co.kr/recruit/recruit/202612/15/a_recruit.png';
const B = 'https://file2.jobkorea.co.kr/Net/Mng/DownImage/CorpEditor?file_No=1943624';

const job = (over: Partial<JobInput> = {}): JobInput => ({
  platform: 'saramin',
  company: '가상핀테크',
  title: '서비스 기획자(신입)',
  url: 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1',
  content: '',
  hidden: false,
  ...over,
});

async function setup() {
  const o = openApp(pool);
  const admin = await o.join('admin@example.com', { role: 'ADMIN' });
  const member = await o.join('member@example.com');
  const as = (who: { cookie: string }) => (path: string, method = 'GET', body?: unknown) => o.call(path, { method, cookie: who.cookie, body });
  const seerOf = async (id: string) => {
    const v = (await loadViewer(pool, id))!;
    return { id: v.id, role: v.role, type: v.type, consented: v.consented, hasProfile: v.hasProfile, approval: v.approval };
  };
  return { ...o, admin, member, asAdmin: as(admin), asMember: as(member), seerOf };
}

const jobOf = async (r: Response) => ((await r.json()) as { job: LiveJob }).job;
const errorBody = async (r: Response) => ((await r.json()) as { error: { code: string; field?: string } }).error;
const countJobs = async () => (await pool.query<{ n: number }>('select count(*)::int as n from job')).rows[0]!.n;

describe('이미지 주소 등록·조회', () => {
  it('등록하면 순서대로 오고, 상세·목록에도 같다. 빼면 빈 배열이다', async () => {
    const { asAdmin, asMember, seerOf, member } = await setup();
    const created = await asAdmin('/api/admin/jobs', 'POST', job({ imageUrls: [B, A] }));
    expect(created.status).toBe(201);
    const j = await jobOf(created);
    expect(j.imageUrls).toEqual([B, A]);
    expect((await jobOf(await asMember(`/api/jobs/${j.id}`))).imageUrls).toEqual([B, A]);
    const [listed] = (await loadFeeds(pool, await seerOf(member.id))).jobs;
    expect(listed!.imageUrls).toEqual([B, A]);

    const plain = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ url: 'https://www.wanted.co.kr/wd/2' })));
    expect(plain.imageUrls).toEqual([]);
  });

  it('10개까지 받는다', async () => {
    const { asAdmin } = await setup();
    const ten = Array.from({ length: 10 }, (_, i) => `${A}?n=${i}`);
    const res = await asAdmin('/api/admin/jobs', 'POST', job({ imageUrls: ten }));
    expect(res.status).toBe(201);
    expect((await jobOf(res)).imageUrls).toEqual(ten);
  });

  it.each([
    ['11개', Array.from({ length: 11 }, (_, i) => `${A}?n=${i}`)],
    ['http', ['http://pds.saramin.co.kr/a.png']],
    ['허용하지 않은 호스트', ['https://images.example.com/a.png']],
    ['비슷한 호스트', ['https://pds.saramin.co.kr.example.com/a.png']],
    ['주소에 계정', ['https://user@pds.saramin.co.kr/a.png']],
    ['다른 포트', ['https://pds.saramin.co.kr:8443/a.png']],
    ['500자 넘음', [`https://pds.saramin.co.kr/${'a'.repeat(500)}.png`]],
    ['공백', ['https://pds.saramin.co.kr/a b.png']],
    ['data 주소', ['data:image/png;base64,AAAA']],
    ['글자가 아님', [1]],
    ['배열이 아님', A],
  ])('%s는 400 imageUrls이고 저장하지 않는다', async (_name, imageUrls) => {
    const { asAdmin } = await setup();
    const res = await asAdmin('/api/admin/jobs', 'POST', job({ imageUrls: imageUrls as string[] }));
    expect(res.status).toBe(400);
    expect(await errorBody(res)).toMatchObject({ code: 'bad_request', field: 'imageUrls' });
    expect(await countJobs()).toBe(0);
  });
});

describe('이미지 주소 수정', () => {
  it('빼면 그대로, []면 지우고, 새 목록은 통째로 바꾼다. 틀리면 그대로 둔다', async () => {
    const { asAdmin } = await setup();
    const { id } = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ imageUrls: [A] })));
    const put = (over: Partial<JobInput>) => asAdmin(`/api/admin/jobs/${id}`, 'PUT', job(over));

    expect((await jobOf(await put({ title: '제목만 고침' }))).imageUrls).toEqual([A]);
    expect((await jobOf(await put({ imageUrls: [B] }))).imageUrls).toEqual([B]);
    const bad = await put({ imageUrls: ['https://images.example.com/a.png'] });
    expect(bad.status).toBe(400);
    expect((await jobOf(await asAdmin(`/api/jobs/${id}`))).imageUrls).toEqual([B]);
    expect((await jobOf(await put({ imageUrls: [] }))).imageUrls).toEqual([]);
  });
});
