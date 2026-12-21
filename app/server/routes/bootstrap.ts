/** GET /api/bootstrap(공개, 로그인하면 더 많이). 화면이 쓰는 데이터를 한 번에(LIVE-PLAN 4.3절). 조립만 하고 거르는 일은 load/가 한다. */
import { Hono } from 'hono';
import type { BootstrapResponse } from '../../src/live/contract.js';
import type { AppEnv } from '../http.js';
import { loadBoard } from '../load/board.js';
import { loadFeeds } from '../load/feeds.js';
import { loadMe, loadUsers } from '../load/members.js';
import type { RouteDeps } from './deps.js';

export function bootstrapRoutes({ pool }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get('/bootstrap', async (c) => {
    const seer = c.get('viewer');
    const timing = c.get('timing');
    const me = await loadMe(pool, seer);
    timing.mark('me');
    // 가입 동의 전 계정은 me만 받고, 나머지는 비로그인과 같다(SECURITY-REVIEW L1). 화면은 어차피 가입 동의 화면만 보여 준다.
    const visible = seer?.consented ? seer : null;
    const users = await loadUsers(pool, visible);
    timing.mark('users');
    const board = await loadBoard(pool, visible);
    timing.mark('board');
    const feeds = await loadFeeds(pool, visible);
    timing.mark('feeds');
    const body: BootstrapResponse = { me, db: { users, ...board, ...feeds } };
    return c.json(body);
  });
  return app;
}
