/** 로컬 개발과 테스트에서 Neon 대신 쓰는 PostgreSQL(PGlite). 폴더를 주면 거기에 남기고, 주지 않으면 메모리에만 있어 끄면 사라진다. */
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { PoolConfig } from 'pg';

export interface LocalDb {
  url: string;
  close: () => Promise<void>;
}

/**
 * 이 DB에 연결할 때 쓰는 설정. PGlite는 안에서 연결이 하나라, 여러 연결이 동시에 조회하면 서로의 결과가 섞인다.
 * 그래서 동시에 온 요청은 차례로 처리된다. 실제 동시 처리는 TEST_DATABASE_URL로 확인한다(tests/server/helpers.ts).
 */
export const LOCAL_POOL: PoolConfig = { max: 1 };

/** port가 0이면 비어 있는 포트를 쓴다. dataDir이 있으면 그 폴더에 DB를 남기고, 갑자기 꺼졌어도 다시 열면 이어 쓴다. */
export async function openLocalDb(port: number, dataDir?: string): Promise<LocalDb> {
  const db = await PGlite.create(dataDir);
  const server = new PGLiteSocketServer({ db, port, maxConnections: 20 });
  await server.start();
  return {
    url: `postgres://postgres@${server.getServerConn()}/postgres`,
    close: async () => {
      await server.stop();
      await db.close();
    },
  };
}
