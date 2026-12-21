/**
 * 관리자 주소(채용·소식·회원 관리·강사/매니저 이메일)와 채용·소식 상세, bootstrap용 조회(load/feeds), 원문 링크 표준 모양(urlKey).
 * LIVE-PLAN 8.2절 admin.test.ts 항목. 공용 helpers.ts는 고치지 않고 이 파일 안에 도우미를 둔다.
 */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { JobInput, NewsInput } from '../../src/live/contract.js';
import { loadViewer } from '../../server/guards.js';
import { loadFeeds } from '../../server/load/feeds.js';
import { urlKey } from '../../server/urlKey.js';
import { emptyTables, errorOf, openApp, openTestDb } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

const job = (over: Partial<JobInput> = {}): JobInput => ({
  platform: 'wanted',
  company: '가상핀테크',
  title: '서비스 기획자(신입)',
  url: 'https://www.wanted.co.kr/wd/12345',
  content: '주요 업무: 정산 서비스 기획',
  hidden: false,
  ...over,
});

const news = (over: Partial<NewsInput> = {}): NewsInput => ({
  platform: 'email',
  category: 'fintech',
  outlet: '가상 뉴스레터',
  title: '이번 주 핀테크 소식',
  url: 'https://news.example.com/issue/1',
  publishedAt: new Date().toISOString().slice(0, 10),
  content: '본문',
  hidden: false,
  ...over,
});

/** 관리자 한 명, 일반 회원 한 명을 만들고 부르기 쉬운 함수를 돌려준다 */
async function setup() {
  const o = openApp(pool);
  const admin = await o.join('admin@example.com', { role: 'ADMIN', name: '노은재' });
  const member = await o.join('member@example.com', { name: '한나래' });
  const as = (who: { cookie: string }) => (path: string, method = 'GET', body?: unknown) => o.call(path, { method, cookie: who.cookie, body });
  const seerOf = async (id: string) => {
    const v = (await loadViewer(pool, id))!;
    return { id: v.id, role: v.role, type: v.type, consented: v.consented, hasProfile: v.hasProfile, approval: v.approval };
  };
  return { ...o, admin, member, asAdmin: as(admin), asMember: as(member), seerOf };
}

const idOfBody = async (r: Response, key: 'job' | 'news') => ((await r.json()) as Record<string, { id: string }>)[key]!.id;

describe('urlKey: 원문 링크 표준 모양', () => {
  it.each([
    ['https://www.wanted.co.kr/wd/12345?utm_source=x&search_uuid=y', 'https://www.wanted.co.kr/wd/12345'],
    ['http://WWW.WANTED.co.kr/wd/12345/', 'https://www.wanted.co.kr/wd/12345'],
    ['https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=999&utm_medium=a&view_type=list', 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=999'],
    ['https://www.jobkorea.co.kr/Recruit/GI_Read/4567?Oem_Code=C1&logpath=1', 'https://www.jobkorea.co.kr/Recruit/GI_Read/4567'],
    ['https://career.rememberapp.co.kr/job/posting/77?source=list', 'https://career.rememberapp.co.kr/job/posting/77'],
    ['https://jumpit.saramin.co.kr/position/88?ref=a', 'https://jumpit.saramin.co.kr/position/88'],
    ['https://Example.com/Careers/Data/?utm_campaign=z&fbclid=1&id=7#top', 'https://example.com/Careers/Data?id=7'],
    ['https://example.com/a?b=2&a=1', 'https://example.com/a?a=1&b=2'],
    ['https://example.com/', 'https://example.com'],
  ])('%s → %s', (raw, expected) => {
    expect(urlKey(raw)).toBe(expected);
  });

  it('http(s)가 아니거나 읽을 수 없으면 null', () => {
    for (const bad of ['', 'not a url', 'ftp://example.com/a', 'javascript:alert(1)']) expect(urlKey(bad)).toBeNull();
  });
});

describe('관리자 주소는 관리자가 아니면 모두 404', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  const addresses: [string, string, unknown?][] = [
    ['POST', '/api/admin/jobs', job()],
    ['PUT', `/api/admin/jobs/${ID}`, job()],
    ['PUT', `/api/admin/jobs/${ID}/hidden`, { hidden: true }],
    ['DELETE', `/api/admin/jobs/${ID}`],
    ['POST', '/api/admin/news', news()],
    ['PUT', `/api/admin/news/${ID}`, news()],
    ['PUT', `/api/admin/news/${ID}/hidden`, { hidden: true }],
    ['DELETE', `/api/admin/news/${ID}`],
    ['PUT', '/api/admin/users/someone', { status: 'suspended' }],
    ['GET', '/api/admin/approvals'],
    ['POST', '/api/admin/approvals/someone', { decision: 'approve' }],
  ];

  it('비로그인·미등록·일반 회원·강사', async () => {
    const o = openApp(pool);
    const member = await o.join('member@example.com');
    const fresh = await o.join('fresh@example.com', { profile: false });
    const teacher = await o.join('teacher@example.com', { type: 'INSTRUCTOR' });
    for (const [who, cookie] of [['비로그인', undefined], ['일반', member.cookie], ['미등록', fresh.cookie], ['강사', teacher.cookie]] as const) {
      for (const [method, path, body] of addresses) {
        const response = await o.call(path, { method, cookie, body });
        expect(response.status, `${who} ${method} ${path}`).toBe(404);
        expect(await errorOf(response)).toBe('not_found');
      }
    }
  });
});

describe('채용 등록·수정·숨김·삭제', () => {
  it('등록하면 201이고 등록한 관리자와 content가 남는다. 수정하면 등록 시각은 그대로다', async () => {
    const { asAdmin, admin } = await setup();
    const created = await asAdmin('/api/admin/jobs', 'POST', job({ deadline: '2026-12-31', location: '서울 마포구' }));
    expect(created.status).toBe(201);
    const { job: j } = (await created.json()) as { job: Record<string, unknown> };
    expect(j).toMatchObject({ platform: 'wanted', company: '가상핀테크', deadline: '2026-12-31', hidden: false, recruitClosed: false, content: '주요 업무: 정산 서비스 기획' });
    expect(new Date(j.collectedAt as string).toISOString()).toBe(j.collectedAt);
    const by = await pool.query('select created_by from job where id = $1', [j.id]);
    expect(by.rows[0].created_by).toBe(admin.id);

    const edited = await asAdmin(`/api/admin/jobs/${j.id}`, 'PUT', job({ title: '수정한 제목', url: 'https://www.wanted.co.kr/wd/12345?utm_source=mail' }));
    expect(edited.status).toBe(200);
    const after = ((await edited.json()) as { job: Record<string, unknown> }).job;
    expect(after).toMatchObject({ title: '수정한 제목', postedAt: j.postedAt, collectedAt: j.collectedAt });
    expect(after.deadline).toBeUndefined(); // 수정은 칸 전체를 바꾼다(마감일을 비웠으니 상시)
  });

  it('platform이 etc면 이름이 필요하고, etc가 아니면 이름은 버려진다', async () => {
    const { asAdmin } = await setup();
    const missing = await asAdmin('/api/admin/jobs', 'POST', job({ platform: 'etc' }));
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: { field: string } }).error.field).toBe('platformEtc');
    const ok = await asAdmin('/api/admin/jobs', 'POST', job({ platform: 'etc', platformEtc: '링크드인', url: 'https://example.com/a' }));
    expect(((await ok.json()) as { job: { platformEtc: string } }).job.platformEtc).toBe('링크드인');
    const dropped = await asAdmin('/api/admin/jobs', 'POST', job({ platformEtc: '버려짐', url: 'https://www.wanted.co.kr/wd/2' }));
    expect(((await dropped.json()) as { job: { platformEtc?: string } }).job.platformEtc).toBeUndefined();
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['짧은 제목', { title: '가' }, 'title'],
    ['회사명 없음', { company: '  ' }, 'company'],
    ['http 아닌 주소', { url: 'ftp://example.com/a' }, 'url'],
    ['500자 넘는 주소', { url: `https://example.com/${'a'.repeat(500)}` }, 'url'],
    ['없는 플랫폼', { platform: 'linkedin' }, 'platform'],
    ['없는 날짜', { deadline: '2026-02-30' }, 'deadline'],
    ['근무지 31자', { location: '가'.repeat(31) }, 'location'],
    ['본문 20001자', { content: 'a'.repeat(20001) }, 'content'],
    ['모르는 칸', { admin: true }, ''],
    ['hidden 빠짐', { hidden: undefined }, 'hidden'],
  ])('입력 검사: %s → 400', async (_name, over, field) => {
    const { asAdmin } = await setup();
    const response = await asAdmin('/api/admin/jobs', 'POST', { ...job(), ...over });
    expect(response.status).toBe(400);
    const error = ((await response.json()) as { error: { code: string; field?: string } }).error;
    expect(error.code).toBe('bad_request');
    if (field) expect(error.field).toBe(field);
  });

  it('같은 원문 링크는 꼬리표만 달라도 409 duplicate_url + 기존 id. 숨김·삭제한 것과도 겹친다', async () => {
    const { asAdmin } = await setup();
    const first = await idOfBody(await asAdmin('/api/admin/jobs', 'POST', job()), 'job');
    const dup = await asAdmin('/api/admin/jobs', 'POST', job({ url: 'http://WWW.wanted.co.kr/wd/12345/?utm_source=a&search_uuid=b' }));
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ error: { code: 'duplicate_url', id: first } });

    await asAdmin(`/api/admin/jobs/${first}/hidden`, 'PUT', { hidden: true });
    expect((await asAdmin('/api/admin/jobs', 'POST', job())).status).toBe(409);
    expect((await asAdmin(`/api/admin/jobs/${first}`, 'DELETE')).status).toBe(204);
    expect((await asAdmin('/api/admin/jobs', 'POST', job())).status).toBe(409);
  });

  it('수정으로 다른 공고의 링크와 같아지면 409, 자기 링크 그대로는 통과', async () => {
    const { asAdmin } = await setup();
    const a = await idOfBody(await asAdmin('/api/admin/jobs', 'POST', job({ url: 'https://example.com/a' })), 'job');
    await asAdmin('/api/admin/jobs', 'POST', job({ url: 'https://example.com/b' }));
    expect((await asAdmin(`/api/admin/jobs/${a}`, 'PUT', job({ url: 'https://example.com/b?utm_source=x' }))).status).toBe(409);
    expect((await asAdmin(`/api/admin/jobs/${a}`, 'PUT', job({ url: 'https://example.com/a', title: '그대로 저장' }))).status).toBe(200);
  });

  it('숨기면 일반 회원의 목록·상세에서 사라지고 ADMIN은 계속 보며, 다시 보이게 하면 돌아온다', async () => {
    const { asAdmin, asMember, seerOf, admin, member } = await setup();
    const id = await idOfBody(await asAdmin('/api/admin/jobs', 'POST', job()), 'job');
    expect((await loadFeeds(pool, await seerOf(member.id))).jobs.map((j) => j.id)).toEqual([id]);

    const hidden = await asAdmin(`/api/admin/jobs/${id}/hidden`, 'PUT', { hidden: true });
    expect(((await hidden.json()) as { job: { hidden: boolean } }).job.hidden).toBe(true);
    expect((await loadFeeds(pool, await seerOf(member.id))).jobs).toEqual([]);
    expect((await loadFeeds(pool, await seerOf(admin.id))).jobs.map((j) => j.hidden)).toEqual([true]);
    expect((await asMember(`/api/jobs/${id}`)).status).toBe(404);
    expect((await asAdmin(`/api/jobs/${id}`)).status).toBe(200);

    await asAdmin(`/api/admin/jobs/${id}/hidden`, 'PUT', { hidden: false });
    expect((await asMember(`/api/jobs/${id}`)).status).toBe(200);
  });

  it('삭제하면 모두에게서 사라지고(ADMIN 포함), 없는 번호·두 번 삭제는 404', async () => {
    const { asAdmin, seerOf, admin } = await setup();
    const id = await idOfBody(await asAdmin('/api/admin/jobs', 'POST', job()), 'job');
    expect((await asAdmin(`/api/admin/jobs/${id}`, 'DELETE')).status).toBe(204);
    expect((await asAdmin(`/api/admin/jobs/${id}`, 'DELETE')).status).toBe(404);
    expect((await asAdmin(`/api/admin/jobs/${id}`, 'PUT', job())).status).toBe(404);
    expect((await asAdmin(`/api/jobs/${id}`)).status).toBe(404);
    expect((await loadFeeds(pool, await seerOf(admin.id))).jobs).toEqual([]);
    expect((await asAdmin('/api/admin/jobs/not-a-uuid', 'DELETE')).status).toBe(404);
  });
});

describe('채용공고 목록·상세 공개 범위', () => {
  it('비로그인도 채용공고 목록과 상세를 보며 목록에는 본문이 없고 스크랩은 로그인해야 한다', async () => {
    const { asAdmin, asMember, call, seerOf, member } = await setup();
    const id = await idOfBody(await asAdmin('/api/admin/jobs', 'POST', job({ deadline: '2099-01-01' })), 'job');
    const guest = (await loadFeeds(pool, null)).jobs;
    expect(guest).toHaveLength(1);
    expect(guest[0]).not.toHaveProperty('content');
    const response = await call(`/api/jobs/${id}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ job: { id, content: '주요 업무: 정산 서비스 기획' } });
    expect((await call('/api/scraps', { method: 'PUT', body: { targetType: 'job', targetId: id, on: true } })).status).toBe(401);
    await asAdmin(`/api/admin/jobs/${id}/hidden`, 'PUT', { hidden: true });
    expect((await loadFeeds(pool, null)).jobs).toEqual([]);
    expect((await call(`/api/jobs/${id}`)).status).toBe(404);
    await asAdmin(`/api/admin/jobs/${id}/hidden`, 'PUT', { hidden: false });

    const list = (await loadFeeds(pool, await seerOf(member.id))).jobs;
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty('content');
    expect(list[0]).toMatchObject({ id, deadline: '2099-01-01', hidden: false });
    const detail = (await (await asMember(`/api/jobs/${id}`)).json()) as { job: { content: string } };
    expect(detail.job.content).toBe('주요 업무: 정산 서비스 기획');
  });

  it('프로필 미등록 로그인 회원도 상세를 볼 수 있다. 동의 전에도 공개 공고를 받는다', async () => {
    const { asAdmin, join, call } = await setup();
    const id = await idOfBody(await asAdmin('/api/admin/jobs', 'POST', job()), 'job');
    const fresh = await join('fresh@example.com', { profile: false });
    expect((await call(`/api/jobs/${id}`, { cookie: fresh.cookie })).status).toBe(200);
    const unconsented = await join('early@example.com', { consented: false, profile: false });
    const seer = { ...(await loadViewer(pool, unconsented.id))! };
    expect((await loadFeeds(pool, seer)).jobs).toHaveLength(1);
  });

  it('마감 뒤 30일이 지난 공고는 일반 회원 목록에서 빠지고 ADMIN은 계속 본다', async () => {
    const { asAdmin, seerOf, admin, member } = await setup();
    const old = await idOfBody(await asAdmin('/api/admin/jobs', 'POST', job({ url: 'https://example.com/old' })), 'job');
    await pool.query(`update job set deadline = (now() at time zone 'Asia/Seoul')::date - 31 where id = $1`, [old]);
    await asAdmin('/api/admin/jobs', 'POST', job({ url: 'https://example.com/fresh', deadline: undefined }));
    expect((await loadFeeds(pool, await seerOf(member.id))).jobs).toHaveLength(1);
    expect((await loadFeeds(pool, await seerOf(admin.id))).jobs).toHaveLength(2);
  });
});

describe('소식 등록·수정·숨김·삭제와 공개 범위', () => {
  it('등록하면 201이고 날짜만 보내면 그날 오전 9시(한국)로 저장된다', async () => {
    const { asAdmin } = await setup();
    const response = await asAdmin('/api/admin/news', 'POST', news({ publishedAt: '2026-12-18', summary: '직접 쓴 한 줄' }));
    expect(response.status).toBe(201);
    expect(((await response.json()) as { news: Record<string, unknown> }).news).toMatchObject({
      publishedAt: '2026-12-18T00:00:00.000Z',
      summary: '직접 쓴 한 줄',
      platform: 'email',
      hidden: false,
    });
  });

  it('콜아웃은 상세에서만 읽고, 수정하거나 비워도 원문은 그대로다', async () => {
    const { asAdmin, call } = await setup();
    const content = '본'.repeat(20000);
    const insight = '💡'.repeat(1500);
    const created = await asAdmin('/api/admin/news', 'POST', news({ content, insight }));
    expect(created.status).toBe(201);
    const id = await idOfBody(created, 'news');
    const detail = async () => ((await (await call(`/api/news/${id}`)).json()) as { news: { insight?: string; content: string } }).news;
    expect((await detail()).insight).toBe(insight);
    expect((await loadFeeds(pool, null)).news[0]).not.toHaveProperty('insight');
    const edit = (value: string) => asAdmin(`/api/admin/news/${id}`, 'PUT', news({ content, insight: value }));
    expect((await edit('  기획\u200b 관점\r\n- 다음 단계  ')).status).toBe(200);
    expect((await detail()).insight).toBe('기획 관점\n- 다음 단계');
    expect((await edit('  \n ')).status).toBe(200);
    expect(await detail()).not.toHaveProperty('insight');
    expect((await detail()).content).toBe(content);
    expect((await pool.query('select insight from news where id = $1', [id])).rows[0].insight).toBeNull();
  });

  it('화면이 보내는 T09:00:00+09:00 모양도 받는다', async () => {
    const { asAdmin } = await setup();
    const response = await asAdmin('/api/admin/news', 'POST', news({ publishedAt: '2026-12-18T09:00:00+09:00' }));
    expect(((await response.json()) as { news: { publishedAt: string } }).news.publishedAt).toBe('2026-12-18T00:00:00.000Z');
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['긱뉴스는 고를 수 없다', { platform: 'geeknews' }, 'platform'],
    ['콜아웃 1,501자', { insight: '가'.repeat(1501) }, 'insight'],
    ['콜아웃에 방향 제어 문자', { insight: '설계\u202e관점' }, 'insight'],
    ['요약 121자', { summary: '가'.repeat(121) }, 'summary'],
    ['분류 없음', { category: 'sports' }, 'category'],
    ['발행일 모양 틀림', { publishedAt: '12/18' }, 'publishedAt'],
    ['매체 31자', { outlet: '가'.repeat(31) }, 'outlet'],
  ])('입력 검사: %s → 400', async (_name, over, field) => {
    const { asAdmin } = await setup();
    const response = await asAdmin('/api/admin/news', 'POST', { ...news(), ...over });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { field?: string } }).error.field).toBe(field);
  });

  it.each(['fintech', 'pm', 'dev', 'ai'] as const)('분류 %s를 저장하고 목록에 돌려준다', async (category) => {
    const { asAdmin } = await setup();
    const response = await asAdmin('/api/admin/news', 'POST', news({ category }));
    expect(response.status).toBe(201);
    expect((await loadFeeds(pool, null)).news[0]?.category).toBe(category);
  });

  it('같은 링크 409(숨김·삭제 포함), 수정·숨김·삭제', async () => {
    const { asAdmin } = await setup();
    const id = await idOfBody(await asAdmin('/api/admin/news', 'POST', news()), 'news');
    const dup = await asAdmin('/api/admin/news', 'POST', news({ url: 'https://NEWS.example.com/issue/1/?utm_source=a' }));
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ error: { code: 'duplicate_url', id } });

    const edited = await asAdmin(`/api/admin/news/${id}`, 'PUT', news({ title: '고친 제목' }));
    expect(((await edited.json()) as { news: { title: string } }).news.title).toBe('고친 제목');
    expect((await asAdmin(`/api/admin/news/${id}/hidden`, 'PUT', { hidden: true })).status).toBe(200);
    expect((await asAdmin('/api/admin/news', 'POST', news())).status).toBe(409);
    expect((await asAdmin(`/api/admin/news/${id}`, 'DELETE')).status).toBe(204);
    expect((await asAdmin('/api/admin/news', 'POST', news())).status).toBe(409);
    expect((await asAdmin(`/api/admin/news/${id}`, 'DELETE')).status).toBe(404);
  });

  it('비로그인도 소식 목록(본문 없음)과 상세(본문 있음)를 본다. 숨긴 소식은 ADMIN만', async () => {
    const { asAdmin, call, seerOf, admin, member } = await setup();
    const id = await idOfBody(await asAdmin('/api/admin/news', 'POST', news()), 'news');
    const list = (await loadFeeds(pool, null)).news;
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty('content');
    expect(((await (await call(`/api/news/${id}`)).json()) as { news: { content: string } }).news.content).toBe('본문');

    await asAdmin(`/api/admin/news/${id}/hidden`, 'PUT', { hidden: true });
    expect((await loadFeeds(pool, null)).news).toEqual([]);
    expect((await loadFeeds(pool, await seerOf(member.id))).news).toEqual([]);
    expect((await loadFeeds(pool, await seerOf(admin.id))).news).toHaveLength(1);
    expect((await call(`/api/news/${id}`)).status).toBe(404);
    expect((await asAdmin(`/api/news/${id}`)).status).toBe(200);
  });

  it('발행일 90일이 지난 소식(긱뉴스는 7일)은 일반 회원에게 내려가고 ADMIN은 계속 본다', async () => {
    const { asAdmin, call, seerOf, admin } = await setup();
    const old = await idOfBody(await asAdmin('/api/admin/news', 'POST', news({ url: 'https://example.com/old' })), 'news');
    await pool.query(`update news set published_at = now() - interval '91 days' where id = $1`, [old]);
    const kept = await idOfBody(await asAdmin('/api/admin/news', 'POST', news({ url: 'https://example.com/kept' })), 'news');
    await pool.query(`update news set published_at = now() - interval '31 days' where id = $1`, [kept]);
    const geek = await pool.query<{ id: string }>(
      `insert into news (platform, category, outlet, title, url, url_key, published_at, external_id)
       values ('geeknews', 'dev', 'GeekNews', '긱뉴스 글', 'https://example.com/g', 'https://example.com/g', now() - interval '8 days', 'g1') returning id`,
    );
    expect((await loadFeeds(pool, null)).news.map((n) => n.id)).toEqual([kept]);
    expect((await call(`/api/news/${old}`)).status).toBe(404);
    expect((await call(`/api/news/${kept}`)).status).toBe(200);
    expect((await call(`/api/news/${geek.rows[0]!.id}`)).status).toBe(404);
    expect((await loadFeeds(pool, await seerOf(admin.id))).news).toHaveLength(3);
  });

  it('긱뉴스 글은 수정·삭제 409, 숨김만 된다', async () => {
    const { asAdmin } = await setup();
    const { rows } = await pool.query<{ id: string }>(
      `insert into news (platform, category, outlet, title, url, url_key, published_at, external_id)
       values ('geeknews', 'dev', 'GeekNews', '긱뉴스 글', 'https://example.com/g', 'https://example.com/g', now(), 'g1') returning id`,
    );
    const id = rows[0]!.id;
    const edit = await asAdmin(`/api/admin/news/${id}`, 'PUT', news({ url: 'https://example.com/g' }));
    expect(edit.status).toBe(409);
    expect(await errorOf(edit)).toBe('conflict');
    expect((await asAdmin(`/api/admin/news/${id}`, 'DELETE')).status).toBe(409);
    expect((await asAdmin(`/api/admin/news/${id}/hidden`, 'PUT', { hidden: true })).status).toBe(200);
  });
});

describe('요즘IT 자동 수집 글', () => {
  const seed = async () => (await pool.query(`insert into news (platform, category, outlet, title, url, url_key, published_at, external_id)
    values ('yozm', 'pm', '요즘IT', '요즘 글', 'https://yozm.wishket.com/magazine/detail/1', 'https://yozm.wishket.com/magazine/detail/1', now(), 'yozm:1') returning id`)).rows[0].id as string;
  it('수정·삭제는 409이고 숨김과 인사이트만 된다', async () => {
    const { asAdmin } = await setup();
    const id = await seed();
    expect((await asAdmin(`/api/admin/news/${id}`, 'PUT', news({ url: 'https://example.com/y' }))).status).toBe(409);
    expect((await asAdmin(`/api/admin/news/${id}`, 'DELETE')).status).toBe(409);
    expect((await asAdmin(`/api/admin/news/${id}/hidden`, 'PUT', { hidden: true })).status).toBe(200);
    const res = await asAdmin(`/api/admin/news/${id}/insight`, 'PUT', { insight: '기획 관점\n- 질문' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { news: { insight: string } }).news.insight).toBe('기획 관점\n- 질문');
  });
  it('직접 등록할 때는 yozm을 고를 수 없다', async () => {
    const { asAdmin } = await setup();
    const res = await asAdmin('/api/admin/news', 'POST', news({ platform: 'yozm' as 'email' }));
    expect(res.status).toBe(400);
  });
});

describe('회원 관리: 상태(정지)', () => {
  it('정지하면 그 사람의 로그인이 끝나 다음 요청이 거절되고, 다시 로그인도 막힌다. 풀면 다시 들어온다', async () => {
    const { asAdmin, call, member, enter } = await setup();
    expect((await call('/api/posts/00000000-0000-4000-8000-000000000001/view', { method: 'POST', cookie: member.cookie })).status).toBe(404);

    const suspended = await asAdmin(`/api/admin/users/${member.id}`, 'PUT', { status: 'suspended' });
    expect(suspended.status).toBe(200);
    expect(((await suspended.json()) as { user: { status: string } }).user.status).toBe('suspended');
    expect((await call('/api/posts/00000000-0000-4000-8000-000000000001/view', { method: 'POST', cookie: member.cookie })).status).toBe(401);
    await expect(enter('member@example.com')).rejects.toThrow();

    await asAdmin(`/api/admin/users/${member.id}`, 'PUT', { status: 'active' });
    const cookie = await enter('member@example.com');
    expect((await call('/api/posts/00000000-0000-4000-8000-000000000001/view', { method: 'POST', cookie })).status).toBe(404);
  });

  it('ADMIN과 자기 자신은 정지할 수 없다(409). 없는 회원은 404', async () => {
    const { asAdmin, admin, join } = await setup();
    const other = await join('admin2@example.com', { role: 'ADMIN' });
    for (const id of [admin.id, other.id]) {
      const response = await asAdmin(`/api/admin/users/${id}`, 'PUT', { status: 'suspended' });
      expect(response.status).toBe(409);
      expect(await errorOf(response)).toBe('conflict');
    }
    expect((await asAdmin('/api/admin/users/nobody', 'PUT', { status: 'suspended' })).status).toBe(404);
  });

  it('입력 검사: 빈 본문·모르는 값·모르는 칸은 400', async () => {
    const { asAdmin, member } = await setup();
    for (const body of [{}, { status: 'banned' }, { role: 'OWNER' }, { type: 'TEACHER' }, { email: 'x@example.com' }]) {
      expect((await asAdmin(`/api/admin/users/${member.id}`, 'PUT', body)).status, JSON.stringify(body)).toBe(400);
    }
  });
});

describe('회원 관리: 탈퇴', () => {
  it('일반 회원을 탈퇴시키면 계정과 프로필이 지워지고 글 작성자는 탈퇴 처리돼요', async () => {
    const { asAdmin, member } = await setup();
    const post = await pool.query<{ id: string }>(`insert into post (author_id, category, title, body, body_len) values ($1, 'free', '남는 글', '본문', 2) returning id`, [member.id]);
    const response = await asAdmin(`/api/admin/users/${member.id}`, 'DELETE');
    expect(response.status).toBe(204);
    expect((await pool.query('select 1 from "user" where id=$1', [member.id])).rowCount).toBe(0);
    expect((await pool.query('select author_id from post where id=$1', [post.rows[0]!.id])).rows[0]!.author_id).toBeNull();
  });

  it('관리자와 자기 계정은 탈퇴시킬 수 없고, 회원은 직접 탈퇴할 수 있어요', async () => {
    const { asAdmin, admin, member, call, join } = await setup();
    const self = await join('self@example.com');
    expect((await asAdmin(`/api/admin/users/${admin.id}`, 'DELETE')).status).toBe(409);
    expect((await asAdmin(`/api/admin/users/${member.id}`, 'DELETE')).status).toBe(204);
    expect((await call('/api/me', { method: 'DELETE', cookie: self.cookie })).status).toBe(204);
    expect((await pool.query('select 1 from "user" where id=$1', [self.id])).rowCount).toBe(0);
  });
});

describe('회원 관리: 유형 변경', () => {
  it('수강생→강사→수강생: 수강생 항목은 지워지지 않고 그대로 돌아온다', async () => {
    const { asAdmin, member } = await setup();
    const count = async () => Number((await pool.query('select count(*) from student_profile where user_id = $1', [member.id])).rows[0].count);
    expect(await count()).toBe(1);

    const toTeacher = await asAdmin(`/api/admin/users/${member.id}`, 'PUT', { type: 'INSTRUCTOR' });
    expect(((await toTeacher.json()) as { user: { type: string } }).user.type).toBe('INSTRUCTOR');
    expect(await count()).toBe(1);
    expect((await loadViewer(pool, member.id))!.hasProfile).toBe(true); // 강사는 공통 프로필만 있으면 등록 상태

    await asAdmin(`/api/admin/users/${member.id}`, 'PUT', { type: 'STUDENT' });
    expect(await count()).toBe(1);
    expect((await loadViewer(pool, member.id))).toMatchObject({ type: 'STUDENT', hasProfile: true });
  });

  it('수강생 항목이 없는 강사를 수강생으로 바꾸면 프로필 미등록 상태가 된다', async () => {
    const { asAdmin, join } = await setup();
    const teacher = await join('teacher@example.com', { type: 'INSTRUCTOR' });
    expect((await loadViewer(pool, teacher.id))!.hasProfile).toBe(true);
    expect((await asAdmin(`/api/admin/users/${teacher.id}`, 'PUT', { type: 'STUDENT' })).status).toBe(200);
    expect((await loadViewer(pool, teacher.id))).toMatchObject({ type: 'STUDENT', hasProfile: false });
  });

  it('프로필을 등록하지 않은 회원의 유형 변경은 409', async () => {
    const { asAdmin, join } = await setup();
    const fresh = await join('fresh@example.com', { profile: false });
    const response = await asAdmin(`/api/admin/users/${fresh.id}`, 'PUT', { type: 'MANAGER' });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe('conflict');
  });
});

describe('회원 관리: 역할 변경', () => {
  it('일반 회원을 ADMIN으로 올리면 관리자 주소가 열리고, 다른 ADMIN이 내리면 다시 닫힌다', async () => {
    const { asAdmin, asMember, admin, member } = await setup();
    expect((await asMember('/api/admin/approvals')).status).toBe(404);
    const up = await asAdmin(`/api/admin/users/${member.id}`, 'PUT', { role: 'ADMIN' });
    expect(((await up.json()) as { user: { role: string; isAdmin: boolean } }).user).toMatchObject({ role: 'ADMIN', isAdmin: true });
    expect((await asMember('/api/admin/approvals')).status).toBe(200);

    // 이제 두 사람이 모두 ADMIN이다. 새 ADMIN이 처음 관리자를 내리면 그쪽의 관리자 주소는 닫힌다.
    const down = await asMember(`/api/admin/users/${admin.id}`, 'PUT', { role: 'MEMBER' });
    expect(down.status).toBe(200);
    expect((await asAdmin('/api/admin/approvals')).status).toBe(404);
    expect((await asMember('/api/admin/approvals')).status).toBe(200);
  });

  it('자기 자신을 MEMBER로 내리기는 409. 관리자가 한 명뿐이어도 0명이 되지 않는다', async () => {
    const { asAdmin, admin } = await setup();
    const response = await asAdmin(`/api/admin/users/${admin.id}`, 'PUT', { role: 'MEMBER' });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe('conflict');
    expect(Number((await pool.query("select count(*) from member where role = 'ADMIN'")).rows[0].count)).toBe(1);
  });

  it('두 관리자가 동시에 서로를 내려도 관리자가 0명이 되지 않는다', async () => {
    const { asAdmin, admin, join, call } = await setup();
    const other = await join('admin2@example.com', { role: 'ADMIN' });
    const run = (cookie: string, target: string) => call(`/api/admin/users/${target}`, { method: 'PUT', cookie, body: { role: 'MEMBER' } });
    const results = await Promise.all([run(admin.cookie, other.id), run(other.cookie, admin.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(Number((await pool.query("select count(*) from member where role = 'ADMIN'")).rows[0].count)).toBe(1);
    void asAdmin;
  });

  it('정지된 회원은 ADMIN으로 올릴 수 없다(409)', async () => {
    const { asAdmin, member } = await setup();
    await asAdmin(`/api/admin/users/${member.id}`, 'PUT', { status: 'suspended' });
    const response = await asAdmin(`/api/admin/users/${member.id}`, 'PUT', { role: 'ADMIN' });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe('conflict');
  });

  it('여러 칸을 한 번에 바꿀 수 있다(유형 + 역할)', async () => {
    const { asAdmin, member } = await setup();
    const response = await asAdmin(`/api/admin/users/${member.id}`, 'PUT', { type: 'MANAGER', role: 'ADMIN' });
    expect(((await response.json()) as { user: Record<string, unknown> }).user).toMatchObject({ type: 'MANAGER', role: 'ADMIN' });
  });
});

describe('가입 승인', () => {
  type Listed = { users: { id: string; approval: string; requestedType: string; requestedAt: string; type: string }[] };
  const waiting = async (o: Awaited<ReturnType<typeof setup>>, email: string, type: 'MANAGER' | 'INSTRUCTOR' = 'INSTRUCTOR') =>
    o.join(email, { type, approval: 'pending' });

  it('대기 목록은 승인 대기인 사람만 신청 오래된 순이고, 관리자 me에 대기 수가 있다', async () => {
    const o = await setup();
    const first = await waiting(o, 'teacher@example.com');
    const second = await waiting(o, 'manager@example.com', 'MANAGER');
    await pool.query(`update member set requested_at = now() - interval '1 hour' where user_id = $1`, [first.id]);
    const listed = (await (await o.asAdmin('/api/admin/approvals')).json()) as Listed;
    expect(listed.users.map((u) => u.id)).toEqual([first.id, second.id]);
    expect(listed.users[1]).toMatchObject({ approval: 'pending', requestedType: 'MANAGER', type: 'MANAGER' });
    expect(listed.users[1]!.requestedAt).toMatch(/Z$/);
    const boot = (await (await o.asAdmin('/api/bootstrap')).json()) as { me: { pendingApprovals?: number } };
    expect(boot.me.pendingApprovals).toBe(2);
    const memberBoot = (await (await o.asMember('/api/bootstrap')).json()) as { me: Record<string, unknown> };
    expect(memberBoot.me).not.toHaveProperty('pendingApprovals');
  });

  it('[승인]하면 고른 구분 그대로 등록 회원 권한이 열린다', async () => {
    const o = await setup();
    const teacher = await waiting(o, 'teacher@example.com');
    expect((await o.call('/api/jobs/00000000-0000-4000-8000-000000000001', { cookie: teacher.cookie })).status).toBe(404);
    const done = await o.asAdmin(`/api/admin/approvals/${teacher.id}`, 'POST', { decision: 'approve' });
    expect(((await done.json()) as { user: Record<string, unknown> }).user).toMatchObject({ approval: 'approved', type: 'INSTRUCTOR' });
    expect(await loadViewer(pool, teacher.id)).toMatchObject({ approval: 'approved', type: 'INSTRUCTOR', hasProfile: true });
    expect((await o.call('/api/jobs/00000000-0000-4000-8000-000000000001', { cookie: teacher.cookie })).status).toBe(404);
  });

  it('[수강생으로 바꿔 승인]하면 구분이 수강생이 되고, 수강생 항목이 없어 프로필 미등록 상태다(고른 구분은 남는다)', async () => {
    const o = await setup();
    const manager = await waiting(o, 'manager@example.com', 'MANAGER');
    const done = await o.asAdmin(`/api/admin/approvals/${manager.id}`, 'POST', { decision: 'student' });
    expect(((await done.json()) as { user: Record<string, unknown> }).user).toMatchObject({ approval: 'approved', type: 'STUDENT', requestedType: 'MANAGER' });
    const me = (await (await o.call('/api/bootstrap', { cookie: manager.cookie })).json()) as { me: Record<string, unknown> };
    expect(me.me).toMatchObject({ type: 'STUDENT', requestedType: 'MANAGER', approval: 'approved', hasProfile: false });
    expect(me.me.profile).toMatchObject({ name: 'manager' }); // 미리 쓴 공통 프로필은 남아 수강생 프로필 등록에 채워 둔다
  });

  it('[거절]하면 rejected이고 그 사람은 /api/me/type으로 다시 고를 수 있다(수강생은 바로, 강사·매니저는 다시 대기)', async () => {
    const o = await setup();
    const teacher = await waiting(o, 'teacher@example.com');
    await o.asAdmin(`/api/admin/approvals/${teacher.id}`, 'POST', { decision: 'reject' });
    expect(await loadViewer(pool, teacher.id)).toMatchObject({ approval: 'rejected' });
    const retype = (type: string) => o.call('/api/me/type', { method: 'POST', cookie: teacher.cookie, body: { type } });
    const firstAt = (await pool.query<{ at: Date }>('select requested_at as at from member where user_id = $1', [teacher.id])).rows[0]!.at;
    const again = await retype('MANAGER');
    // 신청 시각은 다시 고른 시각이에요(2.6절 변경 상자 10번 ⑤)
    const againAt = (await pool.query<{ at: Date }>('select requested_at as at from member where user_id = $1', [teacher.id])).rows[0]!.at;
    expect(againAt.getTime()).toBeGreaterThan(firstAt.getTime());
    expect(((await again.json()) as { me: Record<string, unknown> }).me).toMatchObject({ type: 'MANAGER', approval: 'pending', requestedType: 'MANAGER' });
    expect((await retype('STUDENT')).status).toBe(409); // 대기 중에는 다시 고를 수 없다
    await o.asAdmin(`/api/admin/approvals/${teacher.id}`, 'POST', { decision: 'reject' });
    const student = await retype('STUDENT');
    expect(((await student.json()) as { me: Record<string, unknown> }).me).toMatchObject({ type: 'STUDENT', approval: 'approved' });
    expect((await o.call('/api/me/type', { method: 'POST', cookie: o.member.cookie, body: { type: 'MANAGER' } })).status).toBe(409);
    expect((await o.call('/api/me/type', { method: 'POST', cookie: teacher.cookie, body: { type: 'ADMIN' } })).status).toBe(400);
  });

  it('이미 처리된 사람은 409, 없는 사람은 404, 틀린 결정은 400. 두 관리자가 동시에 눌러도 한 번만 처리된다', async () => {
    const o = await setup();
    const teacher = await waiting(o, 'teacher@example.com');
    const other = await o.join('admin2@example.com', { role: 'ADMIN' });
    const results = await Promise.all([
      o.asAdmin(`/api/admin/approvals/${teacher.id}`, 'POST', { decision: 'approve' }),
      o.call(`/api/admin/approvals/${teacher.id}`, { method: 'POST', cookie: other.cookie, body: { decision: 'reject' } }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await errorOf((await o.asAdmin(`/api/admin/approvals/${o.member.id}`, 'POST', { decision: 'approve' })))).toBe('conflict');
    expect((await o.asAdmin('/api/admin/approvals/nobody', 'POST', { decision: 'approve' })).status).toBe(404);
    expect((await o.asAdmin(`/api/admin/approvals/${teacher.id}`, 'POST', { decision: 'maybe' })).status).toBe(400);
  });

  it('관리자가 회원 관리에서 구분을 바꾸면 승인된 것으로 본다', async () => {
    const o = await setup();
    const teacher = await waiting(o, 'teacher@example.com');
    expect((await o.asAdmin(`/api/admin/users/${teacher.id}`, 'PUT', { type: 'MANAGER' })).status).toBe(200);
    expect(await loadViewer(pool, teacher.id)).toMatchObject({ approval: 'approved', type: 'MANAGER' });
  });

  it('강사·매니저 이메일 주소는 없다(404)', async () => {
    const { asAdmin } = await setup();
    expect((await asAdmin('/api/admin/staff-emails')).status).toBe(404);
    expect((await asAdmin('/api/admin/staff-emails', 'POST', { email: 'a@example.com', type: 'INSTRUCTOR' })).status).toBe(404);
  });
});



describe('긱뉴스 인사이트 전용 저장', () => {
  const seed = async () => (await pool.query(`insert into news (platform, category, outlet, title, url, url_key, published_at, content)
    values ('geeknews', 'dev', 'GeekNews', '원래 제목', 'https://news.hada.io/topic?id=999', 'https://news.hada.io/topic?id=999', now(), '') returning id`)).rows[0].id as string;
  it('관리자만 저장·비우고 숨김 여부와 원문 항목을 그대로 보존한다', async () => {
    const { asAdmin, asMember, call } = await setup();
    const id = await seed();
    const path = `/api/admin/news/${id}/insight`;
    expect((await call(path, { method: 'PUT', body: { insight: '관점' } })).status).toBe(404);
    expect((await asMember(path, 'PUT', { insight: '관점' })).status).toBe(404);
    await pool.query('update news set hidden = true where id = $1', [id]);
    const before = (await pool.query('select title, url, url_key, content, published_at, hidden, platform, category from news where id=$1', [id])).rows;
    const response = await asAdmin(path, 'PUT', { insight: '  기획 관점\r\n- 고객 동의 확인  ' });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { news: { insight: string } }).news.insight).toBe('기획 관점\n- 고객 동의 확인');
    expect((await pool.query('select title, url, url_key, content, published_at, hidden, platform, category from news where id=$1', [id])).rows).toEqual(before);
    expect((await asAdmin(path, 'PUT', { insight: '💡'.repeat(1500) })).status).toBe(200);
    expect((await asAdmin(path, 'PUT', { insight: '  ' })).status).toBe(200);
    expect((await pool.query('select insight from news where id=$1', [id])).rows[0].insight).toBeNull();
  });
  it('편집 본문은 선택 저장하고 생략하면 보존하며 나머지 메타데이터는 유지한다', async () => {
    const { asAdmin } = await setup();
    const id = await seed();
    const path = `/api/admin/news/${id}/insight`;
    const columns = 'title, url, url_key, published_at, hidden, platform, category';
    const before = (await pool.query(`select ${columns} from news where id=$1`, [id])).rows;
    const content = '[주요 내용]\n기획자가 읽기 좋게 정리한 설명\n\n출처: https://news.hada.io/topic?id=999';
    const response = await asAdmin(path, 'PUT', { insight: '함께 생각할 질문', content });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { news: { content: string } }).news.content).toBe(content);
    expect((await asAdmin(path, 'PUT', { insight: '의견만 수정' })).status).toBe(200);
    expect((await pool.query('select content from news where id=$1', [id])).rows[0].content).toBe(content);
    expect((await pool.query(`select ${columns} from news where id=$1`, [id])).rows).toEqual(before);
    expect((await asAdmin(path, 'PUT', { insight: '💡'.repeat(1500), content: '💡'.repeat(20000) })).status).toBe(200);
    for (const value of ['가'.repeat(20001), null, 123, '본문\u0000']) {
      expect((await asAdmin(path, 'PUT', { insight: '관점', content: value })).status).toBe(400);
    }
    expect((await pool.query('select length(content) as length from news where id=$1', [id])).rows[0].length).toBe(20000);
    expect((await asAdmin(path, 'PUT', { insight: '관점', content: '' })).status).toBe(200);
    expect((await pool.query('select content from news where id=$1', [id])).rows[0].content).toBe('');
  });
  it('일반 소식·삭제·잘못된 ID는 저장할 수 없다', async () => {
    const { asAdmin } = await setup();
    const id = await seed();
    await pool.query('update news set deleted_at=now() where id=$1', [id]);
    const ordinary = await idOfBody(await asAdmin('/api/admin/news', 'POST', news()), 'news');
    for (const target of [id, ordinary, 'wrong-id']) expect((await asAdmin(`/api/admin/news/${target}/insight`, 'PUT', { insight: '관점' })).status).toBe(404);
  });
  it('길이·숨은 문자·추가 필드·타입 오류를 거절한다', async () => {
    const { asAdmin } = await setup();
    const id = await seed();
    for (const body of [{ insight: '가'.repeat(1501) }, { insight: '기획\u202e관점' }, { insight: '관점', title: '덮어쓰기' }, {}, { insight: null }]) {
      expect((await asAdmin(`/api/admin/news/${id}/insight`, 'PUT', body)).status).toBe(400);
    }
    expect((await pool.query('select insight from news where id=$1', [id])).rows[0].insight).toBeNull();
  });
  it('다른 Origin과 계정 전환 헤더 요청은 거절한다', async () => {
    const { call, admin } = await setup();
    const id = await seed();
    const path = `/api/admin/news/${id}/insight`;
    expect((await call(path, { method: 'PUT', cookie: admin.cookie, body: { insight: '관점' }, headers: { Origin: 'https://elsewhere.example' } })).status).toBe(403);
    expect((await call(path, { method: 'PUT', cookie: admin.cookie, body: { insight: '관점' }, headers: { 'X-User-Id': 'another-user' } })).status).toBe(409);
  });
});
