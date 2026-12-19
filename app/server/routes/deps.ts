/** 주소 파일(routes/*.ts)이 받는 것. app.ts가 한 번 만들어 모두에게 준다. */
import type { Pool } from 'pg';
import type { Auth } from '../auth.js';

export interface RouteDeps {
  pool: Pool;
  auth: Auth;
  appUrl: string;
}
