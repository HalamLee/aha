/**
 * 로컬 서버를 개발계 DB에 붙여서 띄운다(pnpm dev:server:devdb, 화면은 pnpm dev:live).
 * 로그인은 개발계의 실제 구글 로그인이다. 마이그레이션은 돌리지 않는다(개발계 배포가 적용한다).
 * 값은 app/.env.devdb.local에서 읽는다. 저장소에는 올라가지 않는다. 운영 DB 주소는 넣지 않는다.
 */
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { createPool } from './db.js';
import { readEnv } from './env.js';

const { DATABASE_URL, ...env } = readEnv(['DATABASE_URL', 'APP_URL', 'BETTER_AUTH_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']);
const app = createApp({ pool: createPool(DATABASE_URL), env });

serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 8797 }, ({ port }) => {
  console.log(`서버    http://127.0.0.1:${port}/api/health`);
  console.log(`화면    ${env.APP_URL} (pnpm dev:live)`);
  console.log(`DB      ${new URL(DATABASE_URL).hostname} (원격. 여기서 바꾼 내용은 개발계에 그대로 남아요)`);
});
