/**
 * bootstrap의 me와 users(LIVE-PLAN 4.3절). 담당: W1. 지금은 S0가 만든 빈 모양이다.
 * 규칙: 이메일은 넣지 않는다. 미등록 보는 사람에게는 이름·isAdmin만, 매니저·강사에게는 수강생 항목 키가 아예 없게.
 */
import type { LiveUser, Me } from '../../src/live/contract.js';
import type { Queryable, Seer } from './types.js';

export async function loadMe(_db: Queryable, _seer: Seer): Promise<Me | null> {
  return null;
}

export async function loadUsers(_db: Queryable, _seer: Seer): Promise<LiveUser[]> {
  return [];
}
