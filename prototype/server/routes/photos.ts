/**
 * GET /:userId 프로필 사진(LIVE-PLAN 4.4·7절). 담당: W1.
 * 공개 주소가 없다: 로그인해 프로필을 등록한 회원에게만 바이트를 준다(비로그인 401, 미등록 403).
 * 정지된 회원의 사진은 회원 목록처럼 ADMIN에게만 보인다. 주소에 ?v=<수정 시각>이 붙어 있어 오래 저장해도 된다.
 */
import { Hono } from 'hono';
import { needProfile, viewerOf } from '../guards.js';
import { fail, PHOTO_CACHE, type AppEnv } from '../http.js';
import type { RouteDeps } from './deps.js';

/** Better Auth가 만드는 회원 ID보다 충분히 길다. 더 긴 값은 찾지도 않는다. */
const MAX_ID_LENGTH = 100;

export function photoRoutes({ pool }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/:userId', needProfile, async (c) => {
    const userId = c.req.param('userId');
    if (userId.length > MAX_ID_LENGTH) return fail(c, 404, 'not_found', 'not found');
    const { rows } = await pool.query<{ bytes: Buffer; contentType: string }>(
      `select ph.bytes, ph.content_type as "contentType"
       from profile_photo ph join member m on m.user_id = ph.user_id
       where ph.user_id = $1 and (m.status = 'active' or $2)`,
      [userId, viewerOf(c).role === 'ADMIN'],
    );
    const photo = rows[0];
    if (!photo) return fail(c, 404, 'not_found', 'not found');
    return c.body(new Uint8Array(photo.bytes), 200, {
      'Content-Type': photo.contentType,
      'Cache-Control': PHOTO_CACHE,
      'X-Content-Type-Options': 'nosniff',
    });
  });

  return app;
}
