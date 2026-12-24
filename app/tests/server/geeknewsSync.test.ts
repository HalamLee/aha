import { Hono } from 'hono';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVELOPMENT_URL } from '../../server/collect/geeknews.js';
import { PRODUCTION_URL, SYNC_PATH, sign, syncReceiver, verify } from '../../server/geeknewsSync.js';
import { adminGeeknewsRoutes } from '../../server/routes/adminGeeknews.js';
import type { RouteDeps } from '../../server/routes/deps.js';
import { emptyTables, openTestDb } from './helpers.js';
import { bothFeeds } from './yozmFixtures.js';

const SECRET = 'test-publish-secret-0123456789';
const entry = (id: string, date = '2026-12-20T05:00:00Z') => `<entry><id>https://news.hada.io/topic?id=${id}</id><title>글 ${id}</title><link rel="alternate" href="https://news.hada.io/topic?id=${id}"/><published>${date}</published></entry>`;
const feed = (...ids: string[]) => `<feed xmlns="http://www.w3.org/2005/Atom">${ids.map((id) => entry(id)).join('')}</feed>`;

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
afterEach(() => vi.unstubAllGlobals());

const receiver = (appUrl = PRODUCTION_URL, secret?: string) => syncReceiver(prod, appUrl, keyOrDefault(secret));
/** secret을 안 넘기면 기본 키, 빈 문자열이면 비밀 키 없음 */
function keyOrDefault(secret?: string): string { return secret === undefined ? SECRET : secret }
/** 개발계가 운영을 부르는 fetch를 운영 받기 앱 호출로 바꿔 끼운다. */
const toProduction = (app = receiver()): typeof fetch => async (input, init) => app.request(new URL(String(input)).pathname, init as RequestInit);
const devApp = (extra: Partial<RouteDeps> = {}) => {
  const deps = { pool: dev, appUrl: DEVELOPMENT_URL, publishSecret: SECRET, fetchImpl: toProduction(), ...extra } as RouteDeps;
  return new Hono().route('/api/admin', adminGeeknewsRoutes(deps));
};
const post = (app: Hono, path: string, body?: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const seedDev = (...ids: string[]) => Promise.all(ids.map((id) => dev.query(
  `insert into news (platform, category, outlet, title, url, url_key, published_at, external_id) values ('geeknews','dev','GeekNews',$1,$2,$2,'2026-12-20T05:00:00Z',$2)`,
  [`글 ${id}`, `https://news.hada.io/topic?id=${id}`],
)));
const signed = (body: string, secret = SECRET, timestamp = String(Date.now())) => ({ 'content-type': 'application/json', 'x-sync-timestamp': timestamp, 'x-sync-signature': sign(secret, timestamp, body) });

describe('서명 확인', () => {
  const now = 1_800_000_000_000;
  const ts = String(now);
  it('맞는 서명과 5분 안의 시각만 통과한다', () => {
    expect(verify(SECRET, ts, sign(SECRET, ts, 'x'), 'x', now)).toBe(true);
    expect(verify(SECRET, ts, sign('다른 키', ts, 'x'), 'x', now)).toBe(false);
    expect(verify(SECRET, ts, sign(SECRET, ts, 'x'), 'y', now)).toBe(false);
    expect(verify(SECRET, ts, sign(SECRET, ts, 'x'), 'x', now + 5 * 60_000 + 1)).toBe(false);
    expect(verify(undefined, ts, sign(SECRET, ts, 'x'), 'x', now)).toBe(false);
    expect(verify(SECRET, undefined, undefined, 'x', now)).toBe(false);
  });
});

describe('운영 받기 주소', () => {
  const send = (app: ReturnType<typeof receiver>, body: unknown, headers?: Record<string, string>) => {
    const raw = JSON.stringify(body);
    return app.request(SYNC_PATH, { method: 'POST', headers: headers ?? signed(raw), body: raw });
  };
  const item = (id: string) => ({ title: `글 ${id}`, url: `https://news.hada.io/topic?id=${id}`, publishedAt: '2026-12-20T05:00:00Z', externalId: id });

  it('운영이 아니거나 비밀 키가 없으면 404다', async () => {
    expect((await send(receiver(DEVELOPMENT_URL), { action: 'check', urlKeys: [] })).status).toBe(404);
    expect((await send(receiver(PRODUCTION_URL, ''), { action: 'check', urlKeys: [] })).status).toBe(404);
  });
  it('서명이 틀리면 403이고 아무것도 저장하지 않는다', async () => {
    const raw = JSON.stringify({ action: 'publish', items: [item('1')] });
    const bad = await receiver().request(SYNC_PATH, { method: 'POST', headers: signed(raw, '틀린 키'), body: raw });
    expect(bad.status).toBe(403);
    expect((await prod.query('select count(*) from news')).rows[0]).toEqual({ count: '0' });
  });
  it('GeekNews 글이 아니거나 모양이 틀린 본문은 400이다', async () => {
    const evil = { ...item('1'), url: 'https://evil.example/topic?id=1' };
    expect((await send(receiver(), { action: 'publish', items: [evil] })).status).toBe(400);
    expect((await send(receiver(), { action: 'publish', items: [] })).status).toBe(400);
    expect((await send(receiver(), { action: 'other' })).status).toBe(400);
    expect((await send(receiver(), { action: 'publish', items: [{ ...item('1'), extra: 1 }] })).status).toBe(400);
  });
  it('게시하면 저장하고, 같은 글을 다시 보내도 중복되지 않는다', async () => {
    const first = await send(receiver(), { action: 'publish', items: [item('1'), item('2')] });
    expect(await first.json()).toEqual({ inserted: 2, skipped: 0 });
    const again = await send(receiver(), { action: 'publish', items: [item('2'), item('3')] });
    expect(await again.json()).toEqual({ inserted: 1, skipped: 1 });
    const { rows } = await prod.query('select platform, category, outlet, hidden, url_key from news order by url_key');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ platform: 'geeknews', category: 'dev', outlet: 'GeekNews', hidden: false, url_key: 'https://news.hada.io/topic?id=1' });
  });
  it('분류를 함께 보내면 그대로 저장하고, 모르는 분류는 400이다', async () => {
    const res = await send(receiver(), { action: 'publish', items: [{ ...item('1'), category: 'ai' }, { ...item('2'), category: 'dev' }, item('3')] });
    expect(await res.json()).toEqual({ inserted: 3, skipped: 0 });
    expect((await prod.query('select url_key, category from news order by url_key')).rows.map((r) => r.category)).toEqual(['ai', 'dev', 'dev']);
    expect((await send(receiver(), { action: 'publish', items: [{ ...item('4'), category: 'pm' }] })).status).toBe(400);
  });
  it('이미 있는 주소를 알려 준다(숨긴 글 포함)', async () => {
    await send(receiver(), { action: 'publish', items: [item('1')] });
    await prod.query('update news set hidden = true');
    const res = await send(receiver(), { action: 'check', urlKeys: ['https://news.hada.io/topic?id=1', 'https://news.hada.io/topic?id=9'] });
    expect(await res.json()).toEqual({ existing: ['https://news.hada.io/topic?id=1'] });
  });
});

describe('개발계 지금 읽기', () => {
  it('개발계가 아니면 404다', async () => {
    expect((await post(devApp({ appUrl: PRODUCTION_URL }), '/api/admin/geeknews/collect')).status).toBe(404);
    expect((await devApp({ appUrl: PRODUCTION_URL }).request('/api/admin/geeknews/publishable')).status).toBe(404);
  });
  it('GeekNews와 요즘IT를 읽어 와서 저장하고, 10분 안에 다시 누르면 429다', async () => {
    vi.stubGlobal('fetch', bothFeeds(feed('1', '2')));
    const app = devApp();
    const first = await post(app, '/api/admin/geeknews/collect');
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ received: 3, inserted: 3, skipped: 0, deferred: 0, failed: [] });
    const second = await post(app, '/api/admin/geeknews/collect');
    expect(second.status).toBe(429);
    expect((await dev.query('select count(*) from news')).rows[0]).toEqual({ count: '3' });
  });
  it('마지막 읽은 시각과 다시 쓸 수 있는 시각을 알려 준다', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async () => new Response(feed('1'))));
    const app = devApp();
    const before = await (await app.request('/api/admin/geeknews/collect-status')).json();
    expect(before).toEqual({ lastRunAt: null, availableAt: null });
    await post(app, '/api/admin/geeknews/collect');
    await post(app, '/api/admin/geeknews/collect'); // 429여도 구간 시작 시각은 그대로다
    const s = (await (await app.request('/api/admin/geeknews/collect-status')).json()) as { lastRunAt: string; availableAt: string };
    expect(new Date(s.availableAt).getTime() - new Date(s.lastRunAt).getTime()).toBe(600_000);
    expect(Date.now() - new Date(s.lastRunAt).getTime()).toBeLessThan(60_000);
    await dev.query("update app_rate set window_start = now() - interval '11 minutes' where key = 'admin:geeknews-collect'");
    expect(await (await app.request('/api/admin/geeknews/collect-status')).json()).toEqual({ lastRunAt: null, availableAt: null });
  });
  it('개발계가 아니면 상태도 404다', async () => {
    expect((await devApp({ appUrl: PRODUCTION_URL }).request('/api/admin/geeknews/collect-status')).status).toBe(404);
  });
  it('피드를 못 읽으면 502이고 글은 그대로다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response('x', { status: 503 })));
    expect((await post(devApp(), '/api/admin/geeknews/collect')).status).toBe(502);
  });
});

describe('인사이트가 필요한 글 목록', () => {
  const add = (platform: string, id: string, extra = '') => dev.query(
    `insert into news (platform, category, outlet, title, url, url_key, published_at, insight, hidden) values ($1,'dev','출처',$2,$3,$3, now() - interval '${extra || '1 day'}', $4, $5)`,
    [platform, `글 ${id}`, `https://example.com/${id}`, id === 'done' ? '이미 있음' : null, id === 'hidden'],
  );
  it('인사이트가 없는 최근 7일 GeekNews·요즘IT 글만, 최신순으로 준다', async () => {
    await add('yozm', 'y1', '1 hour');
    await add('geeknews', 'g1');
    await add('yozm', 'done');
    await add('geeknews', 'hidden');
    await add('geeknews', 'old', '8 days');
    await add('web', 'letter');
    const res = await devApp().request('/api/admin/geeknews/insight-pending');
    expect(res.status).toBe(200);
    const { items } = (await res.json()) as { items: { platform: string; title: string }[] };
    expect(items.map((i) => [i.platform, i.title])).toEqual([['yozm', '글 y1'], ['geeknews', '글 g1']]);
  });
  it('운영계로 게시할 후보는 인사이트가 있는지(hasInsight)도 알려 준다', async () => {
    await add('yozm', 'y1', '1 hour');
    await add('yozm', 'done');
    const res = await devApp().request('/api/admin/geeknews/publishable');
    const { items } = (await res.json()) as { items: { title: string; hasInsight: boolean }[] };
    expect(items.map((i) => [i.title, i.hasInsight]).sort()).toEqual([['글 done', true], ['글 y1', false]]);
  });
  it('개발계가 아니면 404다', async () => {
    expect((await devApp({ appUrl: PRODUCTION_URL }).request('/api/admin/geeknews/insight-pending')).status).toBe(404);
  });
});

describe('개발계 → 운영 게시', () => {
  it('운영에 없는 글만 보여 준다(숨김·삭제 글 제외)', async () => {
    await seedDev('1', '2', '3', '4');
    await dev.query("update news set hidden = true where external_id like '%id=3'");
    await dev.query("update news set deleted_at = now() where external_id like '%id=4'");
    await prod.query(`insert into news (platform, category, outlet, title, url, url_key, published_at) values ('geeknews','dev','GeekNews','글 1','https://news.hada.io/topic?id=1','https://news.hada.io/topic?id=1', now())`);
    const res = await devApp().request('/api/admin/geeknews/publishable');
    expect(res.status).toBe(200);
    const { items } = (await res.json()) as { items: { url: string }[] };
    expect(items.map((i) => i.url)).toEqual(['https://news.hada.io/topic?id=2']);
  });
  it('요즘IT 글도 운영에 없으면 출처와 함께 보여 준다(직접 쓴 글은 제외)', async () => {
    await seedDev('1');
    await dev.query(`insert into news (platform, category, outlet, title, url, url_key, published_at, external_id) values ('yozm','pm','요즘IT','요즘 글','https://yozm.wishket.com/magazine/detail/1','https://yozm.wishket.com/magazine/detail/1','2026-12-21T05:00:00Z','yozm:1')`);
    await dev.query(`insert into news (platform, category, outlet, title, url, url_key, published_at) values ('web','dev','블로그','직접 쓴 글','https://example.com/a','https://example.com/a', now())`);
    const res = await devApp().request('/api/admin/geeknews/publishable');
    expect(res.status).toBe(200);
    const { items } = (await res.json()) as { items: { platform: string; url: string }[] };
    expect(items.map((i) => [i.platform, i.url])).toEqual([['yozm', 'https://yozm.wishket.com/magazine/detail/1'], ['geeknews', 'https://news.hada.io/topic?id=1']]);
  });
  it('개발계에서 ai로 분류된 글은 ai로 운영에 올린다', async () => {
    await seedDev('1', '2');
    await dev.query("update news set category = 'ai' where external_id like '%id=2'");
    const ids = (await dev.query<{ id: string }>('select id from news')).rows.map((r) => r.id);
    expect((await post(devApp(), '/api/admin/geeknews/publish', { ids })).status).toBe(200);
    expect((await prod.query('select url_key, category from news order by url_key')).rows).toEqual([
      { url_key: 'https://news.hada.io/topic?id=1', category: 'dev' }, { url_key: 'https://news.hada.io/topic?id=2', category: 'ai' },
    ]);
  });
  it('고른 글만 운영에 올리고, 내용은 개발계 DB에서 읽는다', async () => {
    await seedDev('1', '2');
    const ids = (await dev.query<{ id: string }>("select id from news where external_id like '%id=2'")).rows.map((r) => r.id);
    const res = await post(devApp(), '/api/admin/geeknews/publish', { ids });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ inserted: 1, skipped: 0 });
    expect((await prod.query('select url_key, title from news')).rows).toEqual([{ url_key: 'https://news.hada.io/topic?id=2', title: '글 2' }]);
  });
  it('숨기거나 GeekNews가 아닌 글, 잘못된 요청은 올리지 않는다', async () => {
    await seedDev('1');
    await dev.query(`insert into news (platform, category, outlet, title, url, url_key, published_at) values ('web','dev','블로그','직접 쓴 글','https://example.com/a','https://example.com/a', now())`);
    const { rows } = await dev.query<{ id: string }>('select id from news');
    expect((await post(devApp(), '/api/admin/geeknews/publish', { ids: rows.filter(() => true).map((r) => r.id).slice(1) })).status).toBe(404);
    expect((await post(devApp(), '/api/admin/geeknews/publish', { ids: ['abc'] })).status).toBe(400);
    expect((await post(devApp(), '/api/admin/geeknews/publish', { ids: [] })).status).toBe(400);
    expect((await prod.query('select count(*) from news')).rows[0]).toEqual({ count: '0' });
  });
  it('비밀 키가 없거나 운영에 닿지 않으면 503이다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await seedDev('1');
    const { rows } = await dev.query<{ id: string }>('select id from news');
    expect((await devApp({ publishSecret: undefined }).request('/api/admin/geeknews/publishable')).status).toBe(503);
    expect((await post(devApp({ publishSecret: undefined }), '/api/admin/geeknews/publish', { ids: [rows[0]!.id] })).status).toBe(503);
    const down = devApp({ fetchImpl: async () => { throw new Error('network'); } });
    expect((await down.request('/api/admin/geeknews/publishable')).status).toBe(503);
    expect((await post(down, '/api/admin/geeknews/publish', { ids: [rows[0]!.id] })).status).toBe(503);
    const wrong = devApp({ publishSecret: '다른 비밀 키' });
    expect((await wrong.request('/api/admin/geeknews/publishable')).status).toBe(503);
  });
});
