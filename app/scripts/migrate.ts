/**
 * 사용법: pnpm migrate  DATABASE_URL_UNPOOLED의 DB에 migrations/를 적용한다(참고 구현 그대로).
 * --deploy는 Vercel의 빌드 명령(vercel.json)이 붙인다. 운영(Production) 배포이면서 VITE_APP_MODE=live일 때만 적용하고,
 * 데모 배포(aha-prototype)와 미리보기 배포는 건너뛴다(LIVE-PLAN 10절 ①).
 * 실패하면 빌드가 멈춰서 새 버전은 올라가지 않고 이전 버전이 그대로 돈다.
 */
import pg from 'pg';
import { readAppMode, readEnv } from '../server/env.js';
import { errorCode } from '../server/errorCode.js';
import { runMigrations } from './runMigrations.js';

async function main(): Promise<void> {
  if (process.argv.includes('--deploy') && (process.env.VERCEL_ENV !== 'production' || readAppMode() !== 'live')) {
    console.log('실제 버전의 운영 배포가 아니라 마이그레이션을 건너뜁니다');
    return;
  }
  const { DATABASE_URL_UNPOOLED } = readEnv(['DATABASE_URL_UNPOOLED']);
  const client = new pg.Client({ connectionString: DATABASE_URL_UNPOOLED, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
  } catch (error) {
    // 연결 오류의 글에는 접속 주소가 들어 있을 수 있다.
    throw new Error(`DB에 연결하지 못했습니다 (${errorCode(error)})`);
  }
  try {
    const applied = await runMigrations(client, 'migrations');
    console.log(applied.length ? `적용: ${applied.join(', ')}` : '새로 적용할 것이 없습니다');
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
