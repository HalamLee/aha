/** 좋아요·스크랩 주소(W2): 멱등, 지운 대상, 스크랩 saved 보존, 내 스크랩만 (LIVE-PLAN 4.2·4.3·8.2절) */
import { randomUUID } from 'node:crypto';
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
const seer = (id: string) => ({ id, role: 'MEMBER' as const, type: 'STUDENT' as const, consented: true, hasProfile: true, approval: 'approved' as const });

async function newPost(who: Member): Promise<LivePost> {
  const response = await world.call('/api/posts', {
    method: 'POST',
    cookie: who.cookie,
    body: { category: 'free', title: '반응을 받을 글이에요', body: '<p>본문</p>' },
  });
  return ((await response.json()) as { post: LivePost }).post;
}
async function newComment(who: Member, postId: string, body = '댓글'): Promise<LiveComment> {
  const response = await world.call(`/api/posts/${postId}/comments`, { method: 'POST', cookie: who.cookie, body: { body } });
  return ((await response.json()) as { comment: LiveComment }).comment;
}

const heart = (who: Member | undefined, targetType: string, targetId: string, on: boolean) =>
  world.call('/api/hearts', { method: 'PUT', cookie: who?.cookie, body: { targetType, targetId, on } });
const scrap = (who: Member | undefined, targetType: string, targetId: string, on: boolean) =>
  world.call('/api/scraps', { method: 'PUT', cookie: who?.cookie, body: { targetType, targetId, on } });
const count = async (table: string) => (await pool.query(`select 1 from ${table}`)).rowCount;

async function insertJob(overrides: { hidden?: boolean; deadline?: string | null } = {}): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into job (platform, company, title, url, url_key, deadline, hidden)
     values ('wanted', '가상컴퍼니', '프로덕트 매니저', 'https://jobs.example.com/1', $1, $2, $3) returning id`,
    [`jobs.example.com/${randomUUID()}`, overrides.deadline === undefined ? '2026-12-31' : overrides.deadline, overrides.hidden ?? false],
  );
  return rows[0]!.id;
}
async function insertNews(): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into news (platform, category, outlet, title, url, url_key, published_at)
     values ('web', 'fintech', '가상일보', '핀테크 소식', 'https://news.example.com/1', $1, '2026-12-01T00:00:00Z') returning id`,
    [`news.example.com/${randomUUID()}`],
  );
  return rows[0]!.id;
}

describe('좋아요', () => {
  it('비로그인 401, 동의 전 403, 프로필 미등록 403 needs_profile이다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    expect((await heart(undefined, 'post', made.id, true)).status).toBe(401);
    const early = await world.join('early@example.com', { consented: false, profile: false });
    expect(await errorOf(await heart(early, 'post', made.id, true))).toBe('needs_consent');
    const bare = await world.join('bare@example.com', { profile: false });
    expect(await errorOf(await heart(bare, 'post', made.id, true))).toBe('needs_profile');
  });

  it('on을 두 번 보내도 한 행이고, off를 두 번 보내도 오류 없이 0이다(멱등)', async () => {
    const author = await world.join('author@example.com');
    const other = await world.join('other@example.com');
    const made = await newPost(author);

    expect(await (await heart(other, 'post', made.id, true)).json()).toEqual({ on: true, count: 1 });
    expect(await (await heart(other, 'post', made.id, true)).json()).toEqual({ on: true, count: 1 });
    expect(await count('heart')).toBe(1);
    expect(await (await heart(author, 'post', made.id, true)).json()).toEqual({ on: true, count: 2 });
    expect(await (await heart(other, 'post', made.id, false)).json()).toEqual({ on: false, count: 1 });
    expect(await (await heart(other, 'post', made.id, false)).json()).toEqual({ on: false, count: 1 });
    expect(await (await heart(author, 'post', made.id, false)).json()).toEqual({ on: false, count: 0 });
  });

  it('댓글에도 누를 수 있다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    const reply = await newComment(author, made.id);
    expect(await (await heart(author, 'comment', reply.id, true)).json()).toEqual({ on: true, count: 1 });
  });

  it('지운 댓글·지운 글에는 켤 수 없고(409 deleted_target) 끌 수는 있다', async () => {
    const author = await world.join('author@example.com');
    const made = await newPost(author);
    const reply = await newComment(author, made.id);
    await heart(author, 'comment', reply.id, true);
    await world.call(`/api/comments/${reply.id}`, { method: 'DELETE', cookie: author.cookie });

    const blocked = await heart(author, 'comment', reply.id, true);
    expect(blocked.status).toBe(409);
    expect(await errorOf(blocked)).toBe('deleted_target');
    expect(await (await heart(author, 'comment', reply.id, false)).json()).toEqual({ on: false, count: 0 });

    const second = await newComment(author, made.id, '둘째 댓글');
    await world.call(`/api/posts/${made.id}`, { method: 'DELETE', cookie: author.cookie });
    expect(await errorOf(await heart(author, 'post', made.id, true))).toBe('deleted_target');
    // 지운 글의 댓글에도 켤 수 없다
    expect(await errorOf(await heart(author, 'comment', second.id, true))).toBe('deleted_target');
  });

  it('없는 대상은 404, 입력이 틀리면 400이다', async () => {
    const author = await world.join('author@example.com');
    expect((await heart(author, 'post', randomUUID(), true)).status).toBe(404);
    expect((await heart(author, 'comment', randomUUID(), true)).status).toBe(404);
    expect((await heart(author, 'post', 'not-a-uuid', true)).status).toBe(400);
    expect((await heart(author, 'job', randomUUID(), true)).status).toBe(400);
    expect((await world.call('/api/hearts', { method: 'PUT', cookie: author.cookie, body: { targetType: 'post', targetId: randomUUID(), on: 'yes' } })).status).toBe(400);
  });

  it('bootstrap 모양: 개수는 모두에게, mine은 내가 누른 것만, 지운 대상은 빠진다', async () => {
    const author = await world.join('author@example.com');
    const other = await world.join('other@example.com');
    const made = await newPost(author);
    const reply = await newComment(author, made.id);
    await heart(author, 'post', made.id, true);
    await heart(other, 'post', made.id, true);
    await heart(other, 'comment', reply.id, true);

    const asAuthor = (await loadBoard(pool, seer(author.id))).hearts;
    expect(asAuthor[`post:${made.id}`]).toEqual({ count: 2, mine: true });
    expect(asAuthor[`comment:${reply.id}`]).toEqual({ count: 1, mine: false });
    const anonymous = (await loadBoard(pool, null)).hearts;
    expect(anonymous[`post:${made.id}`]).toEqual({ count: 2, mine: false });

    await world.call(`/api/comments/${reply.id}`, { method: 'DELETE', cookie: author.cookie });
    expect((await loadBoard(pool, seer(author.id))).hearts[`comment:${reply.id}`]).toBeUndefined();
  });
});

describe('스크랩', () => {
  it('글 스크랩은 on을 두 번 보내도 한 행이고 saved가 없다. 끄면 사라진다', async () => {
    const author = await world.join('author@example.com');
    const reader = await world.join('reader@example.com');
    const made = await newPost(author);
    expect(await (await scrap(reader, 'post', made.id, true)).json()).toEqual({ on: true });
    expect(await (await scrap(reader, 'post', made.id, true)).json()).toEqual({ on: true });
    expect(await count('scrap')).toBe(1);
    expect((await loadBoard(pool, seer(reader.id))).scraps).toEqual([{ type: 'post', targetId: made.id, at: expect.any(String) }]);
    expect(await (await scrap(reader, 'post', made.id, false)).json()).toEqual({ on: false });
    expect(await (await scrap(reader, 'post', made.id, false)).json()).toEqual({ on: false });
    expect(await count('scrap')).toBe(0);
  });

  it('채용 스크랩은 saved(회사·제목·마감일·링크)를 저장하고, 공고가 숨겨져도 내 스크랩 데이터에 남는다', async () => {
    const reader = await world.join('reader@example.com');
    const jobId = await insertJob();
    expect(await (await scrap(reader, 'job', jobId, true)).json()).toEqual({ on: true });

    await pool.query('update job set hidden = true, company = $2 where id = $1', [jobId, '바뀐회사']);
    const [kept] = (await loadBoard(pool, seer(reader.id))).scraps;
    expect(kept).toMatchObject({
      type: 'job',
      targetId: jobId,
      saved: { company: '가상컴퍼니', title: '프로덕트 매니저', deadline: '2026-12-31', url: 'https://jobs.example.com/1' },
    });
    // 이미 스크랩한 것을 다시 켜도(숨겨진 뒤라 404여도) 저장된 정보는 그대로다
    await scrap(reader, 'job', jobId, true);
    expect((await loadBoard(pool, seer(reader.id))).scraps[0]!.saved).toMatchObject({ company: '가상컴퍼니' });
  });

  it('마감일이 없는 공고는 saved에 deadline이 없다', async () => {
    const reader = await world.join('reader@example.com');
    const jobId = await insertJob({ deadline: null });
    await scrap(reader, 'job', jobId, true);
    const saved = (await loadBoard(pool, seer(reader.id))).scraps[0]!.saved!;
    expect('deadline' in saved).toBe(false);
  });

  it('소식 스크랩은 saved(매체·제목·분류·발행일·링크)를 저장한다', async () => {
    const reader = await world.join('reader@example.com');
    const newsId = await insertNews();
    await scrap(reader, 'news', newsId, true);
    expect((await loadBoard(pool, seer(reader.id))).scraps[0]).toMatchObject({
      type: 'news',
      saved: { outlet: '가상일보', title: '핀테크 소식', category: 'fintech', publishedAt: '2026-12-01T00:00:00.000Z', url: 'https://news.example.com/1' },
    });
  });

  it('숨김·삭제된 공고와 없는 대상은 새로 스크랩할 수 없다(404), 지운 글은 409다', async () => {
    const reader = await world.join('reader@example.com');
    expect((await scrap(reader, 'job', await insertJob({ hidden: true }), true)).status).toBe(404);
    expect((await scrap(reader, 'news', randomUUID(), true)).status).toBe(404);
    expect((await scrap(reader, 'post', randomUUID(), true)).status).toBe(404);
    const made = await newPost(reader);
    await world.call(`/api/posts/${made.id}`, { method: 'DELETE', cookie: reader.cookie });
    expect(await errorOf(await scrap(reader, 'post', made.id, true))).toBe('deleted_target');
    expect(await count('scrap')).toBe(0);
  });

  it('내 스크랩만 내려가고, 비로그인·프로필 미등록에게는 빈 목록이다', async () => {
    const author = await world.join('author@example.com');
    const reader = await world.join('reader@example.com');
    const made = await newPost(author);
    await scrap(reader, 'post', made.id, true);
    expect((await loadBoard(pool, seer(author.id))).scraps).toEqual([]);
    expect((await loadBoard(pool, null)).scraps).toEqual([]);
    expect((await loadBoard(pool, { ...seer(reader.id), hasProfile: false })).scraps).toEqual([]);
    expect((await scrap(undefined, 'post', made.id, true)).status).toBe(401);
    const bare = await world.join('bare@example.com', { profile: false });
    expect(await errorOf(await scrap(bare, 'post', made.id, true))).toBe('needs_profile');
  });
});
