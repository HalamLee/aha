/**
 * 좋아요·스크랩: PUT /hearts, PUT /scraps(LIVE-PLAN 4.2절). 담당: W2.
 * "뒤집기"가 아니라 원하는 상태(on)를 받아서 두 번 보내도 결과가 같다(멱등). 켤 때만 대상이 살아 있어야 하고, 끌 때는 언제나 된다.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { SavedJob, SavedNews } from '../../src/live/contract.js';
import { needProfile, viewerOf } from '../guards.js';
import { fail, type AppEnv } from '../http.js';
import type { RouteDeps } from './deps.js';
import { parseBody } from './posts.js';

const heartInput = z.object({ targetType: z.enum(['post', 'comment']), targetId: z.guid(), on: z.boolean() });
const scrapInput = z.object({ targetType: z.enum(['post', 'job', 'news']), targetId: z.guid(), on: z.boolean() });

export function reactionRoutes({ pool }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.put('/hearts', needProfile, async (c) => {
    const viewer = viewerOf(c);
    const input = await parseBody(c, heartInput);
    if (!input.ok) return input.response;
    const { targetType, targetId, on } = input.data;

    if (on) {
      // 지워진 글·댓글(지워진 글의 댓글 포함)에는 켤 수 없다.
      const found = await pool.query<{ gone: boolean }>(
        targetType === 'post'
          ? 'select deleted_at is not null as gone from post where id = $1'
          : `select (c.deleted_at is not null or p.deleted_at is not null) as gone
             from comment c join post p on p.id = c.post_id where c.id = $1`,
        [targetId],
      );
      if (!found.rows[0]) return fail(c, 404, 'not_found', `${targetType} not found`);
      if (found.rows[0].gone) return fail(c, 409, 'deleted_target', `${targetType} was deleted`);
      await pool.query(
        'insert into heart (user_id, target_type, target_id) values ($1, $2, $3) on conflict do nothing',
        [viewer.id, targetType, targetId],
      );
    } else {
      await pool.query('delete from heart where user_id = $1 and target_type = $2 and target_id = $3', [viewer.id, targetType, targetId]);
    }
    const counted = await pool.query<{ count: number }>(
      'select count(*)::int as count from heart where target_type = $1 and target_id = $2',
      [targetType, targetId],
    );
    return c.json({ on, count: counted.rows[0]!.count });
  });

  app.put('/scraps', needProfile, async (c) => {
    const viewer = viewerOf(c);
    const input = await parseBody(c, scrapInput);
    if (!input.ok) return input.response;
    const { targetType, targetId, on } = input.data;

    if (!on) {
      await pool.query('delete from scrap where user_id = $1 and target_type = $2 and target_id = $3', [viewer.id, targetType, targetId]);
      return c.json({ on });
    }

    // 채용·소식은 스크랩할 때의 정보(saved)를 함께 저장한다. 원문이 내려가도 마이페이지에 남게 하려는 것이다.
    let saved: SavedJob | SavedNews | null = null;
    if (targetType === 'post') {
      const found = await pool.query<{ gone: boolean }>('select deleted_at is not null as gone from post where id = $1', [targetId]);
      if (!found.rows[0]) return fail(c, 404, 'not_found', 'post not found');
      if (found.rows[0].gone) return fail(c, 409, 'deleted_target', 'post was deleted');
    } else if (targetType === 'job') {
      const found = await pool.query<{ company: string; title: string; deadline: string | null; url: string }>(
        `select company, title, to_char(deadline, 'YYYY-MM-DD') as deadline, url
         from job where id = $1 and deleted_at is null and not hidden`,
        [targetId],
      );
      const job = found.rows[0];
      if (!job) return fail(c, 404, 'not_found', 'job not found');
      saved = { company: job.company, title: job.title, ...(job.deadline ? { deadline: job.deadline } : {}), url: job.url };
    } else {
      const found = await pool.query<{ outlet: string; title: string; category: SavedNews['category']; published_at: Date; url: string }>(
        'select outlet, title, category, published_at, url from news where id = $1 and deleted_at is null and not hidden',
        [targetId],
      );
      const news = found.rows[0];
      if (!news) return fail(c, 404, 'not_found', 'news not found');
      saved = { outlet: news.outlet, title: news.title, category: news.category, publishedAt: news.published_at.toISOString(), url: news.url };
    }
    // 이미 스크랩한 것은 처음 저장한 정보를 그대로 둔다.
    await pool.query(
      'insert into scrap (user_id, target_type, target_id, saved) values ($1, $2, $3, $4::jsonb) on conflict do nothing',
      [viewer.id, targetType, targetId, saved === null ? null : JSON.stringify(saved)],
    );
    return c.json({ on });
  });

  return app;
}
