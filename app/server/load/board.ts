/**
 * bootstrap의 posts·comments·hearts·scraps(LIVE-PLAN 4.3절)와, 글·댓글을 쓴 직후 돌려주는 한 건의 모양.
 * 보는 사람(seer)에 따라 거른다:
 * - 비로그인: 글은 본문·작성자 없음, 댓글은 댓글 수 계산용 껍데기(id·postId·parentId·createdAt·deletedAt)만, 스크랩 없음
 * - 로그인: 본문·댓글 전부. 스크랩은 프로필을 등록한 사람의 것만
 * - 관리자 모드(as_admin) 글·댓글의 authorId는 쓴 사람 본인에게만 채우고 나머지는 null
 * - 익명 글(anonymous)과 그 댓글의 authorId도 본인에게만. 댓글은 번호(anonNo)만 보내요
 * - 지운 글·댓글은 deletedAt만 남기고 제목·본문은 내보내지 않는다. 지운 글의 댓글은 보내지 않는다.
 */
import type {
  Category,
  DeletedBy,
  LiveComment,
  LiveHearts,
  LivePost,
  LiveScrap,
  SavedJob,
  SavedNews,
  ScrapTarget,
} from '../../src/live/contract.js';
import { isFullMember } from '../http.js';
import type { Queryable, Seer } from './types.js';

export interface Board {
  posts: LivePost[];
  comments: LiveComment[];
  hearts: LiveHearts;
  scraps: LiveScrap[];
}

interface PostRow {
  id: string;
  author_id: string | null;
  as_admin: boolean;
  anonymous: boolean;
  category: Category;
  title: string;
  body: string;
  pinned: boolean;
  created_at: Date;
  updated_at: Date | null;
  deleted_at: Date | null;
  deleted_by: DeletedBy | null;
  views: number;
  viewed: boolean;
}

interface CommentRow {
  id: string;
  post_id: string;
  parent_id: string | null;
  author_id: string | null;
  as_admin: boolean;
  anon_no: number | null;
  body: string;
  created_at: Date;
  updated_at: Date | null;
  deleted_at: Date | null;
  deleted_by: DeletedBy | null;
}

const iso = (date: Date): string => date.toISOString();

/** 글쓴이를 알려 줄지. 비로그인과 탈퇴한 사람은 null, 관리자 모드·익명으로 쓴 것은 쓴 사람 본인에게만 */
function authorOf(authorId: string | null, hidden: boolean, seer: Seer): string | null {
  if (authorId === null || seer === null) return null;
  return hidden && seer.id !== authorId ? null : authorId;
}

function toPost(row: PostRow, seer: Seer): LivePost {
  const deleted = row.deleted_at !== null;
  return {
    id: row.id,
    authorId: authorOf(row.author_id, row.as_admin || row.anonymous, seer),
    asAdmin: row.as_admin,
    ...(row.anonymous ? { anonymous: true } : {}),
    category: row.category,
    title: deleted ? '' : row.title,
    ...(seer !== null && !deleted ? { body: row.body } : {}),
    views: row.views,
    viewedByMe: row.viewed,
    pinned: row.pinned && !deleted,
    createdAt: iso(row.created_at),
    ...(row.updated_at ? { updatedAt: iso(row.updated_at) } : {}),
    ...(row.deleted_at ? { deletedAt: iso(row.deleted_at) } : {}),
    ...(row.deleted_at && row.deleted_by ? { deletedBy: row.deleted_by } : {}),
  };
}

function toComment(row: CommentRow, seer: Seer): LiveComment {
  const shell: LiveComment = {
    id: row.id,
    postId: row.post_id,
    ...(row.parent_id ? { parentId: row.parent_id } : {}),
    createdAt: iso(row.created_at),
    ...(row.deleted_at ? { deletedAt: iso(row.deleted_at) } : {}),
  };
  if (seer === null) return shell;
  return {
    ...shell,
    authorId: authorOf(row.author_id, row.as_admin || row.anon_no !== null, seer),
    asAdmin: row.as_admin,
    ...(row.anon_no !== null ? { anonNo: row.anon_no } : {}),
    ...(row.deleted_at ? {} : { body: row.body }),
    ...(row.updated_at ? { updatedAt: iso(row.updated_at) } : {}),
    ...(row.deleted_at && row.deleted_by ? { deletedBy: row.deleted_by } : {}),
  };
}

const POST_SQL = `
  select p.id, p.author_id, p.as_admin, p.anonymous, p.category, p.title, p.body, p.pinned,
         p.created_at, p.updated_at, p.deleted_at, p.deleted_by,
         (select count(*)::int from post_view v where v.post_id = p.id) as views,
         exists (select 1 from post_view v where v.post_id = p.id and v.user_id = $1::text) as viewed
  from post p
  where ($2::uuid is null or p.id = $2::uuid)
  order by p.created_at desc, p.id`;

const COMMENT_SQL = `
  select c.id, c.post_id, c.parent_id, c.author_id, c.as_admin, c.anon_no, c.body,
         c.created_at, c.updated_at, c.deleted_at, c.deleted_by
  from comment c join post p on p.id = c.post_id
  where ($1::uuid is null and p.deleted_at is null) or c.id = $1::uuid
  order by c.created_at, c.id`;

/** 글 한 건. 없으면 null */
export async function loadPost(db: Queryable, seer: Seer, id: string): Promise<LivePost | null> {
  const { rows } = await db.query<PostRow>(POST_SQL, [seer?.id ?? null, id]);
  return rows[0] ? toPost(rows[0], seer) : null;
}

/** 댓글 한 건. 없으면 null */
export async function loadComment(db: Queryable, seer: Seer, id: string): Promise<LiveComment | null> {
  const { rows } = await db.query<CommentRow>(COMMENT_SQL, [id]);
  return rows[0] ? toComment(rows[0], seer) : null;
}

async function loadHearts(db: Queryable, seer: Seer, visible: Set<string>): Promise<LiveHearts> {
  const { rows } = await db.query<{ target_type: 'post' | 'comment'; target_id: string; count: number; mine: boolean }>(
    `select target_type, target_id, count(*)::int as count, coalesce(bool_or(user_id = $1::text), false) as mine
     from heart group by target_type, target_id`,
    [seer?.id ?? null],
  );
  const hearts: LiveHearts = {};
  for (const row of rows) {
    const key = `${row.target_type}:${row.target_id}`;
    if (visible.has(key)) hearts[key] = { count: row.count, mine: row.mine };
  }
  return hearts;
}

/** 내 스크랩. 프로필을 등록하고 가입 승인된 사람만 갖는다(4.3절 표). */
async function loadScraps(db: Queryable, seer: Seer): Promise<LiveScrap[]> {
  if (seer === null || !isFullMember(seer)) return [];
  const { rows } = await db.query<{
    target_type: ScrapTarget;
    target_id: string;
    created_at: Date;
    saved: SavedJob | SavedNews | null;
  }>('select target_type, target_id, created_at, saved from scrap where user_id = $1 order by created_at desc', [seer.id]);
  return rows.map((row) => ({
    type: row.target_type,
    targetId: row.target_id,
    at: iso(row.created_at),
    ...(row.saved ? { saved: row.saved } : {}),
  }));
}

export async function loadBoard(db: Queryable, seer: Seer): Promise<Board> {
  const posts = (await db.query<PostRow>(POST_SQL, [seer?.id ?? null, null])).rows.map((row) => toPost(row, seer));
  const comments = (await db.query<CommentRow>(COMMENT_SQL, [null])).rows.map((row) => toComment(row, seer));

  // 좋아요는 화면에 나가는 글·댓글(지우지 않은 것)의 것만 보낸다.
  const visible = new Set<string>([
    ...posts.filter((post) => !post.deletedAt).map((post) => `post:${post.id}`),
    ...comments.filter((comment) => !comment.deletedAt).map((comment) => `comment:${comment.id}`),
  ]);
  return { posts, comments, hearts: await loadHearts(db, seer, visible), scraps: await loadScraps(db, seer) };
}
