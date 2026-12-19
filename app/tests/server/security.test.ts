/**
 * 보안 검토(docs/SECURITY-REVIEW.md) 발견을 고친 뒤, 재현하던 요청이 막히는지 본다. 항목 ID별로 describe를 나눈다.
 * M2(로그인 시작 횟수)는 auth.test.ts, L3(프로필 저장 횟수)·L7(사진 메타데이터)은 profile.test.ts에 있다.
 */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BootstrapResponse } from '../../src/live/contract.js';
import { GUEST_LIMIT, USER_LIMIT } from '../../server/app.js';
import { emptyTables, errorOf, openApp, openTestDb } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

const fromIp = (ip: string) => ({ 'X-Forwarded-For': ip });

describe('M3 로그인 없이 부르는 읽기의 IP별 제한', () => {
  it('같은 IP의 비로그인 bootstrap은 1분 120번까지 200이고, 121번째는 429 too_many다', async () => {
    const { call } = openApp(pool);
    for (let i = 0; i < GUEST_LIMIT.max; i += 1) {
      expect((await call('/api/bootstrap', { headers: fromIp('203.0.113.7') })).status).toBe(200);
    }
    const over = await call('/api/bootstrap', { headers: fromIp('203.0.113.7') });
    expect(over.status).toBe(429);
    expect(await errorOf(over)).toBe('too_many');
    // 소식 한 건도 같은 통을 쓴다.
    expect((await call('/api/news/00000000-0000-0000-0000-000000000000', { headers: fromIp('203.0.113.7') })).status).toBe(429);
    // 다른 IP는 따로 센다.
    expect((await call('/api/bootstrap', { headers: fromIp('198.51.100.9') })).status).toBe(200);
  });

  it('로그인한 사람은 IP가 아니라 사람마다 센다(R-1): 같은 IP의 비로그인 통과는 로그인한 사람에게 영향이 없다', async () => {
    const { call, join } = openApp(pool);
    const { cookie, id } = await join('member01@example.com');
    await pool.query(`insert into app_rate (key, count) values ('guest:203.0.113.7', $1)`, [GUEST_LIMIT.max]);
    expect((await call('/api/bootstrap', { headers: fromIp('203.0.113.7') })).status).toBe(429);
    expect((await call('/api/bootstrap', { cookie, headers: fromIp('203.0.113.7') })).status).toBe(200);
    const { rows } = await pool.query(`select count from app_rate where key = $1`, [`user:${id}`]);
    expect(rows).toEqual([{ count: 1 }]);
  });

  it('로그인한 사람은 1분 60번까지 200이고 61번째는 429다. 같은 IP의 다른 사람은 따로 센다', async () => {
    const { call, join } = openApp(pool);
    const a = await join('member01@example.com');
    const b = await join('member02@example.com');
    for (let i = 0; i < USER_LIMIT.max; i += 1) {
      expect((await call('/api/bootstrap', { cookie: a.cookie, headers: fromIp('203.0.113.7') })).status).toBe(200);
    }
    const over = await call('/api/bootstrap', { cookie: a.cookie, headers: fromIp('203.0.113.7') });
    expect(over.status).toBe(429);
    expect(await errorOf(over)).toBe('too_many');
    // 소식 한 건도 같은 통을 쓴다.
    expect((await call('/api/news/00000000-0000-0000-0000-000000000000', { cookie: a.cookie, headers: fromIp('203.0.113.7') })).status).toBe(429);
    expect((await call('/api/bootstrap', { cookie: b.cookie, headers: fromIp('203.0.113.7') })).status).toBe(200);
  });

  it('가입 동의 전 세션도 사람마다 센다(R-1 재현: 동의 전 세션으로 300번 부르기)', async () => {
    const { call, join } = openApp(pool);
    const before = await join('before01@example.com', { consented: false, profile: false });
    const statuses: number[] = [];
    for (let i = 0; i < 100; i += 1) statuses.push((await call('/api/bootstrap', { cookie: before.cookie, headers: fromIp('203.0.113.7') })).status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(USER_LIMIT.max);
    expect(statuses.filter((status) => status === 429)).toHaveLength(100 - USER_LIMIT.max);
  });

  it('로그인한 사람의 제한은 IP를 못 읽어도 적용된다', async () => {
    const { call, join } = openApp(pool);
    const { cookie, id } = await join('member01@example.com');
    await pool.query(`insert into app_rate (key, count) values ($1, $2)`, [`user:${id}`, USER_LIMIT.max]);
    expect((await call('/api/bootstrap', { cookie })).status).toBe(429);
  });

  it('1분이 지나면 다시 1번부터 센다', async () => {
    const { call } = openApp(pool);
    await pool.query(
      `insert into app_rate (key, count, window_start) values ('guest:203.0.113.7', $1, now() - interval '61 seconds')`,
      [GUEST_LIMIT.max],
    );
    expect((await call('/api/bootstrap', { headers: fromIp('203.0.113.7') })).status).toBe(200);
    const { rows } = await pool.query(`select count from app_rate where key = 'guest:203.0.113.7'`);
    expect(rows).toEqual([{ count: 1 }]);
  });
});

/** 가상 작성자가 글 하나와 댓글 하나를 쓴다. */
async function writePostAndComment(app: ReturnType<typeof openApp>, cookie: string) {
  const made = await app.call('/api/posts', { method: 'POST', cookie, body: { category: 'free', title: '가상 제목', body: '<p>가상 본문</p>' } });
  const { post } = (await made.json()) as { post: { id: string } };
  await app.call(`/api/posts/${post.id}/comments`, { method: 'POST', cookie, body: { body: '가상 댓글' } });
  return post.id;
}

describe('L1 가입 동의 전 계정의 bootstrap', () => {
  it('동의 전이면 me만 받고 글 본문·댓글·회원 이름은 비로그인처럼 받지 않는다', async () => {
    const app = openApp(pool);
    const writer = await app.join('writer01@example.com', { name: '가상작성자' });
    await writePostAndComment(app, writer.cookie);
    const before = await app.join('before01@example.com', { consented: false, profile: false });

    const { me, db } = (await (await app.call('/api/bootstrap', { cookie: before.cookie })).json()) as BootstrapResponse;
    expect(me).toMatchObject({ id: before.id, consentedAt: null });
    expect(db.users).toEqual([]);
    expect(db.posts[0]).not.toHaveProperty('body');
    expect(db.posts[0]?.authorId).toBeNull();
    expect(db.comments[0]).not.toHaveProperty('body');
    expect(db.comments[0]).not.toHaveProperty('authorId');
    expect(db.scraps).toEqual([]);
  });

  it('동의하면 바로 본문·댓글·이름을 받는다', async () => {
    const app = openApp(pool);
    const writer = await app.join('writer01@example.com', { name: '가상작성자' });
    await writePostAndComment(app, writer.cookie);
    const after = await app.join('after01@example.com', { profile: false });

    const { db } = (await (await app.call('/api/bootstrap', { cookie: after.cookie })).json()) as BootstrapResponse;
    expect(db.posts[0]?.body).toBe('<p>가상 본문</p>');
    expect(db.comments[0]?.body).toBe('가상 댓글');
    expect(db.users).toEqual([{ id: writer.id, isAdmin: false, name: '가상작성자' }]);
  });
});

describe('L4 이름 사칭과 숨은 글자', () => {
  const PHOTO = `data:image/jpeg;base64,${Buffer.from([
    0xff, 0xd8,
    0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
    0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0,
    0x12, 0x34, 0xff, 0xd9,
  ]).toString('base64')}`;

  it('예약어(공백·전각·대소문자를 펴서 비교)와 제어·서식 문자가 든 이름은 400(field name)이다', async () => {
    const app = openApp(pool);
    const { cookie } = await app.join('instructor01@example.com', { type: 'INSTRUCTOR', profile: false });
    const save = (name: string) => app.call('/api/me/profile', { method: 'PUT', cookie, body: { name, status: '', photo: PHOTO } });
    for (const name of ['관리자', ' 관 리 자 ', '운영자', '탈퇴한수강생', '알 수 없는  회원', '\u202e자리관', '관\u200b리자', '김\u0007하늘']) {
      const response = await save(name);
      expect(response.status, JSON.stringify(name)).toBe(400);
      expect(((await response.json()) as { error: { field?: string } }).error.field).toBe('name');
    }
    expect((await save('관리자님')).status).toBe(200);
  });

  it('글 제목에 글자 방향 뒤집기는 400, 폭 없는 빈칸·BOM은 지우고 저장, 이모지(ZWJ로 이은 것 포함)는 된다', async () => {
    const app = openApp(pool);
    const { cookie } = await app.join('writer01@example.com');
    const write = (title: string) =>
      app.call('/api/posts', { method: 'POST', cookie, body: { category: 'free', title, body: `<p>${title.length}</p>` } });
    const titleOf = async (response: Response) => ((await response.json()) as { post: { title: string } }).post.title;
    expect((await write('공지\u202e요세하')).status).toBe(400);
    // 붙여 넣을 때 섞이는 해가 없는 글자는 조용히 지운다(SECURITY-REVIEW 재검증 2)
    const zwsp = await write('보이지\u200b않는 글자');
    expect(zwsp.status).toBe(200);
    expect(await titleOf(zwsp)).toBe('보이지않는 글자');
    expect(await titleOf(await write('가운데\ufeff글자\u00ad'))).toBe('가운데글자');
    expect((await write('개발자 👩‍💻 모임')).status).toBe(200);
  });

  it('지우고 나서 비거나 ZWJ·U+FE0F만 남은 제목·댓글은 400(field title·body)이다', async () => {
    const app = openApp(pool);
    const { cookie } = await app.join('writer01@example.com');
    const write = (title: string) =>
      app.call('/api/posts', { method: 'POST', cookie, body: { category: 'free', title, body: '<p>가상 본문</p>' } });
    for (const title of ['\u200b\u200b\u200b', '\u200d\u200d', '\ufe0f\ufe0f', ' \u200d\ufe0f ', '가\u200b']) {
      const response = await write(title);
      expect(response.status, JSON.stringify(title)).toBe(400);
      expect(((await response.json()) as { error: { field?: string } }).error.field).toBe('title');
    }
    const postId = await writePostAndComment(app, cookie);
    const comment = (body: string) => app.call(`/api/posts/${postId}/comments`, { method: 'POST', cookie, body: { body } });
    for (const body of ['\u200b', '\u200d', '\ufe0f', '\u2060\u200d']) {
      const response = await comment(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(((await response.json()) as { error: { field?: string } }).error.field).toBe('body');
    }
  });

  it('댓글은 줄바꿈이 되고, 글자 방향 뒤집기·제어 문자는 400, 단어 잇기(U+2060)는 지우고 저장한다', async () => {
    const app = openApp(pool);
    const { cookie } = await app.join('writer01@example.com');
    const postId = await writePostAndComment(app, cookie);
    const comment = (body: string) => app.call(`/api/posts/${postId}/comments`, { method: 'POST', cookie, body: { body } });
    expect((await comment('첫 줄\n둘째 줄\r\n셋째 줄')).status).toBe(200);
    expect((await comment('👩‍💻 반가워요')).status).toBe(200);
    expect((await comment('방향\u202e뒤집기')).status).toBe(400);
    const joined = await comment('폭\u2060없음');
    expect(joined.status).toBe(200);
    expect(((await joined.json()) as { comment: { body: string } }).comment.body).toBe('폭없음');
    expect((await comment('널\u0000글자')).status).toBe(400);
  });
});

describe('R-2 Cc·Cf가 아닌 보이지 않는 글자', () => {
  const PHOTO = `data:image/jpeg;base64,${Buffer.from([
    0xff, 0xd8,
    0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
    0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0,
    0x12, 0x34, 0xff, 0xd9,
  ]).toString('base64')}`;

  it('이름: "관리자"+한글 채움·결합 자소 잇기, 채움 문자뿐인 이름, 글자 없는 이름은 400(field name)이다', async () => {
    const app = openApp(pool);
    const { cookie } = await app.join('instructor01@example.com', { type: 'INSTRUCTOR', profile: false });
    const save = (name: string) => app.call('/api/me/profile', { method: 'PUT', cookie, body: { name, status: '', photo: PHOTO } });
    for (const name of ['관리자\u3164', '관리자\u034f', '\u3164', '\u2800', '관리자\u0301', '...', '😀']) {
      const response = await save(name);
      expect(response.status, JSON.stringify(name)).toBe(400);
      expect(((await response.json()) as { error: { field?: string } }).error.field).toBe('name');
    }
    expect((await save('김하늘')).status).toBe(200);
  });

  it('글 제목·댓글: U+3164·U+2800은 400이고, ZWJ 이모지와 U+FE0F(❤️)는 된다', async () => {
    const app = openApp(pool);
    const { cookie } = await app.join('writer01@example.com');
    const write = (title: string) =>
      app.call('/api/posts', { method: 'POST', cookie, body: { category: 'free', title, body: '<p>가상 본문</p>' } });
    expect((await write('\u3164\u3164')).status).toBe(400);
    expect((await write('공지\u2800')).status).toBe(400);
    expect((await write('개발자 👩\u200d💻 모임')).status).toBe(200);
    const made = await write('하트 ❤\ufe0f 모임');
    expect(made.status).toBe(200);
    const { post } = (await made.json()) as { post: { id: string } };
    const comment = (body: string) => app.call(`/api/posts/${post.id}/comments`, { method: 'POST', cookie, body: { body } });
    expect((await comment('빈\u3164칸')).status).toBe(400);
    expect((await comment('❤\ufe0f 반가워요')).status).toBe(200);
  });
});

describe('R-3 상태 메시지·기타 직접 입력의 숨은 글자', () => {
  const PHOTO = `data:image/jpeg;base64,${Buffer.from([
    0xff, 0xd8,
    0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
    0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0,
    0x12, 0x34, 0xff, 0xd9,
  ]).toString('base64')}`;

  it('상태 메시지에 글자 방향 뒤집기·채움 문자가 있으면 400(field status)이고, 이모지(ZWJ·FE0F)는 되고, 폭 없는 빈칸은 지운다', async () => {
    const app = openApp(pool);
    const { cookie } = await app.join('instructor01@example.com', { type: 'INSTRUCTOR', profile: false });
    const save = (status: string) => app.call('/api/me/profile', { method: 'PUT', cookie, body: { name: '가상강사', status, photo: PHOTO } });
    const statusOf = async (response: Response) => ((await response.json()) as { me: { profile?: { status: string } } }).me.profile?.status;
    const zwsp = await save('안녕\u200b');
    expect(zwsp.status).toBe(200);
    expect(await statusOf(zwsp)).toBe('안녕');
    // ZWJ만 남으면 빈 상태 메시지로 본다
    expect(await statusOf(await save('\u200d\u200b'))).toBe('');
    for (const status of ['\u202e요세하녕안', '안녕\u3164', '안녕\u2800']) {
      const response = await save(status);
      expect(response.status, JSON.stringify(status)).toBe(400);
      expect(((await response.json()) as { error: { field?: string } }).error.field).toBe('status');
    }
    expect((await save('같이 해요 👩\u200d💻 ❤\ufe0f')).status).toBe(200);
  });

  it("'기타' 직접 입력에 숨은 글자가 있으면 400(그 칸 이름)이다", async () => {
    const app = openApp(pool);
    const { cookie } = await app.join('student01@example.com', { profile: false });
    const fields = { name: '가상수강생', status: '', photo: PHOTO, goal: 'both', prevJobs: ['etc'], prevDomains: [], wantJobs: ['etc'], wantDomains: [], sido: '서울특별시', sigungu: '영등포구', gender: 'f' };
    const save = (extra: Record<string, unknown>) => app.call('/api/me/profile', { method: 'PUT', cookie, body: { ...fields, prevJobEtc: '기획', wantJobEtc: '개발', ...extra } });
    const ok = await save({});
    expect(ok.status, await ok.clone().text()).toBe(200);
    // 사칭용 숨은 글자, 그리고 지우고 나면 비는 '기타'(필수 칸)는 400
    for (const [field, text] of [['prevJobEtc', '기획\u202e'], ['wantJobEtc', '\u3164개발'], ['prevJobEtc', '\u200b\u200d']] as const) {
      const response = await save({ [field]: text });
      expect(response.status, `${field} ${JSON.stringify(text)}`).toBe(400);
      expect(((await response.json()) as { error: { field?: string } }).error.field).toBe(field);
    }
    expect((await save({ wantJobEtc: '개\u200b발' })).status).toBe(200);
  });
});

describe('L5 관리자 명단', () => {
  it('ADMIN이 아닌 사람에게 남의 isAdmin은 false이고, 본인과 ADMIN 보기에서는 true다', async () => {
    const app = openApp(pool);
    const adminA = await app.join('admin-a@example.com', { role: 'ADMIN', name: '가상관리A' });
    const adminB = await app.join('admin-b@example.com', { role: 'ADMIN', name: '가상관리B' });
    const member = await app.join('member01@example.com', { name: '가상회원' });
    const fresh = await app.join('fresh01@example.com', { profile: false });
    const flags = async (cookie: string) =>
      Object.fromEntries(
        ((await (await app.call('/api/bootstrap', { cookie })).json()) as BootstrapResponse).db.users.map((u) => [u.id, u.isAdmin]),
      );

    for (const viewer of [member, fresh]) {
      const seen = await flags(viewer.cookie);
      expect(seen[adminA.id]).toBe(false);
      expect(seen[adminB.id]).toBe(false);
    }
    // 관리자 본인은 자기 것이 true(ADMIN 보기라 다른 관리자도 true)
    expect(await flags(adminA.cookie)).toMatchObject({ [adminA.id]: true, [adminB.id]: true, [member.id]: false });
    // 관리자가 아닌 본인은 false
    expect((await flags(member.cookie))[member.id]).toBe(false);
  });
});

describe('L6 관리자에서 내려간 사람의 관리자 모드 글·댓글', () => {
  it('관리자 모드 공지·댓글은 쓴 사람이 MEMBER로 내려가면 지울 수 없고(403), 다른 ADMIN은 지울 수 있다', async () => {
    const app = openApp(pool);
    const adminA = await app.join('admin-a@example.com', { role: 'ADMIN' });
    const adminB = await app.join('admin-b@example.com', { role: 'ADMIN' });
    const made = await app.call('/api/posts', {
      method: 'POST',
      cookie: adminA.cookie,
      body: { category: 'notice', title: '가상 공지', body: '<p>공지 본문</p>', asAdmin: true },
    });
    const { post } = (await made.json()) as { post: { id: string } };
    const reply = await app.call(`/api/posts/${post.id}/comments`, { method: 'POST', cookie: adminA.cookie, body: { body: '관리자 댓글', asAdmin: true } });
    const { comment } = (await reply.json()) as { comment: { id: string } };
    const own = await app.call(`/api/posts/${post.id}/comments`, { method: 'POST', cookie: adminA.cookie, body: { body: '내 일반 댓글' } });
    const { comment: plain } = (await own.json()) as { comment: { id: string } };

    await pool.query(`update member set role = 'MEMBER' where user_id = $1`, [adminA.id]);
    const delPost = await app.call(`/api/posts/${post.id}`, { method: 'DELETE', cookie: adminA.cookie });
    expect(delPost.status).toBe(403);
    expect(await errorOf(delPost)).toBe('forbidden');
    expect((await app.call(`/api/comments/${comment.id}`, { method: 'DELETE', cookie: adminA.cookie })).status).toBe(403);
    // 관리자 모드가 아닌 자기 댓글은 그대로 지울 수 있다.
    expect((await app.call(`/api/comments/${plain.id}`, { method: 'DELETE', cookie: adminA.cookie })).status).toBe(204);

    expect((await app.call(`/api/comments/${comment.id}`, { method: 'DELETE', cookie: adminB.cookie })).status).toBe(204);
    expect((await app.call(`/api/posts/${post.id}`, { method: 'DELETE', cookie: adminB.cookie })).status).toBe(204);
  });
});
