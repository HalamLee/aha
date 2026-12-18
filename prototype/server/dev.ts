/**
 * 로컬 전용 서버(pnpm dev:server, LIVE-PLAN 8.1절). api/index.ts는 이 파일을 불러오지 않는다. 구글·Neon에 연결하지 않는다.
 * DB와 로그인 비밀 키는 prototype/.local-data에 남아 서버를 다시 켜도 그대로다(pnpm dev:reset으로 지운다).
 * 로그인 버튼을 누르면 구글 대신 "가짜 구글 로그인" 화면에서 이메일을 적는다. 그 뒤는 실제와 같은 길(Better Auth, 회원 행 생성)이다.
 * 관리자는 환경 변수로 정하지 않는다. 로그인한 뒤 pnpm set-role <이메일> ADMIN 으로 바꾼다.
 * 참고 구현 server/dev.ts에서 테스트 계정·메일·이미지·소식 부분을 뺐다.
 */
import { serve } from '@hono/node-server';
import { html } from 'hono/html';
import { runMigrations } from '../scripts/runMigrations.js';
import { createApp } from './app.js';
import { createPool } from './db.js';
import { codeFor, installFakeGoogle } from './fakeGoogle.js';
import { acquireLock, dbFolder, localDataDir, readSecret } from './localData.js';
import { LOCAL_POOL, openLocalDb } from './localDb.js';

/** 포트(2.1절): 화면 5192, 서버 8797, DB 8798. API_PORT·DB_PORT로 바꿀 수 있다(바꾸면 vite.config.ts의 프록시도). */
const readPort = (name: string, fallback: number): number => {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`환경 변수 ${name}는 0~65535의 숫자여야 합니다`);
  return port;
};
const DEV_API_PORT = readPort('API_PORT', 8797);
const DB_PORT = readPort('DB_PORT', 8798);
/** 브라우저에서 여는 화면의 주소(pnpm dev:live). 다른 포트로 열면 APP_URL로 알려 준다. */
const APP_URL = process.env.APP_URL ?? 'http://localhost:5192';
const SAMPLE_EMAIL = 'member01@example.com';

const dataDir = localDataDir();
// 같은 폴더를 두 서버가 함께 열면 DB가 깨지므로, 이미 켜진 서버가 있으면 여기서 멈춘다.
const releaseLock = (() => {
  try {
    return acquireLock(dataDir);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
})();
const db = await openLocalDb(DB_PORT, dbFolder(dataDir));
const pool = createPool(db.url, LOCAL_POOL);

const client = await pool.connect();
const applied = await runMigrations(client, 'migrations');
client.release();

// 다음 줄부터는 구글 토큰 주소에 가짜 구글이 답하고, 나머지 코드는 밖으로 연결하지 못한다.
installFakeGoogle();
const app = createApp({
  pool,
  env: {
    APP_URL,
    BETTER_AUTH_SECRET: readSecret(dataDir),
    GOOGLE_CLIENT_ID: 'local',
    GOOGLE_CLIENT_SECRET: 'local',
  },
});

// 구글의 계정 고르기 화면 대신. 이메일을 적으면 구글에서 돌아온 것처럼 콜백 주소로 보낸다.
app.get('/dev/login', (c) => {
  const state = c.req.query('state') ?? '';
  const email = c.req.query('email');
  const back = (result: Record<string, string>) => `/api/auth/callback/google?${new URLSearchParams({ ...result, state })}`;
  if (email) {
    // verified=0이면 구글이 확인하지 않은 이메일인 척한다(거절되는지 확인용).
    return c.redirect(back({ code: codeFor({ email, email_verified: c.req.query('verified') !== '0', name: email.split('@')[0] }) }));
  }
  return c.html(html`<!doctype html>
    <html lang="ko">
      <meta name="viewport" content="width=device-width" />
      <title>가짜 구글 로그인</title>
      <h1>가짜 구글 로그인</h1>
      <p>로컬 전용이에요. 아무 @example.com 이메일로 들어가요. 관리자는 로그인한 뒤 pnpm set-role &lt;이메일&gt; ADMIN</p>
      <form>
        <input type="hidden" name="state" value="${state}" />
        <label>이메일 <input name="email" type="email" value="${SAMPLE_EMAIL}" required autofocus /></label>
        <button>로그인</button>
      </form>
      <p><a href="${back({ error: 'access_denied' })}">취소</a></p>
    </html>`);
});

/** 로그인 버튼이 실제 구글로 가지 않게, 응답에 담긴 구글 주소를 위의 주소로 바꾼다. */
async function handle(request: Request): Promise<Response> {
  const response = await app.fetch(request);
  if (new URL(request.url).pathname !== '/api/auth/sign-in/social' || !response.ok) return response;
  const { url } = (await response.json()) as { url: string };
  const state = new URL(url).searchParams.get('state') ?? '';
  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  headers.delete('Location');
  return Response.json({ url: `/dev/login?${new URLSearchParams({ state })}` }, { headers });
}

const server = serve({ fetch: handle, hostname: '127.0.0.1', port: DEV_API_PORT }, ({ port }) => {
  console.log(`서버    http://127.0.0.1:${port}/api/health`);
  console.log(`화면    ${APP_URL} (pnpm dev:live)`);
  console.log(`DB      ${db.url} (${dbFolder(dataDir)}에 남아요)`);
  console.log(`마이그레이션  ${applied.length ? `적용: ${applied.join(', ')}` : '새로 적용할 것이 없어요'}`);
});

/** 끌 때 DB를 닫고 이름표를 치운다. 갑자기 꺼져도(SIGKILL) 다음에 켤 때 이어서 쓴다. */
let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  server.close();
  await pool.end().catch(() => {});
  await db.close().catch(() => {});
  releaseLock();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
