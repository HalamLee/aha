import { Hono } from 'hono';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app.js';
import { DEVELOPMENT_URL } from '../../server/collect/geeknews.js';
import { PRODUCTION_URL, SYNC_PATH, sign, syncReceiver } from '../../server/geeknewsSync.js';
import { adminPublishRoutes } from '../../server/routes/adminPublish.js';
import type { RouteDeps } from '../../server/routes/deps.js';
import { emptyTables, openTestDb, testEnv } from './helpers.js';

// 개발계에서 올린 채용공고·뉴스레터를 운영계로 게시하고, 운영에 올라갔는지 확인한다(개발계 DB·운영 DB 두 개로 시험).
const SECRET = 'test-publish-secret-0123456789';
let dev: pg.Pool;
let prod: pg.Pool;
let closeDev: () => Promise<void>;
let closeProd: () => Promise<void>;
beforeAll(async () => {
  ({ pool: dev, close: closeDev } = await openTestDb());
  ({ pool: prod, close: closeProd } = await openTestDb());
});
afterAll(async () => { await closeDev(); await closeProd(); });
beforeEach(async () => { await emptyTables(dev); await emptyTables(prod); });
afterEach(() => vi.restoreAllMocks());

const toProduction = (): typeof fetch => async (input, init) => syncReceiver(prod, PRODUCTION_URL, SECRET).request(new URL(String(input)).pathname, init as RequestInit);
const devApp = (extra: Partial<RouteDeps> = {}) => new Hono().route('/api/admin', adminPublishRoutes({ pool: dev, appUrl: DEVELOPMENT_URL, publishSecret: SECRET, fetchImpl: toProduction(), ...extra } as RouteDeps));
const post = (app: Hono, path: string, body?: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const idOf = async (pool: pg.Pool, table: 'job' | 'news', url: string) => (await pool.query<{ id: string }>(`select id from ${table} where url = $1`, [url])).rows[0]!.id;

const addJob = async (url: string, extra: { title?: string; role?: string; region?: string } = {}) => {
  const { rows } = await dev.query<{ id: string }>(
    `insert into job (platform, company, title, url, url_key, role, deadline, content, image_urls, employment, posted_on, region)
     values ('wanted', '아하컴퍼니', $2, $1, $1, $3, '2026-12-31', '본문', array['https://i.imgur.com/a.png'], '정규직', '2026-12-01', $4) returning id`,
    [url, extra.title ?? '핀테크 기획자', extra.role ?? 'pm', extra.region ?? 'seoul'],
  );
  return rows[0]!.id;
};
const addNews = (url: string, platform = 'email') => dev.query(
  `insert into news (platform, category, outlet, title, summary, url, url_key, content, published_at, insight)
   values ($2, 'fintech', '뉴스레터', '이번 주 핀테크', '요약', $1, $1, '본문', '2026-12-20T05:00:00Z', '콜아웃')`,
  [url, platform],
);

describe('채용공고 게시', () => {
  it('운영에 없는 공고를 올리고 링크·그림·날짜까지 옮긴다. 다시 올려도 중복되지 않는다', async () => {
    const id = await addJob('https://example.com/job/1');
    await dev.query(`insert into job_link (job_id, position, platform, url, url_key) values ($1, 1, 'saramin', 'https://example.com/job/1b', 'https://example.com/job/1b')`, [id]);
    const res = await post(devApp(), '/api/admin/publish/job', { ids: [id] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ inserted: 1, skipped: 0, failed: 0 });
    const job = (await prod.query('select company, title, role, to_char(deadline, \'YYYY-MM-DD\') as deadline, image_urls, employment, created_by from job')).rows[0];
    expect(job).toEqual({ company: '아하컴퍼니', title: '핀테크 기획자', role: 'pm', deadline: '2026-12-31', image_urls: ['https://i.imgur.com/a.png'], employment: '정규직', created_by: null });
    expect((await prod.query('select url from job_link')).rows).toEqual([{ url: 'https://example.com/job/1b' }]);
    expect(await (await post(devApp(), '/api/admin/publish/job', { ids: [id] })).json()).toEqual({ inserted: 0, skipped: 1, failed: 0 });
    expect((await prod.query('select count(*) from job')).rows[0]).toEqual({ count: '1' });
  });
  it('운영이 받아 주지 않는 공고는 failed로 세고 나머지는 올린다', async () => {
    const good = await addJob('https://example.com/job/ok');
    const bad = await addJob('https://example.com/job/bad', { role: '가'.repeat(41) });
    const res = await post(devApp(), '/api/admin/publish/job', { ids: [good, bad] });
    expect(await res.json()).toEqual({ inserted: 1, skipped: 0, failed: 1 });
    expect((await prod.query('select url from job')).rows).toEqual([{ url: 'https://example.com/job/ok' }]);
  });
  it('지역을 그대로 옮긴다. 서울 공고의 요청에는 예전처럼 region을 넣지 않는다', async () => {
    const seoul = await addJob('https://example.com/job/seoul');
    const gyeonggi = await addJob('https://example.com/job/gyeonggi', { region: 'gyeonggi' });
    const fetchImpl = vi.fn(toProduction());
    expect(await (await post(devApp({ fetchImpl }), '/api/admin/publish/job', { ids: [seoul, gyeonggi] })).json()).toEqual({ inserted: 2, skipped: 0, failed: 0 });
    expect((await prod.query('select url, region from job order by url')).rows).toEqual([
      { url: 'https://example.com/job/gyeonggi', region: 'gyeonggi' }, { url: 'https://example.com/job/seoul', region: 'seoul' },
    ]);
    const sent = JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body)) as { items: { url: string; region?: string }[] };
    expect(sent.items.map((i) => ('region' in i ? i.region : '없음'))).toEqual(['없음', 'gyeonggi']);
  });
  it('운영이 아직 region을 모르는 버전이면 경기 공고만 failed로 남고 서울로 저장되지 않는다', async () => {
    const seoul = await addJob('https://example.com/job/seoul');
    const gyeonggi = await addJob('https://example.com/job/gyeonggi', { region: 'gyeonggi' });
    // 이전 운영 버전: 모르는 칸이 있는 요청을 400으로 거절한다(받는 쪽 검사가 strictObject)
    const oldProduction: typeof fetch = async (input, init) => (String(init?.body).includes('"region"')
      ? Response.json({ error: { code: 'bad_request', message: 'invalid body' } }, { status: 400 })
      : toProduction()(input, init));
    const res = await post(devApp({ fetchImpl: oldProduction }), '/api/admin/publish/job', { ids: [seoul, gyeonggi] });
    expect(await res.json()).toEqual({ inserted: 1, skipped: 0, failed: 1 });
    expect((await prod.query('select url, region from job')).rows).toEqual([{ url: 'https://example.com/job/seoul', region: 'seoul' }]);
  });
  it('운영은 모르는 칸이나 모르는 지역이 든 공고를 조용히 버리지 않고 400으로 거절한다', async () => {
    const item = { platform: 'wanted', company: '아하컴퍼니', title: '핀테크 기획자', url: 'https://example.com/job/x', content: '본문', hidden: false };
    const send = (extra: object) => {
      const body = JSON.stringify({ action: 'publishJobs', items: [{ ...item, ...extra }] });
      const at = String(Date.now());
      return syncReceiver(prod, PRODUCTION_URL, SECRET).request(SYNC_PATH, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-timestamp': at, 'x-sync-signature': sign(SECRET, at, body) }, body });
    };
    expect((await send({ unknownField: 'x' })).status).toBe(400);
    expect((await send({ region: 'busan' })).status).toBe(400);
    expect((await prod.query('select count(*) from job')).rows[0]).toEqual({ count: '0' });
    expect((await send({})).status).toBe(200);
  });
  it('지운 공고와 잘못된 요청은 올리지 않는다', async () => {
    const id = await addJob('https://example.com/job/del');
    await dev.query('update job set deleted_at = now()');
    expect((await post(devApp(), '/api/admin/publish/job', { ids: [id] })).status).toBe(404);
    expect((await post(devApp(), '/api/admin/publish/job', { ids: ['abc'] })).status).toBe(400);
    expect((await post(devApp(), '/api/admin/publish/job', { ids: [] })).status).toBe(400);
    expect((await prod.query('select count(*) from job')).rows[0]).toEqual({ count: '0' });
  });
});

describe('뉴스레터 게시', () => {
  it('직접 올린 뉴스레터와 GeekNews 글을 함께 올린다', async () => {
    await addNews('https://example.com/letter/1');
    await addNews('https://news.hada.io/topic?id=7', 'geeknews');
    const ids = [await idOf(dev, 'news', 'https://example.com/letter/1'), await idOf(dev, 'news', 'https://news.hada.io/topic?id=7')];
    const res = await post(devApp(), '/api/admin/publish/news', { ids });
    expect(await res.json()).toEqual({ inserted: 2, skipped: 0, failed: 0 });
    const rows = (await prod.query('select platform, outlet, summary, insight, created_by from news order by platform')).rows;
    expect(rows).toEqual([
      { platform: 'email', outlet: '뉴스레터', summary: '요약', insight: '콜아웃', created_by: null },
      { platform: 'geeknews', outlet: 'GeekNews', summary: null, insight: null, created_by: null },
    ]);
    expect(await (await post(devApp(), '/api/admin/publish/news', { ids })).json()).toEqual({ inserted: 0, skipped: 2, failed: 0 });
  });
});

describe('요즘IT 게시', () => {
  it('인사이트까지 함께 운영에 올리고, 다시 올려도 중복되지 않는다', async () => {
    await dev.query(
      `insert into news (platform, category, outlet, title, url, url_key, published_at, insight, external_id)
       values ('yozm', 'pm', '요즘IT', '요즘 글', 'https://yozm.wishket.com/magazine/detail/1', 'https://yozm.wishket.com/magazine/detail/1', '2026-12-18T00:00:00Z', '기획 관점\n- 질문', 'yozm:1')`,
    );
    const ids = [await idOf(dev, 'news', 'https://yozm.wishket.com/magazine/detail/1')];
    expect(await (await post(devApp(), '/api/admin/publish/news', { ids })).json()).toEqual({ inserted: 1, skipped: 0, failed: 0 });
    expect((await prod.query('select platform, category, outlet, insight, created_by from news')).rows).toEqual([
      { platform: 'yozm', category: 'pm', outlet: '요즘IT', insight: '기획 관점\n- 질문', created_by: null },
    ]);
    expect(await (await post(devApp(), '/api/admin/publish/news', { ids })).json()).toEqual({ inserted: 0, skipped: 1, failed: 0 });
  });
});

describe('AI 분류 게시', () => {
  it('GeekNews와 요즘IT의 ai 글은 ai로, dev 글은 dev로 운영에 올린다', async () => {
    const add = (platform: string, category: string, url: string, externalId: string) => dev.query(
      `insert into news (platform, category, outlet, title, url, url_key, published_at, external_id)
       values ($1, $2, '출처', $3, $4, $4, '2026-12-18T00:00:00Z', $5)`,
      [platform, category, `${category} 글 ${externalId}`, url, externalId],
    );
    await add('geeknews', 'ai', 'https://news.hada.io/topic?id=1', 'g1');
    await add('geeknews', 'dev', 'https://news.hada.io/topic?id=2', 'g2');
    await add('yozm', 'ai', 'https://yozm.wishket.com/magazine/detail/1', 'yozm:1');
    const ids = await Promise.all(['https://news.hada.io/topic?id=1', 'https://news.hada.io/topic?id=2', 'https://yozm.wishket.com/magazine/detail/1'].map((u) => idOf(dev, 'news', u)));
    expect(await (await post(devApp(), '/api/admin/publish/news', { ids })).json()).toEqual({ inserted: 3, skipped: 0, failed: 0 });
    expect((await prod.query('select platform, category from news order by url_key')).rows).toEqual([
      { platform: 'geeknews', category: 'ai' }, { platform: 'geeknews', category: 'dev' }, { platform: 'yozm', category: 'ai' },
    ]);
  });
});

describe('운영 게시 여부 확인', () => {
  it('운영에 있는 글만 published에 담는다(채용은 추가 링크로 겹쳐도 있는 것으로 본다)', async () => {
    const a = await addJob('https://example.com/job/a');
    const b = await addJob('https://example.com/job/b');
    await prod.query(`insert into job (platform, company, title, url, url_key) values ('wanted','회사','공고 A','https://example.com/job/a','https://example.com/job/a')`);
    const res = await post(devApp(), '/api/admin/publish/status', { kind: 'job', ids: [a, b] });
    expect(await res.json()).toEqual({ published: [a] });
    await addNews('https://example.com/letter/2');
    const n = await idOf(dev, 'news', 'https://example.com/letter/2');
    expect(await (await post(devApp(), '/api/admin/publish/status', { kind: 'news', ids: [n] })).json()).toEqual({ published: [] });
  });
});

describe('안전장치', () => {
  it('운영 주소에서는 404, 비밀 키가 없거나 운영에 닿지 않으면 503이다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const id = await addJob('https://example.com/job/s');
    expect((await post(devApp({ appUrl: PRODUCTION_URL }), '/api/admin/publish/job', { ids: [id] })).status).toBe(404);
    expect((await post(devApp({ publishSecret: undefined }), '/api/admin/publish/job', { ids: [id] })).status).toBe(503);
    expect((await post(devApp({ publishSecret: undefined }), '/api/admin/publish/status', { kind: 'job', ids: [id] })).status).toBe(503);
    const down = devApp({ fetchImpl: async () => { throw new Error('network'); } });
    expect((await post(down, '/api/admin/publish/job', { ids: [id] })).status).toBe(503);
    expect((await post(down, '/api/admin/publish/status', { kind: 'job', ids: [id] })).status).toBe(503);
  });
});

describe('운영 서버 전체(Origin 검사 포함)를 거쳐도 받는다', () => {
  // 개발계 서버는 브라우저가 아니라서 Origin 머리글이 없다. 받기 주소는 로그인·Origin이 아니라 서명으로만 확인한다.
  const full = () => createApp({ pool: prod, env: { ...testEnv, APP_URL: PRODUCTION_URL }, publishSecret: SECRET });
  const send = (body: string, headers: Record<string, string>) => full().request(SYNC_PATH, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  const signed = (body: string, secret = SECRET) => { const ts = String(Date.now()); return { 'x-sync-timestamp': ts, 'x-sync-signature': sign(secret, ts, body) }; };

  it('Origin 없이 서명이 맞으면 처리한다', async () => {
    const body = JSON.stringify({ action: 'check', urlKeys: ['https://example.com/x'] });
    const res = await send(body, signed(body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ existing: [] });
  });
  it('서명이 틀리면 forbidden이고, 너무 큰 본문은 413이다', async () => {
    const body = JSON.stringify({ action: 'check', urlKeys: [] });
    const bad = await send(body, signed(body, '틀린 키'));
    expect(bad.status).toBe(403);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe('forbidden');
    const big = JSON.stringify({ action: 'check', urlKeys: [], pad: 'x'.repeat(600 * 1024) });
    expect((await send(big, signed(big))).status).toBe(413);
  });
  it('개발계가 운영 전체 앱으로 채용공고를 올린다', async () => {
    const id = await addJob('https://example.com/job/full');
    const viaFull: typeof fetch = async (input, init) => full().request(new URL(String(input)).pathname, init as RequestInit);
    const res = await post(devApp({ fetchImpl: viaFull }), '/api/admin/publish/job', { ids: [id] });
    expect(await res.json()).toEqual({ inserted: 1, skipped: 0, failed: 0 });
  });
});
