/**
 * 사용법: pnpm set-role <이메일> <ADMIN|MEMBER>  로컬 DB 전용(켜져 있는 pnpm dev:server의 DB 포트에 붙는다).
 * 실제 버전은 관리자를 환경 변수로 정하지 않는다(LIVE-PLAN 2.6절 변경 상자 7번). 로컬에서 관리자로 확인할 때 쓴다.
 * 그 사람이 먼저 가짜 구글로 한 번 로그인해 회원 행이 있어야 한다. 운영 DB에는 붙지 않는다(127.0.0.1만).
 */
import pg from 'pg';
import { errorCode } from '../server/errorCode.js';

const ROLES = ['ADMIN', 'MEMBER'] as const;

async function main(): Promise<void> {
  const [email = '', role = ''] = process.argv.slice(2);
  const wanted = ROLES.find((value) => value === role.toUpperCase());
  if (!email.includes('@') || !wanted) throw new Error('사용법: pnpm set-role <이메일> <ADMIN|MEMBER>');
  const port = Number(process.env.DB_PORT || 8798);
  const client = new pg.Client({ connectionString: `postgres://postgres@127.0.0.1:${port}/postgres`, connectionTimeoutMillis: 5_000 });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(`로컬 DB(127.0.0.1:${port})에 붙지 못했어요. pnpm dev:server를 먼저 켜 주세요 (${errorCode(error)})`);
  }
  try {
    const { rowCount } = await client.query(
      `update member set role = $2 where user_id = (select id from "user" where lower(email) = lower($1))`,
      [email, wanted],
    );
    if (!rowCount) throw new Error('그 이메일의 회원이 없어요. 먼저 가짜 구글로 한 번 로그인하고 아무 화면이나 열어 주세요');
    console.log(`바꿨어요: ${email} → ${wanted}`);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
