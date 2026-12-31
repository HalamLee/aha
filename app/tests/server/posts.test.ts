/** 게시글 주소(W2): 권한·관리자 모드·공지·고정·본문 정리·중복 제출·횟수 제한·조회수 (LIVE-PLAN 4.2·6·8.2절) */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { LivePost } from '../../src/live/contract.js';
import { loadBoard } from '../../server/load/board.js';
import { cleanBody, textLength } from '../../server/sanitize.js';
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

const post = (cookie: string | undefined, body: unknown) => world.call('/api/posts', { method: 'POST', cookie, body });
const draft = (extra: Record<string, unknown> = {}) => ({ category: 'free', title: '첫 글이에요', body: '<p>안녕하세요</p>', ...extra });
const postOf = async (response: Response) => ((await response.json()) as { post: LivePost }).post;
const row = async (id: string) =>
  (await pool.query('select * from post where id = $1', [id])).rows[0] as Record<string, unknown> | undefined;

describe('글 쓰기 권한', () => {
  it('비로그인은 401, 동의 전은 403 needs_consent, 프로필 미등록은 403 needs_profile', async () => {
    expect((await post(undefined, draft())).status).toBe(401);
    const early = await world.join('early@example.com', { consented: false, profile: false });
    expect(await errorOf(await post(early.cookie, draft()))).toBe('needs_consent');
    const bare = await world.join('bare@example.com', { profile: false });
    expect(await errorOf(await post(bare.cookie, draft()))).toBe('needs_profile');
  });

  it.each(['STUDENT', 'INSTRUCTOR', 'MANAGER'] as const)('%s 유형의 일반 회원도 쓸 수 있다', async (type) => {
    const member = await world.join(`${type.toLowerCase()}@example.com`, { type });
    const response = await post(member.cookie, draft());
    expect(response.status).toBe(200);
    const made = await postOf(response);
    expect(made).toMatchObject({ authorId: member.id, asAdmin: false, category: 'free', pinned: false, views: 0 });
  });

  it('홍보(promo) 카테고리로 글을 쓸 수 있다', async () => {
    const member = await world.join('promo@example.com');
    const response = await post(member.cookie, draft({ category: 'promo' }));
    expect(response.status).toBe(200);
    expect(await postOf(response)).toMatchObject({ authorId: member.id, category: 'promo' });
  });

  it('일반 회원의 asAdmin: true는 403이고 글이 남지 않는다', async () => {
    const member = await world.join('member@example.com');
    const response = await post(member.cookie, draft({ asAdmin: true }));
    expect(response.status).toBe(403);
    expect(await errorOf(response)).toBe('forbidden');
    expect((await pool.query('select 1 from post')).rowCount).toBe(0);
  });

  it('요청 본문의 작성자는 받지 않고 세션의 사람으로 저장한다', async () => {
    const member = await world.join('member@example.com');
    const other = await world.join('other@example.com');
    const made = await postOf(await post(member.cookie, draft({ authorId: other.id, author_id: other.id })));
    expect(made.authorId).toBe(member.id);
  });
});

describe('입력 검사', () => {
  it.each([
    ['제목이 1자', { title: '가' }, 'title'],
    ['제목이 101자', { title: '가'.repeat(101) }, 'title'],
    ['제목에 줄바꿈', { title: '제목\n둘째 줄' }, 'title'],
    ['없는 카테고리', { category: 'secret' }, 'category'],
    ['본문 없음', { body: undefined }, 'body'],
    ['정리한 뒤 0자', { body: '<script>alert(1)</script><img src="x">' }, 'body'],
    ['고정은 공지만', { pinned: true }, 'pinned'],
  ])('%s는 400 bad_request(field: %s 칸)', async (_name, extra, field) => {
    const member = await world.join('member@example.com');
    const response = await post(member.cookie, draft(extra));
    expect(response.status).toBe(400);
    const error = ((await response.json()) as { error: { code: string; field?: string } }).error;
    expect(error).toMatchObject({ code: 'bad_request', field });
  });

  it('태그를 뺀 글자가 10,000자면 통과하고 10,001자면 400이다(태그는 세지 않는다)', async () => {
    const member = await world.join('member@example.com');
    const ok = await post(member.cookie, draft({ body: `<p><strong>${'가'.repeat(10000)}</strong></p>` }));
    expect(ok.status).toBe(200);
    const tooLong = await post(member.cookie, draft({ title: '다른 글이에요', body: `<p>${'가'.repeat(10001)}</p>` }));
    expect(tooLong.status).toBe(400);
    expect(((await tooLong.json()) as { error: { field: string } }).error.field).toBe('body');
  });

  it('JSON이 아닌 본문·객체가 아닌 본문은 400이다', async () => {
    const member = await world.join('member@example.com');
    const response = await world.app.request('/api/posts', {
      method: 'POST',
      headers: { Origin: 'https://aha.example.com', 'Content-Type': 'application/json', Cookie: member.cookie },
      body: '[1]',
    });
    expect(response.status).toBe(400);
  });
});

describe('본문 정리(XSS)', () => {
  const saved = async (html: string) => {
    const member = await world.join(`m${Math.random().toString(36).slice(2, 8)}@example.com`);
    const made = await postOf(await post(member.cookie, draft({ body: html })));
    return (await row(made.id))!.body as string;
  };

  it('script·style은 내용까지, on* 속성·img·iframe은 없앤다', async () => {
    const body = await saved(
      '<p onclick="steal()" style="color:red">글<script>alert(1)</script><style>p{}</style></p><img src=x onerror=alert(1)><iframe src="https://x.example"></iframe>',
    );
    expect(body).toBe('<p>글</p>');
  });

  it('javascript:·data: 링크는 href를 지우고, http(s) 링크는 새 탭·noopener·nofollow를 직접 붙인다', async () => {
    const bad = await saved('<p><a href="javascript:alert(1)">나쁜 링크</a><a href="data:text/html,x">데이터</a><a href="mailto:a@example.com">메일</a></p>');
    expect(bad).not.toMatch(/javascript:|data:|mailto:/);
    expect(bad).toContain('나쁜 링크');

    const good = await saved('<p><a href="https://example.com/a?b=1" target="_self" rel="opener" onclick="x()">링크</a></p>');
    expect(good).toBe('<p><a href="https://example.com/a?b=1" target="_blank" rel="noopener noreferrer nofollow">링크</a></p>');
  });

  it('허용한 서식 태그는 남긴다', async () => {
    const html = '<h2>제목</h2><p><strong>굵게</strong> <em>기울임</em> <s>취소</s></p><ul><li>하나</li></ul><ol><li>둘</li></ol><blockquote>인용</blockquote><pre><code>코드</code></pre><hr />';
    expect(await saved(html)).toBe(html);
  });

  it('글 끝의 빈 문단은 지운다', () => {
    expect(cleanBody('<p>본문</p><p></p><p><br></p>').html).toBe('<p>본문</p>');
  });

  it('태그를 뺀 글자 수는 엔티티를 풀어서 센다', () => {
    expect(textLength('<p>a&amp;b &lt;c&gt;</p>')).toBe('a&b <c>'.length);
    expect(textLength('<p>&nbsp;</p>')).toBe(0);
    expect(textLength('<p>😀😀</p>')).toBe(2);
  });
});

describe('중복 제출과 횟수 제한', () => {
  it('10초 안에 같은 제목·본문을 다시 보내면 앞의 글을 돌려주고 한 번만 저장한다', async () => {
    const member = await world.join('member@example.com');
    const first = await postOf(await post(member.cookie, draft()));
    const again = await postOf(await post(member.cookie, draft()));
    expect(again.id).toBe(first.id);
    expect((await pool.query('select 1 from post')).rowCount).toBe(1);
  });

  it('10초가 지났거나 제목이 다르면 새 글이다', async () => {
    const member = await world.join('member@example.com');
    const first = await postOf(await post(member.cookie, draft()));
    expect((await postOf(await post(member.cookie, draft({ title: '다른 제목이에요' })))).id).not.toBe(first.id);
    await pool.query(`update post set created_at = now() - interval '11 seconds'`);
    expect((await postOf(await post(member.cookie, draft()))).id).not.toBe(first.id);
  });

  it('같은 요청이 동시에 와도 한 번만 저장한다', async () => {
    const member = await world.join('member@example.com');
    const responses = await Promise.all([post(member.cookie, draft()), post(member.cookie, draft())]);
    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    expect((await pool.query('select 1 from post')).rowCount).toBe(1);
  });

  it('1시간에 20개까지 쓰고 21번째는 429 too_many다', async () => {
    const member = await world.join('member@example.com');
    for (let n = 1; n <= 20; n += 1) expect((await post(member.cookie, draft({ title: `글 번호 ${n}` }))).status).toBe(200);
    const blocked = await post(member.cookie, draft({ title: '글 번호 21' }));
    expect(blocked.status).toBe(429);
    expect(await errorOf(blocked)).toBe('too_many');
    // 다른 사람은 영향이 없다
    const other = await world.join('other@example.com');
    expect((await post(other.cookie, draft())).status).toBe(200);
    // 한 시간이 지나면 다시 쓸 수 있다
    await pool.query(`update post set created_at = now() - interval '61 minutes'`);
    expect((await post(member.cookie, draft({ title: '글 번호 22' }))).status).toBe(200);
  });
});

describe('수정과 삭제 권한', () => {
  it('남의 글 수정은 403, 본인은 수정되고 updatedAt이 생긴다', async () => {
    const author = await world.join('author@example.com');
    const other = await world.join('other@example.com');
    const made = await postOf(await post(author.cookie, draft()));
    const edit = (cookie: string) =>
      world.call(`/api/posts/${made.id}`, { method: 'PUT', cookie, body: { category: 'info', title: '고친 제목이에요', body: '<p>고친 본문</p>' } });

    expect(await errorOf(await edit(other.cookie))).toBe('forbidden');
    const edited = await postOf(await edit(author.cookie));
    expect(edited).toMatchObject({ category: 'info', title: '고친 제목이에요', body: '<p>고친 본문</p>' });
    expect(edited.updatedAt).toBeTruthy();
  });

  it('ADMIN도 남의 일반 글은 수정할 수 없지만 삭제할 수 있다(deleted_by: admin)', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const author = await world.join('author@example.com');
    const made = await postOf(await post(author.cookie, draft()));

    const edit = await world.call(`/api/posts/${made.id}`, {
      method: 'PUT',
      cookie: admin.cookie,
      body: { category: 'free', title: '관리자가 고침', body: '<p>고침</p>' },
    });
    expect(edit.status).toBe(403);

    const removed = await world.call(`/api/posts/${made.id}`, { method: 'DELETE', cookie: admin.cookie });
    expect(removed.status).toBe(204);
    expect(await row(made.id)).toMatchObject({ deleted_by: 'admin' });
    expect((await row(made.id))!.deleted_at).toBeTruthy();
  });

  it('본인은 삭제할 수 있고(deleted_by: author) 남의 글 삭제는 403이다', async () => {
    const author = await world.join('author@example.com');
    const other = await world.join('other@example.com');
    const made = await postOf(await post(author.cookie, draft()));
    expect((await world.call(`/api/posts/${made.id}`, { method: 'DELETE', cookie: other.cookie })).status).toBe(403);
    expect((await world.call(`/api/posts/${made.id}`, { method: 'DELETE', cookie: author.cookie })).status).toBe(204);
    expect(await row(made.id)).toMatchObject({ deleted_by: 'author' });
  });

  it('지운 글은 수정·삭제·조회 모두 410 deleted, 없는 글·uuid가 아닌 주소는 404다', async () => {
    const author = await world.join('author@example.com');
    const made = await postOf(await post(author.cookie, draft()));
    await world.call(`/api/posts/${made.id}`, { method: 'DELETE', cookie: author.cookie });
    const edit = await world.call(`/api/posts/${made.id}`, { method: 'PUT', cookie: author.cookie, body: draft() });
    expect(edit.status).toBe(410);
    expect(await errorOf(await world.call(`/api/posts/${made.id}`, { method: 'DELETE', cookie: author.cookie }))).toBe('deleted');
    expect((await world.call(`/api/posts/${made.id}/view`, { method: 'POST', cookie: author.cookie })).status).toBe(410);

    const ghost = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    expect((await world.call(`/api/posts/${ghost}`, { method: 'DELETE', cookie: author.cookie })).status).toBe(404);
    expect((await world.call(`/api/posts/${ghost}`, { method: 'PUT', cookie: author.cookie, body: draft() })).status).toBe(404);
    expect((await world.call('/api/posts/not-a-uuid', { method: 'DELETE', cookie: author.cookie })).status).toBe(404);
  });
});

describe('관리자 모드 글(asAdmin)과 공지(notice)', () => {
  it('ADMIN의 asAdmin 공지는 저장된다. 일반 회원·관리자 모드가 아닌 공지는 403이다', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const member = await world.join('member@example.com');

    const notice = await post(admin.cookie, draft({ category: 'notice', title: '공지입니다', asAdmin: true }));
    expect(notice.status).toBe(200);
    expect(await postOf(notice)).toMatchObject({ category: 'notice', asAdmin: true, authorId: admin.id, pinned: false });

    expect((await post(member.cookie, draft({ category: 'notice', title: '공지 시도' }))).status).toBe(403);
    expect((await post(member.cookie, draft({ category: 'notice', title: '공지 시도', asAdmin: true }))).status).toBe(403);
    // ADMIN이어도 일반 글쓰기(관리자 모드가 아님)에서는 공지를 못 쓴다
    expect(await errorOf(await post(admin.cookie, draft({ category: 'notice', title: '일반 공지' })))).toBe('forbidden');
  });

  it('고정(pinned)은 공지에서만 켜진다', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const pinned = await postOf(await post(admin.cookie, draft({ category: 'notice', title: '고정 공지', asAdmin: true, pinned: true })));
    expect(pinned.pinned).toBe(true);
    const response = await post(admin.cookie, draft({ title: '일반 글 고정', pinned: true }));
    expect(response.status).toBe(400);
  });

  it('PATCH /posts/:id/pin은 ADMIN만 공지의 고정만 바꾸고 (수정됨)을 붙이지 않는다', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const member = await world.join('member@example.com');
    const notice = await postOf(await post(admin.cookie, draft({ category: 'notice', title: '고정할 공지', asAdmin: true })));
    const pin = (cookie: string, id: string, body: unknown) => world.call(`/api/posts/${id}/pin`, { method: 'PATCH', cookie, body });
    const on = await postOf(await pin(admin.cookie, notice.id, { pinned: true }));
    expect(on).toMatchObject({ pinned: true, title: '고정할 공지' });
    expect(on.updatedAt).toBeUndefined();
    expect(await row(notice.id)).toMatchObject({ pinned: true, updated_at: null });
    expect((await postOf(await pin(admin.cookie, notice.id, { pinned: false }))).pinned).toBe(false);

    expect(await errorOf(await pin(member.cookie, notice.id, { pinned: true }))).toBe('forbidden');
    const plain = await postOf(await post(member.cookie, draft()));
    expect((await pin(admin.cookie, plain.id, { pinned: true })).status).toBe(400);
    expect((await pin(admin.cookie, notice.id, { pinned: 'yes' })).status).toBe(400);
    expect((await pin(admin.cookie, '00000000-0000-4000-8000-000000000001', { pinned: true })).status).toBe(404);
  });

  it('관리자 모드 글은 쓴 ADMIN의 id를 DB에 남기고, 다른 ADMIN이 수정할 수 있으며 as_admin은 바뀌지 않는다', async () => {
    const writer = await world.join('writer@example.com', { role: 'ADMIN' });
    const second = await world.join('second@example.com', { role: 'ADMIN' });
    const made = await postOf(await post(writer.cookie, draft({ category: 'notice', title: '공지입니다', asAdmin: true })));
    expect(await row(made.id)).toMatchObject({ author_id: writer.id, as_admin: true });

    const edited = await postOf(
      await world.call(`/api/posts/${made.id}`, {
        method: 'PUT',
        cookie: second.cookie,
        // 수정 요청의 asAdmin은 무시된다
        body: { category: 'notice', title: '고친 공지예요', body: '<p>고침</p>', pinned: true, asAdmin: false },
      }),
    );
    expect(edited).toMatchObject({ title: '고친 공지예요', pinned: true, asAdmin: true });
    expect(await row(made.id)).toMatchObject({ author_id: writer.id, as_admin: true });

    // 공지는 다른 카테고리로 바꿀 수 없다(2.6절 변경 상자 10번 ⑧). 고정도 그대로다
    const moved = await world.call(`/api/posts/${made.id}`, { method: 'PUT', cookie: writer.cookie, body: { category: 'info', title: '일반이 됐어요', body: '<p>고침</p>' } });
    expect(moved.status).toBe(400);
    expect(await row(made.id)).toMatchObject({ category: 'notice', pinned: true });
  });

  it('고정을 보내지 않고 수정하면 공지의 지금 고정 상태를 유지한다', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const made = await postOf(await post(admin.cookie, draft({ category: 'notice', title: '고정 공지', asAdmin: true, pinned: true })));
    const edited = await postOf(
      await world.call(`/api/posts/${made.id}`, { method: 'PUT', cookie: admin.cookie, body: { category: 'notice', title: '고정 공지 수정', body: '<p>수정</p>' } }),
    );
    expect(edited.pinned).toBe(true);
    const unpinned = await postOf(
      await world.call(`/api/posts/${made.id}`, { method: 'PUT', cookie: admin.cookie, body: { category: 'notice', title: '고정 공지 수정', body: '<p>수정</p>', pinned: false } }),
    );
    expect(unpinned.pinned).toBe(false);
  });

  it('관리자가 자기 이름으로 쓴 일반 글은 공지로 바꿀 수 없고, 삭제하면 공지 고정도 풀린다', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const own = await postOf(await post(admin.cookie, draft()));
    expect(own.asAdmin).toBe(false);
    const toNotice = await world.call(`/api/posts/${own.id}`, { method: 'PUT', cookie: admin.cookie, body: { category: 'notice', title: '공지로 바꿈', body: '<p>본문</p>' } });
    expect(toNotice.status).toBe(403);

    const notice = await postOf(await post(admin.cookie, draft({ category: 'notice', title: '고정 공지', asAdmin: true, pinned: true })));
    await world.call(`/api/posts/${notice.id}`, { method: 'DELETE', cookie: admin.cookie });
    expect(await row(notice.id)).toMatchObject({ pinned: false });
  });

  it('공지는 다른 카테고리로, 관리자 모드 일반 글은 공지로 바꿀 수 없다(400)', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const notice = await postOf(await post(admin.cookie, draft({ category: 'notice', title: '공지입니다', asAdmin: true })));
    const toFree = await world.call(`/api/posts/${notice.id}`, { method: 'PUT', cookie: admin.cookie, body: { category: 'free', title: '자유로 바꿈', body: '<p>본문</p>' } });
    expect(toFree.status).toBe(400);
    expect(await errorOf(toFree)).toBe('bad_request');
    const modeFree = await postOf(await post(admin.cookie, draft({ category: 'free', title: '관리자 모드 자유 글', asAdmin: true })));
    const toNotice = await world.call(`/api/posts/${modeFree.id}`, { method: 'PUT', cookie: admin.cookie, body: { category: 'notice', title: '공지로 바꿈', body: '<p>본문</p>' } });
    expect(toNotice.status).toBe(400);
    expect(await row(notice.id)).toMatchObject({ category: 'notice' });
    expect(await row(modeFree.id)).toMatchObject({ category: 'free' });
    // 같은 카테고리 안에서 고치는 것은 그대로 된다
    const same = await world.call(`/api/posts/${notice.id}`, { method: 'PUT', cookie: admin.cookie, body: { category: 'notice', title: '공지 제목 고침', body: '<p>본문</p>' } });
    expect(same.status).toBe(200);
  });

  it('작성자 표시: 관리자 모드 글의 authorId는 쓴 사람에게만 채워지고 남·비로그인에게는 null이다', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const other = await world.join('other@example.com');
    const second = await world.join('second@example.com', { role: 'ADMIN' });
    const normal = await postOf(await post(other.cookie, draft({ title: '일반 글이에요' })));
    const notice = await postOf(await post(admin.cookie, draft({ category: 'notice', title: '공지입니다', asAdmin: true })));
    const seer = (id: string, role: 'MEMBER' | 'ADMIN') => ({ id, role, type: 'STUDENT' as const, consented: true, hasProfile: true, approval: 'approved' as const });

    const find = (posts: LivePost[], id: string) => posts.find((p) => p.id === id)!;
    const asAdmin = (await loadBoard(pool, seer(admin.id, 'ADMIN'))).posts;
    expect(find(asAdmin, notice.id).authorId).toBe(admin.id); // 쓴 사람 본인
    const asOther = (await loadBoard(pool, seer(other.id, 'MEMBER'))).posts;
    expect(find(asOther, notice.id)).toMatchObject({ authorId: null, asAdmin: true });
    expect(find(asOther, normal.id).authorId).toBe(other.id);
    const asSecondAdmin = (await loadBoard(pool, seer(second.id, 'ADMIN'))).posts;
    expect(find(asSecondAdmin, notice.id).authorId).toBeNull(); // 다른 ADMIN에게도 숨는다

    const anonymous = (await loadBoard(pool, null)).posts;
    expect(anonymous.every((p) => p.authorId === null && p.body === undefined)).toBe(true);
    expect(find(anonymous, normal.id)).toMatchObject({ title: '일반 글이에요', category: 'free' });
  });
});

describe('조회수', () => {
  it('같은 사람이 두 번 눌러도 1, 작성자는 0, 다른 사람이 더해진다', async () => {
    const author = await world.join('author@example.com');
    const reader = await world.join('reader@example.com');
    const second = await world.join('second@example.com');
    const made = await postOf(await post(author.cookie, draft()));
    const view = async (cookie: string) =>
      ((await (await world.call(`/api/posts/${made.id}/view`, { method: 'POST', cookie })).json()) as { views: number }).views;

    expect(await view(author.cookie)).toBe(0);
    expect(await view(reader.cookie)).toBe(1);
    expect(await view(reader.cookie)).toBe(1);
    expect(await view(second.cookie)).toBe(2);

    const board = await loadBoard(pool, { id: reader.id, role: 'MEMBER', type: 'STUDENT', consented: true, hasProfile: true, approval: 'approved' as const });
    expect(board.posts.find((p) => p.id === made.id)).toMatchObject({ views: 2, viewedByMe: true });
  });

  it('프로필을 등록하지 않은 로그인 회원도 센다. 비로그인은 401, 동의 전은 403이다', async () => {
    const author = await world.join('author@example.com');
    const guest = await world.join('guest@example.com', { profile: false });
    const early = await world.join('early@example.com', { consented: false, profile: false });
    const made = await postOf(await post(author.cookie, draft()));
    const view = (cookie?: string) => world.call(`/api/posts/${made.id}/view`, { method: 'POST', cookie });

    expect(await (await view(guest.cookie)).json()).toEqual({ views: 1 });
    expect((await view()).status).toBe(401);
    expect((await view(early.cookie)).status).toBe(403);
  });

  it('관리자 모드 글은 쓴 ADMIN도 조회수에 세지 않는다', async () => {
    const admin = await world.join('admin@example.com', { role: 'ADMIN' });
    const made = await postOf(await post(admin.cookie, draft({ category: 'notice', title: '공지입니다', asAdmin: true })));
    const response = await world.call(`/api/posts/${made.id}/view`, { method: 'POST', cookie: admin.cookie });
    expect(await response.json()).toEqual({ views: 0 });
  });
});

describe('지운 글은 목록에서 제목·본문 없이 deletedAt만 남는다', () => {
  it('loadBoard가 제목·본문을 내보내지 않고, 그 글의 댓글은 보내지 않는다', async () => {
    const author = await world.join('author@example.com');
    const made = await postOf(await post(author.cookie, draft({ title: '지울 글이에요' })));
    await world.call(`/api/posts/${made.id}/comments`, { method: 'POST', cookie: author.cookie, body: { body: '댓글' } });
    await world.call(`/api/posts/${made.id}`, { method: 'DELETE', cookie: author.cookie });

    const board = await loadBoard(pool, { id: author.id, role: 'MEMBER', type: 'STUDENT', consented: true, hasProfile: true, approval: 'approved' as const });
    const gone = board.posts.find((p) => p.id === made.id)!;
    expect(gone).toMatchObject({ title: '', deletedBy: 'author' });
    expect(gone.deletedAt).toBeTruthy();
    expect(gone.body).toBeUndefined();
    expect(board.comments).toHaveLength(0);
  });
});

describe('표 입력의 오류 응답', () => {
  it('11행 표 POST·PUT을 400으로 거부하고 본문과 제목을 유지한다', async () => {
    const member = await world.join('tables@example.com');
    const tooLarge = '<table>' + '<tr><td>가</td></tr>'.repeat(11) + '</table>';
    const made = await postOf(await post(member.cookie, draft()));
    const tooLargePost = await post(member.cookie, draft({ body: tooLarge }));
    expect(tooLargePost.status).toBe(400);
    expect(await tooLargePost.json()).toEqual({ error: { code: 'bad_request', field: 'body', message: 'table must be at most 10 rows and 6 columns' } });
    const tooLargePut = await world.call('/api/posts/' + made.id, { method: 'PUT', cookie: member.cookie, body: draft({ title: '제목 수정', body: tooLarge }) });
    expect(tooLargePut.status).toBe(400);
    expect(await tooLargePut.json()).toEqual({ error: { code: 'bad_request', field: 'body', message: 'table must be at most 10 rows and 6 columns' } });
    expect((await row(made.id))?.body).toBe(made.body);
    expect((await row(made.id))?.title).toBe(made.title);
    expect(Number((await pool.query('select count(*) from post')).rows[0].count)).toBe(1);
  });

  it.each([
    ['<table><tr><td><table><tr><td>가</td></tr></table></td></tr></table>', 'nested tables are not allowed'],
    ['<table><tr><td>가<tbody><td>나</td></tbody></td></tr></table>', 'invalid table structure'],
  ])('중첩·구조 오류는 각 사유를 알려요', async (body, message) => {
    const member = await world.join('tables@example.com');
    const response = await post(member.cookie, draft({ body }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: 'bad_request', field: 'body', message } });
  });

  it.each([10000, 10001])('표 본문 글자 수 %i자에 기존 상한을 적용한다', async (length) => {
    const member = await world.join('tables@example.com');
    const body = '<table><tr><td>' + '가'.repeat(length) + '</td></tr></table>';
    expect((await post(member.cookie, draft({ body }))).status).toBe(length === 10000 ? 200 : 400);
  });
});

it.each([
  ['<div class="callout callout-info"><div class="callout callout-danger"><p>가</p></div></div>', 'nested callouts are not allowed'],
  ['<table><tr><td><div class="callout callout-info"><p>가</p></div></td></tr></table>', 'callouts inside tables are not allowed'],
])('금지된 위치의 콜아웃 POST와 PUT에 400 사유를 보낸다', async (body, message) => {
  const member = await world.join('callout@example.com');
  const made = await postOf(await post(member.cookie, draft()));
  const invalid = [await post(member.cookie, draft({ body })), await world.call('/api/posts/' + made.id, { method: 'PUT', cookie: member.cookie, body: draft({ body }) })];
  for (const response of invalid) {
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: 'bad_request', field: 'body', message } });
  }
  expect((await row(made.id))?.body).toBe(made.body);
});

it('본문 HTML이 60,000자를 넘으면 POST·PUT에서 구분되는 400 사유를 알려요', async () => {
  const member = await world.join('long-html@example.com');
  const original = await postOf(await post(member.cookie, draft()));
  const body = '<p>' + '<span class="rte-c-red rte-h-yellow">가</span>나'.repeat(1400) + '</p>';
  expect(body.length).toBeGreaterThan(60000);
  for (const response of [
    await post(member.cookie, draft({ body })),
    await world.call('/api/posts/' + original.id, { method: 'PUT', cookie: member.cookie, body: draft({ body }) }),
  ]) {
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: 'bad_request', field: 'body', message: 'body HTML must be at most 60000 characters' } });
  }
  expect((await row(original.id))?.body).toBe(original.body);
});

it('정리 과정에서 본문 HTML이 60,000자를 넘을 때도 같은 오류 사유를 알려요', async () => {
  const member = await world.join('long-html@example.com');
  const body = '<p>' + '<a href="https://example.com">가</a>'.repeat(900) + '</p>';
  expect(body.length).toBeLessThan(60000);
  expect(cleanBody(body).html.length).toBeGreaterThan(60000);
  const response = await post(member.cookie, draft({ body }));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: { code: 'bad_request', field: 'body', message: 'body HTML must be at most 60000 characters' } });
});

it('본문 HTML 60,000자는 저장하고 60,001자는 길이 사유로 거부해요', async () => {
  const member = await world.join('long-html@example.com');
  const prefix = '<p>' + '<span class="rte-c-red">가</span>나'.repeat(1800);
  const body = prefix + '가'.repeat(60000 - prefix.length - '</p>'.length) + '</p>';
  expect(body.length).toBe(60000);
  expect(cleanBody(body).length).toBeLessThan(10000);
  expect((await post(member.cookie, draft({ body }))).status).toBe(200);
  const response = await post(member.cookie, draft({ body: body.replace('</p>', '가</p>') }));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: { code: 'bad_request', field: 'body', message: 'body HTML must be at most 60000 characters' } });
});
