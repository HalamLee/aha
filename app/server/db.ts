import { attachDatabasePool } from '@vercel/functions';
import pg from 'pg';
import { errorCode } from './errorCode.js';

export function createPool(connectionString: string, options: pg.PoolConfig = {}): pg.Pool {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 10_000, ...options });
  // 쉬던 연결이 끊기면 error가 온다. 듣는 곳이 없으면 서버 전체가 멈춘다.
  pool.on('error', (error) => console.error(`db connection lost ${errorCode(error)}`));
  // 함수가 잠들기 전에 쉬는 연결을 닫게 한다. Vercel 밖에서는 아무 일도 하지 않는다.
  attachDatabasePool(pool);
  return pool;
}
