/**
 * bootstrap의 jobs·news·sources(LIVE-PLAN 4.3절). 담당: W3. 지금은 S0가 만든 빈 모양이다.
 * 규칙: 비로그인에게 채용 없음(잠금), 목록에는 content 없음, 숨김은 ADMIN에게만.
 */
import type { LiveJob, LiveNews, LiveSource } from '../../src/live/contract.js';
import type { Queryable, Seer } from './types.js';

export interface Feeds {
  jobs: LiveJob[];
  news: LiveNews[];
  sources: LiveSource[];
}

export async function loadFeeds(_db: Queryable, _seer: Seer): Promise<Feeds> {
  return { jobs: [], news: [], sources: [] };
}
