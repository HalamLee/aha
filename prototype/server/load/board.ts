/**
 * bootstrap의 posts·comments·hearts·scraps(LIVE-PLAN 4.3절). 담당: W2. 지금은 S0가 만든 빈 모양이다.
 * 규칙: 비로그인에게는 본문·작성자 없음, 댓글은 껍데기만. 관리자 모드 글·댓글의 authorId는 쓴 사람 본인에게만.
 */
import type { LiveComment, LiveHearts, LivePost, LiveScrap } from '../../src/live/contract.js';
import type { Queryable, Seer } from './types.js';

export interface Board {
  posts: LivePost[];
  comments: LiveComment[];
  hearts: LiveHearts;
  scraps: LiveScrap[];
}

export async function loadBoard(_db: Queryable, _seer: Seer): Promise<Board> {
  return { posts: [], comments: [], hearts: {}, scraps: [] };
}
