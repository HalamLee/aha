/** 개발계의 자동 수집을 한 번에 돌린다(매일 07:00 예약과 관리자 '지금 읽기'가 같이 쓴다). 한 곳이 실패해도 다른 곳은 저장한다. */
import type { Pool } from 'pg';
import type { AutoSource } from './autoSources.js';
import { collectGeekNews } from './geeknews.js';
import { collectYozm } from './yozm.js';

export interface CollectSummary {
  received: number;
  inserted: number;
  skipped: number;
  /** 이번에 못 받고 다음 수집으로 미룬 새 글(요즘IT는 한 번에 일부만 받는다) */
  deferred: number;
  /** 읽지 못한 출처 */
  failed: AutoSource[];
}

export async function collectAll(
  pool: Pool,
  fetchImpl?: typeof fetch,
  wait?: (ms: number) => Promise<void>,
): Promise<CollectSummary> {
  const [geek, yozm] = await Promise.allSettled([collectGeekNews(pool, fetchImpl), collectYozm(pool, fetchImpl, wait)]);
  const failed: AutoSource[] = [];
  if (geek.status === 'rejected') failed.push('geeknews');
  if (yozm.status === 'rejected') failed.push('yozm');
  if (failed.length === 2) throw new Error('feed_unavailable');
  const g = geek.status === 'fulfilled' ? geek.value : { received: 0, inserted: 0, skipped: 0 };
  const y = yozm.status === 'fulfilled' ? yozm.value : { received: 0, inserted: 0, skipped: 0, deferred: 0 };
  return {
    received: g.received + y.received,
    inserted: g.inserted + y.inserted,
    skipped: g.skipped + y.skipped,
    deferred: y.deferred,
    failed,
  };
}
