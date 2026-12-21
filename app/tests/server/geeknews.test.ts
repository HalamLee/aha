import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import { createApp } from '../../server/app.js';
import { collectGeekNews, DEVELOPMENT_URL, parseGeekNews } from '../../server/collect/geeknews.js';
import { emptyTables, openTestDb, testEnv } from './helpers.js';
import { bothFeeds } from './yozmFixtures.js';

const entry = (id = '123', date = '2026-12-20T05:00:00Z') => `<entry><id>https://news.hada.io/topic?id=${id}</id><title><![CDATA[AI & 제품]]></title><link rel="alternate" href="https://news.hada.io/topic?id=${id}&amp;utm_source=rss"/><published>${date}</published><content>이 본문은 저장하지 않음</content></entry>`;
const feed = (body = entry()) => `<feed xmlns="http://www.w3.org/2005/Atom">${body}</feed>`;
const mockFeed = (xml = feed()) => vi.fn<typeof fetch>().mockResolvedValue(new Response(xml));
let pool: pg.Pool;
let close: () => Promise<void>;
beforeAll(async () => { ({ pool, close } = await openTestDb()); });
afterAll(async () => close());
beforeEach(async () => emptyTables(pool));
afterEach(() => vi.unstubAllGlobals());

describe('긱뉴스 Atom 수집', () => {
  it('CDATA·엔티티·namespace를 읽고 토픽 꼬리표를 제거한다', () => {
    expect(parseGeekNews(feed())[0]).toEqual({ id: 'https://news.hada.io/topic?id=123', title: 'AI & 제품', url: 'https://news.hada.io/topic?id=123', publishedAt: '2026-12-20T05:00:00.000Z' });
    expect(parseGeekNews(feed().replace('<![CDATA[AI & 제품]]>', 'AI &amp; 제품'))[0]?.title).toBe('AI & 제품');
    const namespaced = feed().replace('<feed xmlns=', '<atom:feed xmlns:atom=').replace('</feed>', '</atom:feed>').replaceAll('<entry>', '<atom:entry>').replaceAll('</entry>', '</atom:entry>');
    expect(parseGeekNews(namespaced)).toHaveLength(1);
  });
  it.each([feed(''), '<html>error</html>', '<feed>', feed(entry('123', 'yesterday')), feed(entry('123', '2026-02-31T00:00:00Z')), feed(entry().replace('https://news.hada.io/topic?id=123&amp;', 'https://evil.example/topic?id=123&amp;')), '<!DOCTYPE feed [<!ENTITY x "x">]>'+feed(), 'x'.repeat(2*1024*1024+1)])('깨진/빈/잘못된 피드는 실패한다', (xml) => {
    expect(() => parseGeekNews(xml)).toThrow();
  });
  it('중복 수집과 재요청이 숨김글을 되살리지 않고 본문을 저장하지 않는다', async () => {
    expect(await collectGeekNews(pool, mockFeed())).toMatchObject({ inserted: 1 });
    await pool.query('update news set hidden = true');
    expect(await collectGeekNews(pool, mockFeed())).toMatchObject({ inserted: 0, skipped: 1 });
    const { rows } = await pool.query('select platform, category, content, summary, insight, hidden from news');
    expect(rows).toEqual([{ platform: 'geeknews', category: 'ai', content: '', summary: null, insight: null, hidden: true }]);
  });
  it('제목에 AI 말이 있으면 ai, 없으면 dev로 저장한다', async () => {
    const other = entry('124').replace('AI & 제품', '웹훅과 폴링');
    await collectGeekNews(pool, mockFeed(feed(entry('123') + other)));
    const { rows } = await pool.query('select title, category from news order by external_id');
    expect(rows).toEqual([{ title: 'AI & 제품', category: 'ai' }, { title: '웹훅과 폴링', category: 'dev' }]);
  });
  it('전체 파싱 후 저장하므로 뒤 항목이 잘못되어도 기존 글을 보존한다', async () => {
    await collectGeekNews(pool, mockFeed());
    await expect(collectGeekNews(pool, mockFeed(feed(entry('124') + entry('125', 'bad'))))).rejects.toThrow();
    expect((await pool.query('select count(*) from news')).rows[0].count).toBe('1');
    await expect(collectGeekNews(pool, vi.fn<typeof fetch>().mockResolvedValue(new Response('error', { status: 503 })))).rejects.toThrow();
    expect((await pool.query('select count(*) from news')).rows[0].count).toBe('1');
  });
  it('스트리밍 크기 상한을 넘기면 저장하지 않는다', async () => {
    await expect(collectGeekNews(pool, mockFeed('x'.repeat(2*1024*1024+1)))).rejects.toThrow('feed_too_large');
  });
});

describe('개발계 cron 인증', () => {
  it('비밀 누락/잘못된 bearer는 DB나 피드를 호출하지 않는다', async () => {
    const fetcher = mockFeed(); vi.stubGlobal('fetch', fetcher);
    for (const secret of [undefined, 'test-secret']) {
      const app = createApp({ pool, env: { ...testEnv, APP_URL: DEVELOPMENT_URL }, cronSecret: secret });
      const response = await app.request(`${DEVELOPMENT_URL}/api/cron/geeknews`);
      expect(response.status).toBe(401);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('운영 env와 preview 요청은 유효한 bearer라도 수집하지 않는다', async () => {
    const fetcher = mockFeed(); vi.stubGlobal('fetch', fetcher);
    for (const [appUrl, requestUrl] of [['https://aha-sesac.vercel.app', DEVELOPMENT_URL], [DEVELOPMENT_URL, 'https://preview.vercel.app']]) {
      const app = createApp({ pool, env: { ...testEnv, APP_URL: appUrl! }, cronSecret: 'test-secret' });
      expect((await app.request(`${requestUrl}/api/cron/geeknews`, { headers: { authorization: 'Bearer test-secret' } })).status).toBe(404);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('서버가 전달한 Production 배포 고유 origin에서도 예약 수집한다', async () => {
    vi.stubGlobal('fetch', bothFeeds(feed()));
    const origin = 'https://aha-sesac-production-deployment.vercel.app';
    const app = createApp({ pool, env: { ...testEnv, APP_URL: DEVELOPMENT_URL }, cronSecret: 'test-secret', cronDeploymentOrigin: origin });
    const response = await app.request(`${origin}/api/cron/geeknews`, { headers: { authorization: 'Bearer test-secret' } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ inserted: 2 });
  });
  it('Production 고유 origin이 있어도 다른 Preview 주소와 운영 APP_URL은 수집하지 않는다', async () => {
    const fetcher = mockFeed(); vi.stubGlobal('fetch', fetcher);
    const origin = 'https://aha-sesac-production-deployment.vercel.app';
    for (const [appUrl, requestUrl] of [[DEVELOPMENT_URL, 'https://aha-sesac-preview.vercel.app'], ['https://aha-sesac.vercel.app', origin]]) {
      const app = createApp({ pool, env: { ...testEnv, APP_URL: appUrl! }, cronSecret: 'test-secret', cronDeploymentOrigin: origin });
      expect((await app.request(`${requestUrl}/api/cron/geeknews`, { headers: { authorization: 'Bearer test-secret' } })).status).toBe(404);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('Preview에는 배포 고유 origin을 전달하지 않아 유효한 bearer로도 수집할 수 없다', async () => {
    const fetcher = mockFeed(); vi.stubGlobal('fetch', fetcher);
    const app = createApp({ pool, env: { ...testEnv, APP_URL: DEVELOPMENT_URL }, cronSecret: 'test-secret' });
    expect((await app.request('https://aha-sesac-preview.vercel.app/api/cron/geeknews', { headers: { authorization: 'Bearer test-secret' } })).status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('세션 없이 올바른 bearer만 GeekNews와 요즘IT를 수집하고 결과를 반환한다', async () => {
    vi.stubGlobal('fetch', bothFeeds(feed()));
    const app = createApp({ pool, env: { ...testEnv, APP_URL: DEVELOPMENT_URL }, cronSecret: 'test-secret' });
    const response = await app.request(`${DEVELOPMENT_URL}/api/cron/geeknews`, { headers: { authorization: 'Bearer test-secret' } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, received: 2, inserted: 2, skipped: 0, deferred: 0, failed: [] });
    expect((await pool.query('select platform from news order by platform')).rows).toEqual([{ platform: 'geeknews' }, { platform: 'yozm' }]);
  });
  it('피드 장애는 502를 반환하고 기존글을 보존한다', async () => {
    await collectGeekNews(pool, mockFeed());
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async (input) => String(input).startsWith('https://news.hada.io/') ? new Response(feed('')) : new Response('x', { status: 503 })));
    const app = createApp({ pool, env: { ...testEnv, APP_URL: DEVELOPMENT_URL }, cronSecret: 'test-secret' });
    expect((await app.request(`${DEVELOPMENT_URL}/api/cron/geeknews`, { headers: { authorization: 'Bearer test-secret' } })).status).toBe(502);
    expect((await pool.query('select count(*) from news')).rows[0].count).toBe('1');
  });
});
