/** 댓글·답글 주소(W2): 한 단계 답글, 관리자로 쓴 댓글(asAdmin), 권한, 중복·횟수 제한, 응답 거르기 (LIVE-PLAN 4.2·2.5·8.2절) */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { LiveComment, LivePost } from '../../src/live/contract.js';
import { loadBoard } from '../../server/load/board.js';
import { emptyTables, errorOf, openApp, openTestDb } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
let world: ReturnType<typeof openApp>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
  world = openApp(pool);
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

type Member = { cookie: string; id: string };
const seer = (id: string, role: 'MEMBER' | 'ADMIN' = 'MEMBER') => ({ id, role, type: 'STUDENT' as const, consented: true, hasProfile: true, approval: 'approved' as const });

async function newPost(who: Member, extra: Record<string, unknown> = {}): Promise<LivePost> {
  const response = await world.call('/api/posts', {
    method: 'POST',
    cookie: who.cookie,
    body: { category: 'free', title: '댓글을 받을 글이에요', body: '<p>본문</p>', ...extra },
  });
  return ((await response.json()) as { post: LivePost }).post;
}

const comment = (who: Member | undefined, postId: string, body: unknown) =>
  world.call(`/api/posts/${postId}/comments`, { method: 'POST', cookie: who?.cookie, body });
const commentOf = async (response: Response) => ((await response.json()) as { comment: LiveComment }).comment;
const row = async (id: string) =>
  (await pool.query('select * from comment where id = $1', [id])).rows[0] as Record<string, unknown> | undefined;

describe('댓글 쓰기', () => {
  it('비로그인 401, 동의 전 403 needs_consent, 프로필 미등록 403 needs_profile', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    expect((await comment(undefined, made.id, { body: '댓글' })).status).toBe(401);
    const early = await world.join('early@example.com', { consented: false, profile: false });
    expect(await errorOf(await comment(early, made.id, { body: '댓글' }))).toBe('needs_consent');
    const bare = await world.join('bare@example.com', { profile: false });
    expect(await errorOf(await comment(bare, made.id, { body: '댓글' }))).toBe('needs_profile');
  });

  it('등록한 회원(매니저·강사 포함)은 쓸 수 있고 작성자는 세션의 사람이다', async () => {
    const author = await world.join('author@example.com');
    const teacher = await world.join('teacher@example.com', { type: 'INSTRUCTOR' });
    const made = await newPost(author);
    const created = await commentOf(await comment(teacher, made.id, { body: ' 좋은 글이에요 ', authorId: author.id }));
    expect(created).toMatchObject({ postId: made.id, authorId: teacher.id, asAdmin: false, body: '좋은 글이에요' });
    expect(created.parentId).toBeUndefined();
  });

  it.each([
    ['빈 댓글', { body: '' }],
    ['공백만', { body: '   ' }],
    ['1,001자', { body: '가'.repeat(1001) }],
    ['본문 없음', {}],
    ['parentId가 uuid가 아님', { body: '댓글', parentId: 'abc' }],
  ])('%s는 400 bad_request다', async (_name, input) => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    expect((await comment(author, made.id, input)).status).toBe(400);
  });

  it('1,000자는 통과한다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    expect((await comment(author, made.id, { body: '가'.repeat(1000) })).status).toBe(200);
  });

  it('없는 글·uuid가 아닌 글 주소는 404, 지운 글은 410이다', async () => {
    const author = await world.join('author@example.com');
    expect((await comment(author, '3f2504e0-4f89-41d3-9a0c-0305e82c3301', { body: '댓글' })).status).toBe(404);
    expect((await comment(author, 'nope', { body: '댓글' })).status).toBe(404);
    const made = await newPost(author);
    await world.call(`/api/posts/${made.id}`, { method: 'DELETE', cookie: author.cookie });
    expect((await comment(author, made.id, { body: '댓글' })).status).toBe(410);
  });
});

describe('답글(한 단계)', () => {
  it('답글의 답글은 최상위 부모 댓글에 붙는다', async () => {
    const author = await world.join('author@example.com');
    const other = await world.join('other@example.com');
    const made = await newPost(author);
    const top = await commentOf(await comment(other, made.id, { body: '최상위 댓글' }));
    const reply = await commentOf(await comment(author, made.id, { body: '답글', parentId: top.id }));
    expect(reply.parentId).toBe(top.id);
    const nested = await commentOf(await comment(other, made.id, { body: '답글의 답글', parentId: reply.id }));
    expect(nested.parentId).toBe(top.id);
    expect((await pool.query('select 1 from comment where parent_id = $1', [top.id])).rowCount).toBe(2);
  });

  it('지운 댓글에 답글을 달면 409 parent_deleted다(답글의 답글에서 최상위가 지워진 경우도)', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    const top = await commentOf(await comment(author, made.id, { body: '최상위 댓글' }));
    const reply = await commentOf(await comment(author, made.id, { body: '답글', parentId: top.id }));

    await world.call(`/api/comments/${reply.id}`, { method: 'DELETE', cookie: author.cookie });
    expect(await errorOf(await comment(author, made.id, { body: '지운 답글에 답', parentId: reply.id }))).toBe('parent_deleted');

    const second = await commentOf(await comment(author, made.id, { body: '두 번째 답글', parentId: top.id }));
    await world.call(`/api/comments/${top.id}`, { method: 'DELETE', cookie: author.cookie });
    const response = await comment(author, made.id, { body: '지운 부모 아래', parentId: second.id });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe('parent_deleted');
    expect(await errorOf(await comment(author, made.id, { body: '지운 댓글에 직접', parentId: top.id }))).toBe('parent_deleted');
  });

  it('다른 글의 댓글을 부모로 줄 수 없다(404)', async () => {
    const author = await world.join('author@example.com');
    const one = await newPost(author);
    const two = await newPost(author, { title: '다른 글이에요' });
    const top = await commentOf(await comment(author, one.id, { body: '한 글의 댓글' }));
    expect((await comment(author, two.id, { body: '엉뚱한 부모', parentId: top.id })).status).toBe(404);
  });
});

describe('관리자로 쓴 댓글(asAdmin)', () => {
  it('일반 회원의 asAdmin: true는 403이고 저장되지 않는다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    const response = await comment(author, made.id, { body: '관리자인 척', asAdmin: true });
    expect(response.status).toBe(403);
    expect(await errorOf(response)).toBe('forbidden');
    expect((await pool.query('select 1 from comment')).rowCount).toBe(0);
  });

  it('ADMIN은 내 이름과 관리자 중 고를 수 있고, 관리자로 쓴 댓글도 쓴 ADMIN의 id를 DB에 남긴다', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    const named = await commentOf(await comment(admin, made.id, { body: '내 이름으로' }));
    const official = await commentOf(await comment(admin, made.id, { body: '관리자로', asAdmin: true }));
    expect(named.asAdmin).toBe(false);
    expect(official).toMatchObject({ asAdmin: true, authorId: admin.id }); // 쓴 사람 본인에게는 자기 id
    expect(await row(official.id)).toMatchObject({ author_id: admin.id, as_admin: true });
  });

  it('수정은 ADMIN끼리(쓴 사람 + 다른 ADMIN), 일반 회원은 403. 삭제는 쓴 사람 + ADMIN이다', async () => {
    const writer = await world.join('writer@example.com', { role: 'ADMIN' });
    const second = await world.join('second@example.com', { role: 'ADMIN' });
    const member = await world.join('member@example.com');
    const made = await newPost(member);
    const official = await commentOf(await comment(writer, made.id, { body: '관리자 안내', asAdmin: true }));
    const edit = (who: Member, body: string) => world.call(`/api/comments/${official.id}`, { method: 'PUT', cookie: who.cookie, body: { body } });

    expect((await edit(member, '고치기')).status).toBe(403);
    const edited = await commentOf(await edit(second, '다른 관리자가 고침'));
    expect(edited).toMatchObject({ body: '다른 관리자가 고침', asAdmin: true });
    expect(await row(official.id)).toMatchObject({ author_id: writer.id });
    expect((await world.call(`/api/comments/${official.id}`, { method: 'DELETE', cookie: member.cookie })).status).toBe(403);
    expect((await world.call(`/api/comments/${official.id}`, { method: 'DELETE', cookie: second.cookie })).status).toBe(204);
  });

  it('관리자로 쓴 댓글에 답글이 달리면 쓴 ADMIN 본인의 데이터에만 authorId가 보인다(알림 계산용)', async () => {
    const writer = await world.join('writer@example.com', { role: 'ADMIN' });
    const second = await world.join('second@example.com', { role: 'ADMIN' });
    const member = await world.join('member@example.com');
    const made = await newPost(member);
    const official = await commentOf(await comment(writer, made.id, { body: '관리자 안내', asAdmin: true }));
    await comment(member, made.id, { body: '답글이에요', parentId: official.id });

    const find = (comments: LiveComment[]) => comments.find((c) => c.id === official.id)!;
    const mine = find((await loadBoard(pool, seer(writer.id, 'ADMIN'))).comments);
    expect(mine).toMatchObject({ authorId: writer.id, asAdmin: true });
    const reply = (await loadBoard(pool, seer(writer.id, 'ADMIN'))).comments.find((c) => c.parentId === official.id)!;
    expect(reply).toMatchObject({ authorId: member.id, asAdmin: false });

    expect(find((await loadBoard(pool, seer(second.id, 'ADMIN'))).comments)).toMatchObject({ authorId: null, asAdmin: true });
    expect(find((await loadBoard(pool, seer(member.id))).comments)).toMatchObject({ authorId: null, asAdmin: true });
  });
});

describe('수정과 삭제', () => {
  it('남의 댓글 수정·삭제는 403(ADMIN의 수정도 403), ADMIN의 삭제는 deleted_by admin이다', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const author = await world.join('author@example.com');
    const other = await world.join('other@example.com');
    const made = await newPost(author);
    const mine = await commentOf(await comment(author, made.id, { body: '내 댓글' }));
    const edit = (who: Member) => world.call(`/api/comments/${mine.id}`, { method: 'PUT', cookie: who.cookie, body: { body: '고침' } });

    expect((await edit(other)).status).toBe(403);
    expect((await edit(admin)).status).toBe(403);
    expect((await world.call(`/api/comments/${mine.id}`, { method: 'DELETE', cookie: other.cookie })).status).toBe(403);
    const edited = await commentOf(await edit(author));
    expect(edited).toMatchObject({ body: '고침' });
    expect(edited.updatedAt).toBeTruthy();

    expect((await world.call(`/api/comments/${mine.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(204);
    expect(await row(mine.id)).toMatchObject({ deleted_by: 'admin' });
  });

  it('본인 삭제는 deleted_by author, 지운 댓글의 수정·삭제는 410, 없는 댓글은 404다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    const mine = await commentOf(await comment(author, made.id, { body: '내 댓글' }));
    expect((await world.call(`/api/comments/${mine.id}`, { method: 'DELETE', cookie: author.cookie })).status).toBe(204);
    expect(await row(mine.id)).toMatchObject({ deleted_by: 'author' });
    expect((await world.call(`/api/comments/${mine.id}`, { method: 'PUT', cookie: author.cookie, body: { body: '고침' } })).status).toBe(410);
    expect((await world.call(`/api/comments/${mine.id}`, { method: 'DELETE', cookie: author.cookie })).status).toBe(410);
    expect((await world.call('/api/comments/3f2504e0-4f89-41d3-9a0c-0305e82c3301', { method: 'DELETE', cookie: author.cookie })).status).toBe(404);
    expect((await world.call('/api/comments/x', { method: 'PUT', cookie: author.cookie, body: { body: '고침' } })).status).toBe(404);
  });
});

describe('중복 제출과 횟수 제한', () => {
  it('10초 안에 같은 댓글을 다시 보내면 앞의 것을 돌려주고 한 번만 저장한다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    const first = await commentOf(await comment(author, made.id, { body: '같은 댓글' }));
    const again = await commentOf(await comment(author, made.id, { body: '같은 댓글' }));
    expect(again.id).toBe(first.id);
    expect((await pool.query('select 1 from comment')).rowCount).toBe(1);
    // 같은 글자라도 답글이면 다른 댓글이다
    const reply = await commentOf(await comment(author, made.id, { body: '같은 댓글', parentId: first.id }));
    expect(reply.id).not.toBe(first.id);
  });

  it('1시간에 60개까지 쓰고 61번째는 429 too_many다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    for (let n = 1; n <= 60; n += 1) expect((await comment(author, made.id, { body: `댓글 ${n}` })).status).toBe(200);
    const blocked = await comment(author, made.id, { body: '댓글 61' });
    expect(blocked.status).toBe(429);
    expect(await errorOf(blocked)).toBe('too_many');
  });
});

describe('응답 거르기(비로그인·지운 댓글)', () => {
  it('비로그인에게는 댓글 수 계산용 껍데기만 가고, 지운 댓글은 로그인한 사람에게도 본문이 없다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    const top = await commentOf(await comment(author, made.id, { body: '비밀스러운 댓글' }));
    const reply = await commentOf(await comment(author, made.id, { body: '답글이에요', parentId: top.id }));
    await world.call(`/api/comments/${reply.id}`, { method: 'DELETE', cookie: author.cookie });

    const anonymous = (await loadBoard(pool, null)).comments;
    expect(anonymous).toHaveLength(2);
    for (const shell of anonymous) {
      expect(Object.keys(shell).sort()).toEqual(
        shell.id === reply.id ? ['createdAt', 'deletedAt', 'id', 'parentId', 'postId'] : ['createdAt', 'id', 'postId'],
      );
    }

    const loggedIn = (await loadBoard(pool, seer(author.id))).comments;
    expect(loggedIn.find((c) => c.id === top.id)).toMatchObject({ body: '비밀스러운 댓글', authorId: author.id });
    expect(loggedIn.find((c) => c.id === reply.id)).toMatchObject({ deletedBy: 'author' });
    expect(loggedIn.find((c) => c.id === reply.id)!.body).toBeUndefined();
  });
});
