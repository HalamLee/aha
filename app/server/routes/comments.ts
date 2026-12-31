/**
 * 댓글: POST /posts/:id/comments, PUT·DELETE /comments/:id(LIVE-PLAN 4.2절). 담당: W2.
 * 답글은 한 단계만이라 답글의 답글은 부모 댓글에 붙인다. 관리자로 쓴 댓글(asAdmin)은 ADMIN만 쓰고, 수정·삭제는 지금 ADMIN인 사람끼리다(일반 댓글 삭제는 쓴 사람 + ADMIN).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { cleanText, hasHiddenChar } from '../../src/lib/textRules.js';
import { needProfile, viewerOf } from '../guards.js';
import { fail, type AppEnv } from '../http.js';
import { loadComment } from '../load/board.js';
import { inTransaction } from '../transaction.js';
import type { RouteDeps } from './deps.js';
import { isId, parseBody } from './posts.js';

const WRITE_LIMIT_PER_HOUR = 60;

// 줄바꿈은 되고, 글자 방향 뒤집기 같은 숨은 글자는 안 된다(SECURITY-REVIEW L4).
// 폭 없는 빈칸처럼 해가 없는 글자는 조용히 지우고, ZWJ·U+FE0F만 남으면 빈 댓글이다(재검증 2).
const commentBody = z.string().overwrite(cleanText).min(1).max(1000).refine((text) => !hasHiddenChar(text));
const commentInput = z.object({ body: commentBody, parentId: z.guid().optional(), asAdmin: z.boolean().optional() });
const commentEdit = z.object({ body: commentBody });

interface ParentRow {
  id: string;
  post_id: string;
  parent_id: string | null;
  deleted_at: Date | null;
}

export function commentRoutes({ pool }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post('/posts/:id/comments', needProfile, async (c) => {
    const viewer = viewerOf(c);
    const postId = c.req.param('id');
    if (!isId(postId)) return fail(c, 404, 'not_found', 'post not found');
    const input = await parseBody(c, commentInput);
    if (!input.ok) return input.response;
    const { body, parentId, asAdmin = false } = input.data;
    if (asAdmin && viewer.role !== 'ADMIN') return fail(c, 403, 'forbidden', 'admin mode is for admins only');

    const result = await inTransaction(pool, async (db) => {
      await db.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`comment:${viewer.id}`]);
      const post = (
        await db.query<{ deleted_at: Date | null; anonymous: boolean; author_id: string | null; as_admin: boolean }>(
          'select deleted_at, anonymous, author_id, as_admin from post where id = $1',
          [postId],
        )
      ).rows[0];
      if (!post) return { error: 'post_not_found' as const };
      if (post.deleted_at) return { error: 'post_deleted' as const };

      // 답글의 답글은 부모(최상위) 댓글에 붙인다. 답하려는 댓글이나 그 부모가 지워졌으면 거절한다.
      let topId: string | null = null;
      if (parentId) {
        const target = (
          await db.query<ParentRow>('select id, post_id, parent_id, deleted_at from comment where id = $1 and post_id = $2', [parentId, postId])
        ).rows[0];
        if (!target) return { error: 'parent_not_found' as const };
        const top = target.parent_id
          ? (await db.query<ParentRow>('select id, post_id, parent_id, deleted_at from comment where id = $1', [target.parent_id])).rows[0]
          : target;
        if (target.deleted_at || !top || top.deleted_at) return { error: 'parent_deleted' as const };
        topId = top.id;
      }

      // 10초 안에 같은 댓글을 다시 보내면 새로 만들지 않고 앞의 것을 돌려준다.
      const same = await db.query<{ id: string }>(
        `select id from comment
         where author_id = $1 and post_id = $2 and parent_id is not distinct from $3::uuid and body = $4
           and as_admin = $5 and deleted_at is null and created_at > now() - interval '10 seconds'
         order by created_at desc limit 1`,
        [viewer.id, postId, topId, body, asAdmin],
      );
      if (same.rows[0]) return { id: same.rows[0].id };
      const recent = await db.query<{ count: number }>(
        `select count(*)::int as count from comment where author_id = $1 and created_at > now() - interval '1 hour'`,
        [viewer.id],
      );
      if ((recent.rows[0]?.count ?? 0) >= WRITE_LIMIT_PER_HOUR) return { error: 'too_many' as const };
      // 익명 글의 댓글 번호: 글쓴이는 0, 나머지는 처음 댓글 단 순서대로 1부터. 같은 사람은 같은 번호. 관리자 댓글은 번호 없음.
      let anonNo: number | null = null;
      if (post.anonymous && !asAdmin) {
        if (!post.as_admin && post.author_id === viewer.id) anonNo = 0;
        else {
          // 여러 사람이 동시에 달아도 번호가 겹치지 않게 글 단위로 차례를 세운다.
          await db.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`anon:${postId}`]);
          const numbered = await db.query<{ no: number }>(
            `select coalesce(
               (select anon_no from comment where post_id = $1 and author_id = $2 and anon_no > 0 limit 1),
               (select coalesce(max(anon_no), 0) + 1 from comment where post_id = $1)
             )::int as no`,
            [postId, viewer.id],
          );
          anonNo = numbered.rows[0]!.no;
        }
      }
      const made = await db.query<{ id: string }>(
        `insert into comment (post_id, parent_id, author_id, as_admin, body, anon_no) values ($1, $2, $3, $4, $5, $6) returning id`,
        [postId, topId, viewer.id, asAdmin, body, anonNo],
      );
      return { id: made.rows[0]!.id };
    });

    if ('error' in result) {
      switch (result.error) {
        case 'post_not_found':
          return fail(c, 404, 'not_found', 'post not found');
        case 'post_deleted':
          return fail(c, 410, 'deleted', 'post was deleted');
        case 'parent_not_found':
          return fail(c, 404, 'not_found', 'parent comment not found');
        case 'parent_deleted':
          return fail(c, 409, 'parent_deleted', 'parent comment was deleted');
        case 'too_many':
          return fail(c, 429, 'too_many', 'too many comments, try again later');
      }
    }
    return c.json({ comment: await loadComment(pool, viewer, result.id) });
  });

  app.put('/comments/:id', needProfile, async (c) => {
    const viewer = viewerOf(c);
    const id = c.req.param('id');
    if (!isId(id)) return fail(c, 404, 'not_found', 'comment not found');
    const input = await parseBody(c, commentEdit);
    if (!input.ok) return input.response;

    const found = await pool.query<{ author_id: string | null; as_admin: boolean; deleted_at: Date | null; post_deleted: Date | null }>(
      `select c.author_id, c.as_admin, c.deleted_at, p.deleted_at as post_deleted
       from comment c join post p on p.id = c.post_id where c.id = $1`,
      [id],
    );
    const comment = found.rows[0];
    if (!comment) return fail(c, 404, 'not_found', 'comment not found');
    if (comment.deleted_at || comment.post_deleted) return fail(c, 410, 'deleted', 'comment was deleted');
    const allowed = comment.as_admin ? viewer.role === 'ADMIN' : comment.author_id === viewer.id;
    if (!allowed) return fail(c, 403, 'forbidden', 'you cannot edit this comment');
    await pool.query('update comment set body = $2, updated_at = now() where id = $1 and deleted_at is null', [id, input.data.body]);
    return c.json({ comment: await loadComment(pool, viewer, id) });
  });

  app.delete('/comments/:id', needProfile, async (c) => {
    const viewer = viewerOf(c);
    const id = c.req.param('id');
    if (!isId(id)) return fail(c, 404, 'not_found', 'comment not found');
    const found = await pool.query<{ author_id: string | null; as_admin: boolean; deleted_at: Date | null }>(
      'select author_id, as_admin, deleted_at from comment where id = $1',
      [id],
    );
    const comment = found.rows[0];
    if (!comment) return fail(c, 404, 'not_found', 'comment not found');
    if (comment.deleted_at) return fail(c, 410, 'deleted', 'comment was deleted');
    const isAuthor = comment.author_id === viewer.id;
    // 관리자로 쓴 댓글은 지금 ADMIN인 사람만 지운다(SECURITY-REVIEW L6).
    const allowed = comment.as_admin ? viewer.role === 'ADMIN' : isAuthor || viewer.role === 'ADMIN';
    if (!allowed) return fail(c, 403, 'forbidden', 'you cannot delete this comment');
    await pool.query('update comment set deleted_at = now(), deleted_by = $2 where id = $1 and deleted_at is null', [
      id,
      isAuthor ? 'author' : 'admin',
    ]);
    return c.body(null, 204);
  });

  return app;
}
