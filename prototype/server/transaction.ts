import type { Pool, PoolClient } from 'pg';

/** work 안의 조회와 저장을 모두 되게 하거나 모두 안 되게 한다. work는 받은 client만 써야 한다. */
export async function inTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
