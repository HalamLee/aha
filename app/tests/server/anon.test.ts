/** 익명 게시판(AHA-76): 익명·문의/건의 새 글은 작성자를 본인에게만 알려 주고, 댓글에는 글마다 번호를 붙인다. 기존 글은 실명 그대로 */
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
const draft = (category: string) => ({ category, title: '익명으로 쓰는 글', body: '<p>본문</p>' });
const newPost = async (who: Member, category: string, extra: Record<string, unknown> = {}) =>
  ((await (await world.call('/api/posts', { method: 'POST', cookie: who.cookie, body: { ...draft(category), ...extra } })).json()) as { post: LivePost }).post;
let said = 0;
const reply = async (who: Member, postId: string, extra: Record<string, unknown> = {}) =>
  ((await (await world.call(`/api/posts/${postId}/comments`, { method: 'POST', cookie: who.cookie, body: { body: `댓글 ${++said}`, ...extra } })).json()) as { comment: LiveComment }).comment;

describe.each(['anon', 'ask'])('%s 글', (category) => {
  it('다른 회원과 관리자에게는 작성자 ID가 없고, 본인에게만 있다', async () => {
    const author = await world.join('author@example.com');
    const other = await world.join('other@example.com');
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const made = await newPost(author, category);
    expect(made).toMatchObject({ anonymous: true, authorId: author.id });
    const mine = await reply(other, made.id);

    for (const viewer of [seer(admin.id, 'ADMIN'), seer(author.id)]) {
      const board = await loadBoard(pool, viewer);
      expect(board.comments.find((c) => c.id === mine.id)).toMatchObject({ authorId: null, anonNo: 1 });
    }
    expect((await loadBoard(pool, seer(admin.id, 'ADMIN'))).posts[0]!.authorId).toBeNull();
    expect((await loadBoard(pool, seer(other.id))).posts[0]!.authorId).toBeNull();
    expect((await loadBoard(pool, seer(other.id))).comments[0]!.authorId).toBe(other.id);
  });

  it('댓글 번호: 글쓴이는 0, 나머지는 처음 댓글 단 순서대로이고 지워도 바뀌지 않는다', async () => {
    const author = await world.join('author@example.com');
    const first = await world.join('first@example.com');
    const second = await world.join('second@example.com');
    const made = await newPost(author, category);
    const one = await reply(first, made.id);
    expect(one.anonNo).toBe(1);
    expect((await reply(author, made.id)).anonNo).toBe(0);
    expect((await reply(second, made.id, { parentId: one.id })).anonNo).toBe(2);
    await world.call(`/api/comments/${one.id}`, { method: 'DELETE', cookie: first.cookie });
    expect((await reply(first, made.id)).anonNo).toBe(1);
  });

  it('카테고리를 바꿀 수 없다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author, category);
    const response = await world.call(`/api/posts/${made.id}`, { method: 'PUT', cookie: author.cookie, body: draft('free') });
    expect(await errorOf(response)).toBe('bad_request');
  });
});

it('관리자 댓글에는 번호가 없고, 관리자가 내 이름으로 달면 번호가 붙는다', async () => {
  const author = await world.join('author@example.com');
  const admin = await world.join('admin@example.com', { role: 'ADMIN' });
  const made = await newPost(author, 'anon');
  expect((await reply(admin, made.id, { asAdmin: true })).anonNo).toBeUndefined();
  expect((await reply(admin, made.id)).anonNo).toBe(1);
});

it('일반 글은 익명이 아니고, 익명·문의로 옮길 수도 없다', async () => {
  const author = await world.join('author@example.com');
  const made = await newPost(author, 'free');
  expect(made.anonymous).toBeUndefined();
  expect((await reply(author, made.id)).anonNo).toBeUndefined();
  for (const category of ['anon', 'ask']) {
    const response = await world.call(`/api/posts/${made.id}`, { method: 'PUT', cookie: author.cookie, body: draft(category) });
    expect(response.status).toBe(400);
  }
});

it('기존 문의/건의 글(anonymous = false)은 새 댓글까지 실명이다', async () => {
  const author = await world.join('author@example.com');
  const other = await world.join('other@example.com');
  const { rows } = await pool.query<{ id: string }>(
    `insert into post (author_id, category, title, body, body_len) values ($1, 'ask', '예전 문의', '<p>예전</p>', 2) returning id`,
    [author.id],
  );
  const added = await reply(other, rows[0]!.id);
  expect(added.anonNo).toBeUndefined();
  const board = await loadBoard(pool, seer(other.id));
  expect(board.posts[0]).toMatchObject({ authorId: author.id });
  expect(board.posts[0]!.anonymous).toBeUndefined();
});
