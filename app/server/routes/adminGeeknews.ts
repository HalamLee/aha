/**
 * 개발계 관리자: GeekNews 지금 읽기 · 운영 게시. 경로는 /api/admin/geeknews 아래이고 needAdmin은 app.ts가 이미 붙였다.
 * 개발계(DEVELOPMENT_URL)에서만 동작한다. 운영에서는 수집도 게시도 하지 않으므로 모두 404다.
 * 게시할 글의 내용은 화면이 보내지 않고 개발계 DB에서 다시 읽는다(화면이 글을 지어내 운영에 올릴 수 없게).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { GeekNewsCandidate, GeekNewsCollectResponse, GeekNewsCollectStatus, InsightPendingResponse, GeekNewsPublishableResponse, GeekNewsPublishResponse } from '../../src/live/contract.js';
import { collectAll } from '../collect/all.js';
import { AUTO_PLATFORMS } from '../collect/autoSources.js';
import { DEVELOPMENT_URL } from '../collect/geeknews.js';
import { callProduction, CHUNK_ITEMS, MAX_ITEMS, type CheckResult, type PublishResult, type SyncItem } from '../geeknewsSync.js';
import { fail, readBody, badBody, type AppEnv } from '../http.js';
import { hitLimit, windowStart } from '../rateLimit.js';
import type { RouteDeps } from './deps.js';

const COOLDOWN_SECONDS = 10 * 60;
const COLLECT_KEY = 'admin:geeknews-collect';
const CANDIDATE_LIMIT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const publishSchema = z.strictObject({ ids: z.array(z.string().regex(UUID)).min(1).max(MAX_ITEMS) });

interface Row { id: string; platform?: 'geeknews' | 'yozm'; title: string; url_key: string; published_at: Date; external_id: string | null; category?: string; insight?: string | null; content?: string | null }
const candidate = (r: Row): GeekNewsCandidate => ({ id: r.id, title: r.title, url: r.url_key, publishedAt: r.published_at.toISOString(), platform: r.platform === 'yozm' ? 'yozm' : 'geeknews', hasInsight: !!r.insight?.trim() });

export function adminGeeknewsRoutes({ pool, appUrl, publishSecret, fetchImpl }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const isDev = appUrl === DEVELOPMENT_URL;
  app.use('/geeknews/*', async (c, next) => (isDev ? next() : fail(c, 404, 'not_found', 'not found')));

  // 마지막으로 지금 읽기를 한 시각과 다음에 쓸 수 있는 시각. 구간이 끝났으면 둘 다 null이다
  app.get('/geeknews/collect-status', async (c) => {
    const start = await windowStart(pool, COLLECT_KEY, COOLDOWN_SECONDS);
    return c.json({
      lastRunAt: start ? start.toISOString() : null,
      availableAt: start ? new Date(start.getTime() + COOLDOWN_SECONDS * 1000).toISOString() : null,
    } satisfies GeekNewsCollectStatus);
  });

  // 인사이트가 아직 없는 자동 수집 글(최근 7일, 숨기지 않은 것). 이 Mac의 Orca 자동화가 이 목록을 보고 인사이트를 작성한다
  app.get('/geeknews/insight-pending', async (c) => {
    const { rows } = await pool.query<{ id: string; platform: 'geeknews' | 'yozm'; title: string; url_key: string; published_at: Date }>(
      `select id, platform, title, url_key, published_at from news
       where platform = any($1::text[]) and deleted_at is null and not hidden
         and coalesce(btrim(insight), '') = '' and published_at > now() - interval '7 days'
       order by published_at desc limit 100`,
      [AUTO_PLATFORMS],
    );
    return c.json({ items: rows.map((r) => ({ id: r.id, platform: r.platform, title: r.title, url: r.url_key, publishedAt: r.published_at.toISOString() })) } satisfies InsightPendingResponse);
  });

  // 지금 읽기: 10분에 한 번만(서버가 센다. 화면 쿨다운은 보조일 뿐이다)
  app.post('/geeknews/collect', async (c) => {
    if (!(await hitLimit(pool, COLLECT_KEY, 1, COOLDOWN_SECONDS))) {
      return fail(c, 429, 'too_many', 'collect is limited to once per 10 minutes');
    }
    try {
      const result = await collectAll(pool);
      console.info(JSON.stringify({ event: 'geeknews_collected', trigger: 'admin', ...result }));
      return c.json(result satisfies GeekNewsCollectResponse);
    } catch {
      console.error('geeknews_collection_failed');
      return fail(c, 502, 'server_error', 'feed unavailable');
    }
  });

  // 운영에 아직 없는 글 목록
  app.get('/geeknews/publishable', async (c) => {
    if (!publishSecret?.trim()) return fail(c, 503, 'db_unavailable', 'publish secret is not configured');
    const { rows } = await pool.query<Row>(
      `select id, platform, title, url_key, published_at, external_id, insight from news
       where platform = any($1::text[]) and deleted_at is null and not hidden
       order by published_at desc limit ${CANDIDATE_LIMIT}`,
      [AUTO_PLATFORMS],
    );
    try {
      const existing = new Set((await callProduction<CheckResult>(publishSecret, { action: 'check', urlKeys: rows.map((r) => r.url_key) }, fetchImpl)).existing);
      return c.json({ items: rows.filter((r) => !existing.has(r.url_key)).map(candidate) } satisfies GeekNewsPublishableResponse);
    } catch {
      return fail(c, 503, 'db_unavailable', 'production is unreachable');
    }
  });

  app.post('/geeknews/publish', async (c) => {
    if (!publishSecret?.trim()) return fail(c, 503, 'db_unavailable', 'publish secret is not configured');
    const body = await readBody(c);
    if (!body) return badBody(c);
    const parsed = publishSchema.safeParse(body);
    if (!parsed.success) return fail(c, 400, 'bad_request', 'ids must be 1-50 news ids', { field: 'ids' });
    const { rows } = await pool.query<Row>(
      `select id, title, url_key, published_at, external_id, category, insight, content from news
       where id = any($1::uuid[]) and platform = 'geeknews' and deleted_at is null and not hidden`,
      [parsed.data.ids],
    );
    if (!rows.length) return fail(c, 404, 'not_found', 'news not found');
    const items: SyncItem[] = rows.map((r) => ({ title: r.title, url: r.url_key, publishedAt: r.published_at.toISOString(), externalId: r.external_id ?? r.url_key, category: r.category === 'ai' ? 'ai' : 'dev', ...(r.insight?.trim() ? { insight: r.insight } : {}), ...(r.content ? { content: r.content } : {}) }));
    try {
      // 본문이 길어서(글당 최대 20,000자) 운영 받기의 크기 한도에 맞게 5건씩 나눠 보낸다. 같은 글을 다시 보내도 안전하다
      const result: PublishResult = { inserted: 0, skipped: 0 };
      for (let i = 0; i < items.length; i += CHUNK_ITEMS) {
        const part = await callProduction<PublishResult>(publishSecret, { action: 'publish', items: items.slice(i, i + CHUNK_ITEMS) }, fetchImpl);
        result.inserted += part.inserted;
        result.skipped += part.skipped;
      }
      console.info(JSON.stringify({ event: 'geeknews_published', ...result }));
      return c.json({ ...result } satisfies GeekNewsPublishResponse);
    } catch {
      console.error('geeknews_publish_failed');
      return fail(c, 503, 'db_unavailable', 'production is unreachable');
    }
  });

  return app;
}
