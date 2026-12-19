import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ClientBase } from 'pg';
import { errorCode } from '../server/errorCode.js';

/**
 * folder의 .sql 파일을 이름 순서대로 한 번씩 적용하고, 이번에 적용한 이름을 돌려준다.
 * 파일 하나가 트랜잭션 하나라 실패하면 그 파일 전체가 취소된다. 그래서 파일 안에 begin, commit을 쓰지 않는다.
 * 적용한 파일은 다시 보지 않으니 고치지 말고 새 파일을 더한다.
 */
export async function runMigrations(client: ClientBase, folder: string): Promise<string[]> {
  await step(client, '이력 표(schema_migration)', async () => {
    // 빈 DB에 두 배포가 동시에 오면 if not exists도 부딪힌다. 뒤에 온 쪽은 여기서 기다린다.
    await client.query(`select pg_advisory_xact_lock(hashtext('schema_migration'))`);
    await client.query(
      `create table if not exists schema_migration (
         name       text primary key,
         applied_at timestamptz not null default now()
       )`,
    );
  });

  const applied: string[] = [];
  for (const name of readdirSync(folder).filter((file) => file.endsWith('.sql')).sort()) {
    await step(client, name, async () => {
      // 이름을 먼저 넣는다. 두 배포가 겹쳐도 뒤에 온 쪽은 여기서 기다렸다가 건너뛴다.
      const { rowCount } = await client.query(
        'insert into schema_migration (name) values ($1) on conflict do nothing',
        [name],
      );
      if (!rowCount) return;
      await client.query(readFileSync(join(folder, name), 'utf8'));
      applied.push(name);
    });
  }
  return applied;
}

/** 트랜잭션 하나로 한다. DB의 오류 글에는 표에 있던 값이 들어 있을 수 있어 이름과 오류의 종류만 알린다. */
async function step(client: ClientBase, name: string, work: () => Promise<void>): Promise<void> {
  try {
    await client.query('begin');
    await work();
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw new Error(`${name}을 적용하지 못해 되돌렸습니다 (${errorCode(error)})`);
  }
}
