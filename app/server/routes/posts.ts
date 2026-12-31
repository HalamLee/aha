/**
 * 게시글: POST /posts, PUT·DELETE /posts/:id, PATCH /posts/:id/pin, POST /posts/:id/view(LIVE-PLAN 4.2절). 담당: W2.
 * 규칙: 공지(notice)는 관리자 모드(asAdmin)의 ADMIN만, 고정(pinned)은 공지만, 수정은 본인(관리자 모드 글은 ADMIN),
 * 익명(anon)·문의/건의(ask) 새 글은 익명이고, 이 둘은 다른 카테고리와 서로 바꿀 수 없다(AHA-76).
 * 삭제는 본인 + ADMIN(관리자 모드 글은 지금 ADMIN만). 본문은 sanitize.ts로 정리한 뒤 태그를 뺀 글자 수를 센다.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { isAnonCategory } from '../../src/lib/anon.js';
import { cleanText, hasHiddenChar } from '../../src/lib/textRules.js';
import { BODY_HTML_LIMIT } from '../../src/lib/richtextRules.js';
import { askMessage, notifyLater, type AskPost } from '../alerts.js';
import { createCsLater, csIssue } from '../jira.js';
import { needConsent, needProfile, viewerOf } from '../guards.js';
import { badBody, fail, readBody, type AppEnv } from '../http.js';
import { loadPost } from '../load/board.js';
import { cleanBody } from '../sanitize.js';
import { inTransaction } from '../transaction.js';
import type { RouteDeps } from './deps.js';

export const BODY_MAX_CHARS = 10000;
const WRITE_LIMIT_PER_HOUR = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 주소의 :id가 uuid 모양인지. 아니면 DB가 오류를 내므로 미리 없는 글로 다룬다. */
export const isId = (id: string): boolean => UUID.test(id);

export type Parsed<T> = { ok: true; data: T } | { ok: false; response: Response };

/** 본문을 JSON으로 읽어 zod로 검사한다. 틀리면 400 bad_request(field에 첫 번째 틀린 칸). */
export async function parseBody<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<Parsed<z.infer<S>>> {
  const raw = await readBody(c);
  if (raw === null) return { ok: false, response: badBody(c) };
  const result = schema.safeParse(raw);
  if (result.success) return { ok: true, data: result.data };
  const field = result.error.issues[0]?.path[0];
  return {
    ok: false,
    response: fail(c, 400, 'bad_request', 'invalid input', typeof field === 'string' ? { field } : {}),
  };
}

const title = z
  .string()
  // 붙여 넣을 때 섞이는 해가 없는 숨은 글자는 조용히 지운다. ZWJ·U+FE0F만이면 빈 제목이다(SECURITY-REVIEW 재검증 2)
  .overwrite(cleanText)
  .min(2)
  .max(100)
  .refine((text) => !/[\r\n]/.test(text))
  // 글자 방향 뒤집기·폭 없는 글자로 다른 제목인 척하지 못하게(SECURITY-REVIEW L4)
  .refine((text) => !hasHiddenChar(text));

const postInput = z.object({
  category: z.enum(['free', 'meetup', 'info', 'promo', 'anon', 'ask', 'notice']),
  title,
  body: z.string(),
  asAdmin: z.boolean().optional(),
  pinned: z.boolean().optional(),
});

/** 수정에서는 asAdmin을 받지 않는다(만들 때만 정해진다). 보내도 zod가 버린다. */
const postEdit = postInput.omit({ asAdmin: true });

type BodyCheck = { ok: true; html: string; length: number } | { ok: false; response: Response };

/** 본문을 정리하고 태그를 뺀 글자 수가 1~10,000자인지 본다. */
function checkBody(c: Context<AppEnv>, raw: string): BodyCheck {
  const htmlTooLong = () => fail(c, 400, 'bad_request', `body HTML must be at most ${BODY_HTML_LIMIT} characters`, { field: 'body' });
  if (raw.length > BODY_HTML_LIMIT) return { ok: false, response: htmlTooLong() };
  const { html, length, tableError, calloutError } = cleanBody(raw);
  const structureError = tableError ?? calloutError;
  if (structureError) return { ok: false, response: fail(c, 400, 'bad_request', structureError, { field: 'body' }) };
  if (html.length > BODY_HTML_LIMIT) return { ok: false, response: htmlTooLong() };
  if (length < 1 || length > BODY_MAX_CHARS) {
    return { ok: false, response: fail(c, 400, 'bad_request', `body must be 1-${BODY_MAX_CHARS} characters`, { field: 'body' }) };
  }
  return { ok: true, html, length };
}

export function postRoutes({ pool, appUrl, slack, jira, stage }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post('/posts', needProfile, async (c) => {
    const viewer = viewerOf(c);
    const input = await parseBody(c, postInput);
    if (!input.ok) return input.response;
    const { category, title, asAdmin = false, pinned = false } = input.data;

    if (asAdmin && viewer.role !== 'ADMIN') return fail(c, 403, 'forbidden', 'admin mode is for admins only');
    if (category === 'notice' && !asAdmin) return fail(c, 403, 'forbidden', 'notices are written in admin mode');
    if (pinned && category !== 'notice') return fail(c, 400, 'bad_request', 'only notices can be pinned', { field: 'pinned' });
    const body = checkBody(c, input.data.body);
    if (!body.ok) return body.response;

    const result = await inTransaction(pool, async (db) => {
      // 같은 사람이 동시에 보낸 요청(두 번 누름)을 차례로 처리한다.
      await db.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`post:${viewer.id}`]);
      // 10초 안에 같은 제목·본문을 다시 보내면 새로 만들지 않고 앞의 것을 돌려준다.
      const same = await db.query<{ id: string }>(
        `select id from post
         where author_id = $1 and title = $2 and body = $3 and deleted_at is null and created_at > now() - interval '10 seconds'
         order by created_at desc limit 1`,
        [viewer.id, title, body.html],
      );
      if (same.rows[0]) return { id: same.rows[0].id, created: false };
      const recent = await db.query<{ count: number }>(
        `select count(*)::int as count from post where author_id = $1 and created_at > now() - interval '1 hour'`,
        [viewer.id],
      );
      if ((recent.rows[0]?.count ?? 0) >= WRITE_LIMIT_PER_HOUR) return null;
      const made = await db.query<{ id: string }>(
        `insert into post (author_id, as_admin, category, title, body, body_len, pinned, anonymous)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [viewer.id, asAdmin, category, title, body.html, body.length, pinned, isAnonCategory(category)],
      );
      return { id: made.rows[0]!.id, created: true };
    });
    if (result === null) return fail(c, 429, 'too_many', 'too many posts, try again later');
    // 문의/건의 새 글은 운영진 Slack 채널에 알리고 Jira CS 이슈로도 만든다. 응답 뒤에 보내서 둘이 느리거나 실패해도 글 등록은 그대로 성공한다.
    if (result.created && category === 'ask') {
      const { id } = result;
      // 화면과 같은 이름: 관리자 모드 글은 "관리자", 아니면 "익명"(AHA-76). 작성자 정보는 Slack·Jira로 보내지 않는다.
      const askPost = async (): Promise<AskPost> => ({ id, title, body: body.html, authorName: asAdmin ? '관리자' : '익명' });
      notifyLater(slack, 'ask', async () => askMessage(stage, appUrl, await askPost()));
      createCsLater(jira, 'ask', async () => csIssue(stage, appUrl, await askPost()));
    }
    return c.json({ post: await loadPost(pool, viewer, result.id) });
  });

  app.put('/posts/:id', needProfile, async (c) => {
    const viewer = viewerOf(c);
    const id = c.req.param('id');
    if (!isId(id)) return fail(c, 404, 'not_found', 'post not found');
    const input = await parseBody(c, postEdit);
    if (!input.ok) return input.response;
    const { category, title, pinned } = input.data;
    const body = checkBody(c, input.data.body);
    if (!body.ok) return body.response;
    if (pinned && category !== 'notice') return fail(c, 400, 'bad_request', 'only notices can be pinned', { field: 'pinned' });

    const outcome = await inTransaction(pool, async (db) => {
      const found = await db.query<{ author_id: string | null; as_admin: boolean; deleted_at: Date | null; pinned: boolean; category: string }>(
        'select author_id, as_admin, deleted_at, pinned, category from post where id = $1 for update',
        [id],
      );
      const post = found.rows[0];
      if (!post) return 'not_found' as const;
      if (post.deleted_at) return 'deleted' as const;
      const allowed = post.as_admin ? viewer.role === 'ADMIN' : post.author_id === viewer.id;
      // 공지는 관리자 모드로 쓴 글만 될 수 있다(DB 제약과 같은 규칙).
      if (!allowed || (category === 'notice' && !post.as_admin)) return 'forbidden' as const;
      // 공지는 다른 카테고리로, 일반 글은 공지로 바꿀 수 없다(2.6절 변경 상자 10번 ⑧).
      if ((category === 'notice') !== (post.category === 'notice')) return 'notice_locked' as const;
      // 익명이 풀리거나 생기지 않게, 익명·문의/건의는 카테고리를 바꿀 수 없다.
      if (category !== post.category && (isAnonCategory(category) || isAnonCategory(post.category))) return 'category_locked' as const;
      // 고정을 보내지 않았으면 공지로 남는 동안 지금 값을 유지하고, 공지가 아니게 되면 푼다.
      const nextPinned = category === 'notice' ? (pinned ?? post.pinned) : false;
      await db.query(
        `update post set category = $2, title = $3, body = $4, body_len = $5, pinned = $6, updated_at = now() where id = $1`,
        [id, category, title, body.html, body.length, nextPinned],
      );
      return 'ok' as const;
    });
    if (outcome === 'not_found') return fail(c, 404, 'not_found', 'post not found');
    if (outcome === 'deleted') return fail(c, 410, 'deleted', 'post was deleted');
    if (outcome === 'forbidden') return fail(c, 403, 'forbidden', 'you cannot edit this post');
    if (outcome === 'notice_locked') return fail(c, 400, 'bad_request', 'notices cannot change category', { field: 'category' });
    if (outcome === 'category_locked') return fail(c, 400, 'bad_request', 'this category cannot be changed', { field: 'category' });
    return c.json({ post: await loadPost(pool, viewer, id) });
  });

  app.delete('/posts/:id', needProfile, async (c) => {
    const viewer = viewerOf(c);
    const id = c.req.param('id');
    if (!isId(id)) return fail(c, 404, 'not_found', 'post not found');
    const found = await pool.query<{ author_id: string | null; as_admin: boolean; deleted_at: Date | null }>(
      'select author_id, as_admin, deleted_at from post where id = $1',
      [id],
    );
    const post = found.rows[0];
    if (!post) return fail(c, 404, 'not_found', 'post not found');
    if (post.deleted_at) return fail(c, 410, 'deleted', 'post was deleted');
    const isAuthor = post.author_id === viewer.id;
    // 관리자 모드 글은 지금 ADMIN인 사람만 지운다. 관리자에서 내려간 사람은 예전에 쓴 공지도 못 지운다(SECURITY-REVIEW L6).
    const allowed = post.as_admin ? viewer.role === 'ADMIN' : isAuthor || viewer.role === 'ADMIN';
    if (!allowed) return fail(c, 403, 'forbidden', 'you cannot delete this post');
    await pool.query(
      `update post set deleted_at = now(), deleted_by = $2, pinned = false where id = $1 and deleted_at is null`,
      [id, isAuthor ? 'author' : 'admin'],
    );
    return c.body(null, 204);
  });

  // 공지 고정만 바꾸기(관리자 화면 공지 목록의 [고정 켜기/끄기]). ADMIN만, 공지만. updated_at은 그대로라 '(수정됨)'이 붙지 않는다.
  app.patch('/posts/:id/pin', needProfile, async (c) => {
    const viewer = viewerOf(c);
    const id = c.req.param('id');
    if (!isId(id)) return fail(c, 404, 'not_found', 'post not found');
    const input = await parseBody(c, z.strictObject({ pinned: z.boolean() }));
    if (!input.ok) return input.response;
    if (viewer.role !== 'ADMIN') return fail(c, 403, 'forbidden', 'only admins can pin notices');
    const found = await pool.query<{ category: string; deleted_at: Date | null }>('select category, deleted_at from post where id = $1', [id]);
    const post = found.rows[0];
    if (!post) return fail(c, 404, 'not_found', 'post not found');
    if (post.deleted_at) return fail(c, 410, 'deleted', 'post was deleted');
    if (post.category !== 'notice') return fail(c, 400, 'bad_request', 'only notices can be pinned', { field: 'pinned' });
    await pool.query('update post set pinned = $2 where id = $1', [id, input.data.pinned]);
    return c.json({ post: await loadPost(pool, viewer, id) });
  });

  // 조회수(BOARD-03): 사람마다 한 번, 작성자는 세지 않는다. 프로필을 등록하지 않은 로그인 회원도 센다.
  app.post('/posts/:id/view', needConsent, async (c) => {
    const viewer = viewerOf(c);
    const id = c.req.param('id');
    if (!isId(id)) return fail(c, 404, 'not_found', 'post not found');
    const found = await pool.query<{ deleted_at: Date | null }>('select deleted_at from post where id = $1', [id]);
    const post = found.rows[0];
    if (!post) return fail(c, 404, 'not_found', 'post not found');
    if (post.deleted_at) return fail(c, 410, 'deleted', 'post was deleted');
    await pool.query(
      `insert into post_view (post_id, user_id)
       select id, $2 from post where id = $1 and author_id is distinct from $2
       on conflict do nothing`,
      [id, viewer.id],
    );
    const counted = await pool.query<{ views: number }>('select count(*)::int as views from post_view where post_id = $1', [id]);
    return c.json({ views: counted.rows[0]!.views });
  });

  return app;
}
