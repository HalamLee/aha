/**
 * GET /:userId 프로필 사진(LIVE-PLAN 4.4·7절). 담당: W1.
 * 공개 주소가 없다: 로그인해 프로필을 등록하고 가입 승인된 회원에게만 바이트를 준다(비로그인 401, 미등록 403, 승인 대기 403).
 * 예외로 내 사진은 동의만 했으면 볼 수 있다(승인 대기 중 미리 등록한 프로필, 수강생으로 바꿔 승인된 뒤 채워 둔 사진).
 * 정지·승인 대기·거절된 회원의 사진은 회원 목록처럼 ADMIN에게만 보인다. 주소에 ?v=<수정 시각>이 붙어 있어 오래 저장해도 된다.
 */
import { Hono } from 'hono';
import { needConsent, needProfile, viewerOf } from '../guards.js';
import { fail, PHOTO_CACHE, type AppEnv } from '../http.js';
import type { RouteDeps } from './deps.js';

/** Better Auth가 만드는 회원 ID보다 충분히 길다. 더 긴 값은 찾지도 않는다. */
const MAX_ID_LENGTH = 100;

export function photoRoutes({ pool }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // 내 사진이면 동의만, 남의 사진이면 등록 회원 검사(needProfile)를 거친다.
  const guard = (c: Parameters<typeof viewerOf>[0], next: () => Promise<void>) =>
    c.get('viewer')?.id === c.req.path.split('/').pop() ? needConsent(c, next) : needProfile(c, next);

  app.get('/:userId', guard, async (c) => {
    const userId = c.req.param('userId') ?? '';
    if (userId.length > MAX_ID_LENGTH) return fail(c, 404, 'not_found', 'not found');
    const viewer = viewerOf(c);
    const { rows } = await pool.query<{ bytes: Buffer; contentType: string }>(
      `select ph.bytes, ph.content_type as "contentType"
       from profile_photo ph join member m on m.user_id = ph.user_id
       where ph.user_id = $1 and ((m.status = 'active' and m.approval = 'approved') or $2 or ph.user_id = $3)`,
      [userId, viewer.role === 'ADMIN', viewer.id],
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
