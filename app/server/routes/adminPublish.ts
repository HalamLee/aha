/**
 * 개발계 관리자: 채용공고·뉴스레터를 운영계로 게시하고, 운영에 올라갔는지 확인한다. 경로는 /api/admin/publish 아래다.
 * 개발계(DEVELOPMENT_URL)에서만 동작하고 운영에서는 404다. 글 내용은 화면이 보내지 않고 개발계 DB에서 다시 읽는다.
 * 운영이 받아 주지 않는 글(400)이 섞여 있어도 나머지는 올라가도록, 묶음이 거절되면 한 건씩 다시 보낸다.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { PublishResponse, PublishStatusResponse } from '../../src/live/contract.js';
import { DEVELOPMENT_URL } from '../collect/geeknews.js';
import { callProduction, CHUNK_ITEMS, type CheckResult, type PublishResult, type SyncItem, type SyncRequest } from '../geeknewsSync.js';
import { badBody, fail, readBody, type AppEnv } from '../http.js';
import type { RouteDeps } from './deps.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS_MAX = 100;
const PUBLISH_MAX = 20;
const ids = (max: number) => z.array(z.string().regex(UUID)).min(1).max(max);
const statusSchema = z.strictObject({ kind: z.enum(['job', 'news']), ids: ids(STATUS_MAX) });
const publishSchema = z.strictObject({ ids: ids(PUBLISH_MAX) });

type JobItem = Extract<SyncRequest, { action: 'publishJobs' }>['items'][number];
type NewsItem = Extract<SyncRequest, { action: 'publishNews' }>['items'][number];

interface JobRow {
  platform: JobItem['platform']; platform_etc: string | null; company: string; title: string; url: string; role: string; career: string;
  domain: string; location: string; deadline: string | null; recruit_closed: boolean; content: string; hidden: boolean;
  posted_on: string | null; image_urls: string[]; employment: string; region: NonNullable<JobItem['region']>; links: { platform: JobItem['platform']; platformEtc: string | null; url: string }[];
}
interface NewsRow {
  platform: 'email' | 'web' | 'geeknews' | 'yozm' | 'etc'; platform_etc: string | null; category: NewsItem['category']; outlet: string; title: string;
  summary: string | null; url: string; url_key: string; content: string; published_at: Date; hidden: boolean; insight: string | null; external_id: string | null;
}

// region은 서울이 아닐 때만 보낸다. 운영은 모르는 칸이 있으면 400으로 거절하므로(jobSchema가 strictObject), region을 모르는 운영 버전에서는
// 경기 공고만 failed가 되고 서울로 저장되지 않는다. 서울은 운영의 기본값이라 빼고 보내 어느 버전에나 예전 그대로 올라간다.
const jobItem = (r: JobRow): JobItem => ({
  platform: r.platform, ...(r.platform_etc ? { platformEtc: r.platform_etc } : {}), company: r.company, title: r.title, url: r.url,
  links: r.links.map((l) => ({ platform: l.platform, ...(l.platformEtc ? { platformEtc: l.platformEtc } : {}), url: l.url })),
  role: r.role, career: r.career, location: r.location, employment: r.employment, domain: r.domain,
  ...(r.region === 'seoul' ? {} : { region: r.region }),
  ...(r.deadline ? { deadline: r.deadline } : {}), ...(r.posted_on ? { postedOn: r.posted_on } : {}),
  content: r.content, imageUrls: r.image_urls, recruitClosed: r.recruit_closed, hidden: r.hidden,
});
const newsItem = (r: NewsRow): Exclude<NewsItem, { platform: 'geeknews' }> => ({
  platform: r.platform as NewsItem['platform'], ...(r.platform_etc ? { platformEtc: r.platform_etc } : {}), category: r.category, outlet: r.outlet,
  title: r.title, url: r.url, publishedAt: r.published_at.toISOString(), ...(r.summary ? { summary: r.summary } : {}),
  ...(r.insight ? { insight: r.insight } : {}), content: r.content, hidden: r.hidden,
});

const statusOf = (e: unknown): number | undefined => (typeof e === 'object' && e !== null ? (e as { status?: number }).status : undefined);

/** 묶음으로 보내고, 운영이 400으로 거절하면 한 건씩 다시 보내 나쁜 글만 failed로 센다. 그 밖의 오류는 던진다. */
async function sendAll<T>(items: T[], size: number, send: (chunk: T[]) => Promise<PublishResult>): Promise<PublishResponse> {
  const total: PublishResponse = { inserted: 0, skipped: 0, failed: 0 };
  const attempt = async (chunk: T[]): Promise<void> => {
    try {
      const r = await send(chunk);
      total.inserted += r.inserted;
      total.skipped += r.skipped;
    } catch (error) {
      if (statusOf(error) !== 400) throw error;
      if (chunk.length === 1) total.failed += 1;
      else for (const one of chunk) await attempt([one]);
    }
  };
  for (let i = 0; i < items.length; i += size) await attempt(items.slice(i, i + size));
  return total;
}

export function adminPublishRoutes({ pool, appUrl, publishSecret, fetchImpl }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const isDev = appUrl === DEVELOPMENT_URL;
  app.use('/publish/*', async (c, next) => (isDev ? next() : fail(c, 404, 'not_found', 'not found')));
  const call = <T>(request: SyncRequest) => callProduction<T>(publishSecret!, request, fetchImpl);
  const noSecret = () => !publishSecret?.trim();

  // 고른 글이 운영에 이미 있는지
  app.post('/publish/status', async (c) => {
    if (noSecret()) return fail(c, 503, 'db_unavailable', 'publish secret is not configured');
    const body = await readBody(c);
    if (!body) return badBody(c);
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) return fail(c, 400, 'bad_request', `ids must be 1-${STATUS_MAX} ids`, { field: 'ids' });
    const { kind } = parsed.data;
    const { rows } = await pool.query<{ id: string; url_key: string }>(`select id, url_key from ${kind} where id = any($1::uuid[]) and deleted_at is null`, [parsed.data.ids]);
    try {
      const existing = new Set((await call<CheckResult>({ action: 'check', kind, urlKeys: rows.map((r) => r.url_key) })).existing);
      return c.json({ published: rows.filter((r) => existing.has(r.url_key)).map((r) => r.id) } satisfies PublishStatusResponse);
    } catch {
      return fail(c, 503, 'db_unavailable', 'production is unreachable');
    }
  });

  const publish = (kind: 'job' | 'news') => async (c: Context<AppEnv>) => {
    if (noSecret()) return fail(c, 503, 'db_unavailable', 'publish secret is not configured');
    const body = await readBody(c);
    if (!body) return badBody(c);
    const parsed = publishSchema.safeParse(body);
    if (!parsed.success) return fail(c, 400, 'bad_request', `ids must be 1-${PUBLISH_MAX} ids`, { field: 'ids' });
    try {
      if (kind === 'job') {
        const { rows } = await pool.query<JobRow>(
          `select platform, platform_etc, company, title, url, role, career, domain, location, to_char(deadline, 'YYYY-MM-DD') as deadline,
                  recruit_closed, content, hidden, to_char(posted_on, 'YYYY-MM-DD') as posted_on, image_urls, employment, region,
                  coalesce((select json_agg(json_build_object('platform', l.platform, 'platformEtc', l.platform_etc, 'url', l.url) order by l.position)
                            from job_link l where l.job_id = job.id), '[]'::json) as links
           from job where id = any($1::uuid[]) and deleted_at is null order by collected_at`,
          [parsed.data.ids],
        );
        if (!rows.length) return fail(c, 404, 'not_found', 'job not found');
        const result = await sendAll(rows.map(jobItem), CHUNK_ITEMS, (items) => call<PublishResult>({ action: 'publishJobs', items }));
        console.info(JSON.stringify({ event: 'job_published', ...result }));
        return c.json(result satisfies PublishResponse);
      }
      const { rows } = await pool.query<NewsRow>(
        `select platform, platform_etc, category, outlet, title, summary, url, url_key, content, published_at, hidden, insight, external_id
         from news where id = any($1::uuid[]) and deleted_at is null order by published_at`,
        [parsed.data.ids],
      );
      if (!rows.length) return fail(c, 404, 'not_found', 'news not found');
      // GeekNews 글은 수집기 방식(주소만 확인한 간단한 형태), 직접 올린 뉴스레터는 폼과 같은 검사를 거친다
      const geek: SyncItem[] = rows.filter((r) => r.platform === 'geeknews').map((r) => ({ title: r.title, url: r.url_key, publishedAt: r.published_at.toISOString(), externalId: r.external_id ?? r.url_key, category: r.category === 'ai' ? 'ai' : 'dev' }));
      const letters = rows.filter((r) => r.platform !== 'geeknews').map(newsItem);
      const a = await sendAll(geek, CHUNK_ITEMS, (items) => call<PublishResult>({ action: 'publish', items }));
      const b = await sendAll(letters, CHUNK_ITEMS, (items) => call<PublishResult>({ action: 'publishNews', items }));
      const result: PublishResponse = { inserted: a.inserted + b.inserted, skipped: a.skipped + b.skipped, failed: a.failed + b.failed };
      console.info(JSON.stringify({ event: 'news_published', ...result }));
      return c.json(result satisfies PublishResponse);
    } catch {
      console.error('publish_failed');
      return fail(c, 503, 'db_unavailable', 'production is unreachable');
    }
  };
  app.post('/publish/job', publish('job'));
  app.post('/publish/news', publish('news'));

  return app;
}
