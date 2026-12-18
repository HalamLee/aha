/**
 * 채용·소식 상세: GET /jobs/:id(동의·가입 승인), GET /news/:id(공개)(LIVE-PLAN 4.4절). 담당: W3.
 * 숨김은 ADMIN만 받고 나머지는 404. 지운 것·없는 번호도 404(SPEC NEWS-03 "찾을 수 없는 소식이에요").
 */
import { Hono } from 'hono';
import type { JobResponse, NewsResponse } from '../../src/live/contract.js';
import { needMember } from '../guards.js';
import { fail, type AppEnv } from '../http.js';
import { loadJob, loadNews } from '../load/feeds.js';
import type { RouteDeps } from './deps.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function feedRoutes({ pool }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/jobs/:id', needMember, async (c) => {
    const id = c.req.param('id');
    const job = UUID.test(id) ? await loadJob(pool, c.get('viewer'), id) : null;
    if (!job) return fail(c, 404, 'not_found', 'job not found');
    const body: JobResponse = { job };
    return c.json(body);
  });

  app.get('/news/:id', async (c) => {
    const id = c.req.param('id');
    const news = UUID.test(id) ? await loadNews(pool, c.get('viewer'), id) : null;
    if (!news) return fail(c, 404, 'not_found', 'news not found');
    const body: NewsResponse = { news };
    return c.json(body);
  });

  return app;
}
