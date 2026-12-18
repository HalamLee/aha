/**
 * 알림 읽음: POST /read(LIVE-PLAN 4.1절). 경로는 /api/notifications 아래다. 담당: W3.
 * 알림 자체는 저장하지 않고(화면이 계산), 읽은 키만 내 것으로 저장한다. 키는 요청 본문이 아니라 세션의 사람에게 붙는다.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { needLogin, viewerOf } from '../guards.js';
import { badBody, fail, readBody, type AppEnv } from '../http.js';
import type { RouteDeps } from './deps.js';

/** 사람마다 이 개수까지만 기억한다(bootstrap은 최근 500개를 준다) */
const KEEP_PER_USER = 1000;

const readSchema = z
  .object({ keys: z.array(z.string().min(1).max(80).regex(/^[^\u0000]*$/)).min(1).max(200) })
  .strict();

export function notificationRoutes({ pool }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post('/read', needLogin, async (c) => {
    const raw = await readBody(c);
    if (!raw) return badBody(c);
    const parsed = readSchema.safeParse(raw);
    if (!parsed.success) return fail(c, 400, 'bad_request', 'keys must be 1-200 strings of 1-80 characters', { field: 'keys' });

    const userId = viewerOf(c).id;
    const keys = [...new Set(parsed.data.keys)];
    await pool.query(
      `insert into notif_read (user_id, key) select $1, unnest($2::text[]) on conflict do nothing`,
      [userId, keys],
    );
    await pool.query(
      `delete from notif_read where user_id = $1 and key not in (
         select key from notif_read where user_id = $1 order by read_at desc, key limit ${KEEP_PER_USER})`,
      [userId],
    );
    return c.body(null, 204);
  });

  return app;
}
