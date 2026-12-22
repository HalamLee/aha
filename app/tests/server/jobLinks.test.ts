/**
 * 채용공고 하나에 플랫폼 원문 링크 여러 개(SPEC SRC-02·ADMIN-01 "추가 원문 링크")와 원문 게시일.
 * 대표 링크(url)는 그대로 두고 추가 링크(links)만 더한다. 어떤 공고의 어떤 링크와도 표준 모양(urlKey)이 같으면 막는다.
 */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { JobInput, LiveJob, SavedJob } from '../../src/live/contract.js';
import { loadViewer } from '../../server/guards.js';
import { loadBoard } from '../../server/load/board.js';
import { loadFeeds } from '../../server/load/feeds.js';
import { emptyTables, openApp, openTestDb } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

const SARAMIN = 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=999';
const JOBKOREA = 'https://www.jobkorea.co.kr/Recruit/GI_Read/4567';

const job = (over: Partial<JobInput> = {}): JobInput => ({
  platform: 'wanted',
  company: '가상핀테크',
  title: '서비스 기획자(신입)',
  url: 'https://www.wanted.co.kr/wd/12345',
  content: '주요 업무: 정산 서비스 기획',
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
const errorBody = async (r: Response) => ((await r.json()) as { error: { code: string; field?: string; id?: string } }).error;

describe('추가 원문 링크 등록·조회', () => {
  it('등록하면 순서대로 links가 오고, 상세·목록(bootstrap)에도 같은 links와 게시일이 온다', async () => {
    const { asAdmin, asMember, seerOf, member } = await setup();
    const created = await asAdmin(
      '/api/admin/jobs',
      'POST',
      job({
        postedOn: '2026-12-15',
        links: [
          { platform: 'saramin', url: `${SARAMIN}&utm_source=x` },
          { platform: 'etc', platformEtc: '링크드인', url: 'https://www.linkedin.com/jobs/view/1' },
          { platform: 'jobkorea', platformEtc: '버려짐', url: JOBKOREA },
        ],
      }),
    );
    expect(created.status).toBe(201);
    const j = await jobOf(created);
    const links = [
      { platform: 'saramin', url: `${SARAMIN}&utm_source=x` },
      { platform: 'etc', platformEtc: '링크드인', url: 'https://www.linkedin.com/jobs/view/1' },
      { platform: 'jobkorea', url: JOBKOREA },
    ];
    expect(j).toMatchObject({ url: 'https://www.wanted.co.kr/wd/12345', platform: 'wanted', postedOn: '2026-12-15', links });

    expect(await jobOf(await asMember(`/api/jobs/${j.id}`))).toMatchObject({ postedOn: '2026-12-15', links });
    const [listed] = (await loadFeeds(pool, await seerOf(member.id))).jobs;
    expect(listed).toMatchObject({ id: j.id, postedOn: '2026-12-15', links });
  });

  it('추가 링크가 없으면 links는 빈 배열이고 게시일은 없다(지금 공고와 같다)', async () => {
    const { asAdmin } = await setup();
    const j = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job()));
    expect(j.links).toEqual([]);
    expect(j.postedOn).toBeUndefined();
  });

  it('스크랩 saved.url은 대표 링크 그대로다', async () => {
    const { asAdmin, call, member, seerOf } = await setup();
    const j = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ links: [{ platform: 'saramin', url: SARAMIN }] })));
    await call('/api/scraps', { method: 'PUT', cookie: member.cookie, body: { targetType: 'job', targetId: j.id, on: true } });
    const saved = (await loadBoard(pool, await seerOf(member.id))).scraps[0]!.saved as SavedJob;
    expect(saved.url).toBe('https://www.wanted.co.kr/wd/12345');
  });
});

describe('고용형태(013)', () => {
  it('등록·상세에 그대로 오고, 수정에서 빼면 두고 빈 글자면 지운다. 30자를 넘으면 400', async () => {
    const { asAdmin } = await setup();
    const a = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ employment: '계약직 1년' })));
    expect(a.employment).toBe('계약직 1년');
    expect((await jobOf(await asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job()))).employment).toBe('계약직 1년');
    expect((await jobOf(await asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job({ employment: '' })))).employment).toBeUndefined();
    const long = await asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job({ employment: '가'.repeat(31) }));
    expect([long.status, (await errorBody(long)).field]).toEqual([400, 'employment']);
  });
});

describe('지역(017)', () => {
  it('안 적으면 서울이고, 수정에서 빼면 그대로 두고, 정해진 값만 받는다', async () => {
    const { asAdmin } = await setup();
    expect((await jobOf(await asAdmin('/api/admin/jobs', 'POST', job()))).region).toBe('seoul');
    const a = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ url: 'https://example.com/region/1', links: [], region: 'gyeonggi' })));
    expect(a.region).toBe('gyeonggi');
    const put = (over: Record<string, unknown>) => asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job({ url: 'https://example.com/region/1', links: [], ...over }));
    expect((await jobOf(await put({}))).region).toBe('gyeonggi');
    expect((await jobOf(await put({ region: 'seoul' }))).region).toBe('seoul');
    for (const region of ['busan', '', null]) {
      const bad = await put({ region });
      expect([bad.status, (await errorBody(bad)).field]).toEqual([400, 'region']);
    }
  });
});

describe('본문 크기', () => {
  it('칸마다 최대 길이(한글 원문 20,000자 + 긴 추가 링크 7개)여도 기본 본문 한도(64KB) 안이라 등록·수정된다', async () => {
    const { asAdmin } = await setup();
    const big = job({
      company: '가'.repeat(40),
      title: '나'.repeat(100),
      location: '다'.repeat(30),
      content: `${'가'.repeat(99)}\n`.repeat(200),
      links: Array.from({ length: 7 }, (_, i) => ({ platform: 'etc' as const, platformEtc: '라'.repeat(20), url: `https://example.com/${i}/${'a'.repeat(470)}` })),
    });
    expect(new TextEncoder().encode(JSON.stringify(big)).length).toBeGreaterThan(60 * 1024);
    const created = await asAdmin('/api/admin/jobs', 'POST', big);
    expect(created.status).toBe(201);
    expect((await asAdmin(`/api/admin/jobs/${(await jobOf(created)).id}`, 'PUT', big)).status).toBe(200);
  });
});

describe('추가 원문 링크 입력 검사', () => {
  it.each<[string, Partial<JobInput> | Record<string, unknown>, string]>([
    ['http 아닌 주소', { links: [{ platform: 'saramin', url: 'ftp://example.com/a' }] }, 'links'],
    ['없는 플랫폼', { links: [{ platform: 'linkedin', url: 'https://example.com/a' }] }, 'links'],
    ['기타인데 이름 없음', { links: [{ platform: 'etc', url: 'https://example.com/a' }] }, 'links'],
    ['모르는 칸', { links: [{ platform: 'saramin', url: 'https://example.com/a', main: true }] }, 'links'],
    ['8개', { links: Array.from({ length: 8 }, (_, i) => ({ platform: 'company', url: `https://example.com/${i}` })) }, 'links'],
    ['대표 링크와 같은 링크', { links: [{ platform: 'wanted', url: 'https://www.wanted.co.kr/wd/12345?utm_source=a' }] }, 'links'],
    ['추가 링크끼리 같은 링크', { links: [{ platform: 'saramin', url: SARAMIN }, { platform: 'saramin', url: `${SARAMIN}&utm_medium=b` }] }, 'links'],
    ['없는 게시일', { postedOn: '2026-02-30' }, 'postedOn'],
  ])('%s → 400', async (_name, over, field) => {
    const { asAdmin } = await setup();
    const response = await asAdmin('/api/admin/jobs', 'POST', { ...job(), ...over });
    expect(response.status).toBe(400);
    expect(await errorBody(response)).toMatchObject({ code: 'bad_request', field });
    expect((await pool.query('select count(*)::int as n from job')).rows[0].n).toBe(0);
  });
});

describe('추가 원문 링크 중복(어떤 공고의 어떤 링크와도)', () => {
  it('추가 링크가 다른 공고의 대표 링크와 같으면 409 + 그 공고 id + field links.N', async () => {
    const { asAdmin } = await setup();
    const first = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ url: SARAMIN, platform: 'saramin' })));
    const response = await asAdmin(
      '/api/admin/jobs',
      'POST',
      job({ links: [{ platform: 'jobkorea', url: JOBKOREA }, { platform: 'saramin', url: `${SARAMIN}&utm_source=z` }] }),
    );
    expect(response.status).toBe(409);
    expect(await errorBody(response)).toMatchObject({ code: 'duplicate_url', id: first.id, field: 'links.1' });
    expect((await pool.query('select count(*)::int as n from job_link')).rows[0].n).toBe(0);
  });

  it('대표 링크가 다른 공고의 추가 링크와 같으면 409 + 그 공고 id + field url', async () => {
    const { asAdmin } = await setup();
    const first = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ links: [{ platform: 'saramin', url: SARAMIN }] })));
    const response = await asAdmin('/api/admin/jobs', 'POST', job({ platform: 'saramin', url: SARAMIN }));
    expect(response.status).toBe(409);
    expect(await errorBody(response)).toMatchObject({ code: 'duplicate_url', id: first.id, field: 'url' });
  });

  it('추가 링크끼리도 공고를 넘어 막고, 숨기거나 지운 공고의 추가 링크와도 겹친다', async () => {
    const { asAdmin } = await setup();
    const first = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ links: [{ platform: 'saramin', url: SARAMIN }] })));
    const again = () =>
      asAdmin('/api/admin/jobs', 'POST', job({ url: 'https://www.wanted.co.kr/wd/2', links: [{ platform: 'saramin', url: SARAMIN }] }));
    expect((await again()).status).toBe(409);
    await asAdmin(`/api/admin/jobs/${first.id}/hidden`, 'PUT', { hidden: true });
    expect((await again()).status).toBe(409);
    expect((await asAdmin(`/api/admin/jobs/${first.id}`, 'DELETE')).status).toBe(204);
    const response = await again();
    expect(response.status).toBe(409);
    expect((await errorBody(response)).id).toBe(first.id);
  });

  it('수정: 자기 링크를 그대로 두거나 대표·추가를 서로 바꿔도 통과하고, 다른 공고의 링크와 같아지면 409', async () => {
    const { asAdmin } = await setup();
    const a = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ links: [{ platform: 'saramin', url: SARAMIN }] })));
    await asAdmin('/api/admin/jobs', 'POST', job({ url: 'https://example.com/b', platform: 'company' }));

    const same = await asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job({ title: '그대로 저장', links: [{ platform: 'saramin', url: SARAMIN }] }));
    expect(same.status).toBe(200);
    const swapped = await asAdmin(
      `/api/admin/jobs/${a.id}`,
      'PUT',
      job({ platform: 'saramin', url: SARAMIN, links: [{ platform: 'wanted', url: 'https://www.wanted.co.kr/wd/12345' }] }),
    );
    expect(swapped.status).toBe(200);
    expect(await jobOf(swapped)).toMatchObject({ platform: 'saramin', url: SARAMIN, links: [{ platform: 'wanted', url: 'https://www.wanted.co.kr/wd/12345' }] });

    const clash = await asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job({ platform: 'saramin', url: SARAMIN, links: [{ platform: 'company', url: 'https://example.com/b/' }] }));
    expect(clash.status).toBe(409);
    expect((await errorBody(clash)).field).toBe('links.0');
  });

  it('수정에서 links를 빼면 그대로 두고, 빈 배열이면 모두 지운다. 지운 링크는 다른 공고가 쓸 수 있다', async () => {
    const { asAdmin } = await setup();
    const a = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ postedOn: '2026-12-01', links: [{ platform: 'saramin', url: SARAMIN }] })));
    const kept = await jobOf(await asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job({ title: '링크 칸 없이 저장' })));
    expect(kept).toMatchObject({ title: '링크 칸 없이 저장', postedOn: '2026-12-01', links: [{ platform: 'saramin', url: SARAMIN }] });

    const cleared = await jobOf(await asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job({ links: [], postedOn: '' })));
    expect(cleared.links).toEqual([]);
    expect(cleared.postedOn).toBeUndefined();
    expect((await asAdmin('/api/admin/jobs', 'POST', job({ platform: 'saramin', url: SARAMIN }))).status).toBe(201);
  });

  it('links를 빼고 대표 링크를 남겨 둔 자기 추가 링크와 같게 고치면 400 field url', async () => {
    const { asAdmin } = await setup();
    const a = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job({ links: [{ platform: 'saramin', url: SARAMIN }] })));
    const response = await asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job({ platform: 'saramin', url: SARAMIN }));
    expect(response.status).toBe(400);
    expect(await errorBody(response)).toMatchObject({ code: 'bad_request', field: 'url' });
  });

  it('없는 공고·지운 공고를 고치면 404', async () => {
    const { asAdmin } = await setup();
    const a = await jobOf(await asAdmin('/api/admin/jobs', 'POST', job()));
    await asAdmin(`/api/admin/jobs/${a.id}`, 'DELETE');
    expect((await asAdmin(`/api/admin/jobs/${a.id}`, 'PUT', job({ links: [] }))).status).toBe(404);
    expect((await asAdmin('/api/admin/jobs/00000000-0000-4000-8000-000000000009', 'PUT', job())).status).toBe(404);
  });
});
