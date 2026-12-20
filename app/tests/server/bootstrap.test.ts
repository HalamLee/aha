/**
 * GET /api/bootstrap의 me·users(LIVE-PLAN 4.3절, 8.2절 bootstrap.test.ts). 담당: W1.
 * 게시판·채용·소식(load/board.ts·feeds.ts, W2·W3)은 그 워커의 테스트가 자세히 보고, 여기서는 모든 상태의 응답 전체에
 * 이메일이 없는지와 관리자 모드 글의 작성자 숨김처럼 bootstrap 전체에 걸친 규칙만 본다.
 */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BootstrapResponse, LiveUser } from '../../src/live/contract.js';
import { emptyTables, openApp, openTestDb, STUDENT_FIELDS } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

const STUDENT_KEYS = Object.keys(STUDENT_FIELDS);

/** 네 상태(비로그인·미등록·등록·ADMIN)의 사람과 여러 유형의 회원이 있는 모임 */
async function crowd() {
  const app = openApp(pool);
  const { join, call } = app;
  const student = await join('student01@example.com', { name: '김수강' });
  const manager = await join('manager01@example.com', { type: 'MANAGER', name: '박매니저' });
  const instructor = await join('instructor01@example.com', { type: 'INSTRUCTOR', name: '최강사' });
  const admin = await join('admin@example.com', { role: 'ADMIN', name: '정관리' });
  const fresh = await join('fresh01@example.com', { profile: false });
  const before = await join('before01@example.com', { consented: false, profile: false });
  const suspended = await join('gone01@example.com', { name: '이정지' });
  // 승인 대기인 강사(프로필·사진은 미리 등록)
  const waiting = await join('waiting01@example.com', { type: 'INSTRUCTOR', approval: 'pending', name: '대기강사' });
  await pool.query(`insert into profile_photo (user_id, bytes, content_type) values ($1, '\\x00', 'image/jpeg')`, [waiting.id]);
  await pool.query(`update member set status = 'suspended' where user_id = $1`, [suspended.id]);
  // 사진 하나(바이트 검사는 profile.test.ts가 한다)
  await pool.query(`insert into profile_photo (user_id, bytes, content_type) values ($1, '\\x00', 'image/jpeg')`, [student.id]);

  const boot = async (cookie?: string) => {
    const response = await call('/api/bootstrap', cookie ? { cookie } : {});
    expect(response.status).toBe(200);
    const text = await response.text();
    return { text, body: JSON.parse(text) as BootstrapResponse };
  };
  const byId = (users: LiveUser[]) => Object.fromEntries(users.map((user) => [user.id, user]));
  return { ...app, student, manager, instructor, admin, fresh, before, suspended, waiting, boot, byId };
}

describe('보는 사람별 users', () => {
  it('비로그인은 me가 null이고 회원이 없다', async () => {
    const { boot } = await crowd();
    const { body } = await boot();
    expect(body.me).toBeNull();
    expect(body.db.users).toEqual([]);
  });

  it('미등록은 등록한 활성 회원의 이름·isAdmin만 받는다', async () => {
    const { boot, byId, fresh, student, admin, manager, instructor } = await crowd();
    const { body } = await boot(fresh.cookie);
    expect(body.me).toMatchObject({ id: fresh.id, hasProfile: false });
    const users = byId(body.db.users);
    expect(Object.keys(users).sort()).toEqual([student.id, manager.id, instructor.id, admin.id].sort());
    expect(users[student.id]).toEqual({ id: student.id, isAdmin: false, name: '김수강' });
    // 남의 isAdmin은 false(SECURITY-REVIEW L5)
    expect(users[admin.id]).toEqual({ id: admin.id, isAdmin: false, name: '정관리' });
  });

  it('동의 전은 me만 받고 회원은 비로그인처럼 없다(SECURITY-REVIEW L1)', async () => {
    const { boot, before } = await crowd();
    const { body } = await boot(before.cookie);
    expect(body.me).toMatchObject({ id: before.id, hasProfile: false, consentedAt: null });
    expect(body.db.users).toEqual([]);
  });

  it('등록 회원은 유형별 카드 항목을 받는다: 매니저·강사에게는 수강생 항목 키가 아예 없다', async () => {
    const { boot, byId, student, manager, instructor, fresh, suspended } = await crowd();
    const { body } = await boot(student.cookie);
    const users = byId(body.db.users);
    expect(users[fresh.id]).toBeUndefined();
    expect(users[suspended.id]).toBeUndefined();

    expect(users[student.id]).toMatchObject({ type: 'STUDENT', isAdmin: false, tone: 1 });
    expect(users[student.id]?.profile).toMatchObject({ name: '김수강', status: '', ...STUDENT_FIELDS });
    expect(users[student.id]?.profile?.photo).toMatch(new RegExp(`^/api/photos/${student.id}\\?v=\\d+$`));

    for (const [staff, type] of [[manager, 'MANAGER'], [instructor, 'INSTRUCTOR']] as const) {
      const user = users[staff.id]!;
      expect(user.type).toBe(type);
      expect(Object.keys(user.profile ?? {}).sort()).toEqual(['name', 'photo', 'registeredAt', 'status', 'updatedAt']);
      for (const key of STUDENT_KEYS) expect(JSON.stringify(user)).not.toContain(`"${key}"`);
    }
    // 관리 칸은 ADMIN에게만
    for (const user of body.db.users) {
      for (const key of ['role', 'status', 'consentedAt', 'joinedAt', 'realName', 'googleName']) expect(user).not.toHaveProperty(key);
    }
  });

  it('가입 시각(joinedAt·consentedAt)은 ADMIN에게만 내려간다(SECURITY-REVIEW M1)', async () => {
    const { boot, student, manager, instructor, fresh, before, waiting } = await crowd();
    for (const [who, person] of Object.entries({ student, manager, instructor, fresh, before, waiting })) {
      const { body } = await boot(person.cookie);
      for (const key of ['joinedAt', 'consentedAt']) expect(JSON.stringify(body.db), who).not.toContain(`"${key}"`);
    }
    expect((await boot()).body.db.users).toEqual([]);
  });

  it('ADMIN 계정도 자기 유형(수강생)으로 회원 목록에 들어 있다', async () => {
    const { boot, byId, student, admin } = await crowd();
    const user = byId((await boot(student.cookie)).body.db.users)[admin.id];
    // 남에게는 관리자인지 알리지 않는다(SECURITY-REVIEW L5). 본인과 ADMIN 보기에서는 true다.
    expect(user).toMatchObject({ isAdmin: false, type: 'STUDENT' });
    expect(user?.profile).toMatchObject({ name: '정관리', ...STUDENT_FIELDS });
  });

  it('ADMIN은 미등록·정지 회원까지 관리 칸(역할·상태·동의·가입 시각·가입 실명)과 함께 받는다', async () => {
    const { boot, byId, admin, fresh, suspended, student } = await crowd();
    await pool.query(`update member set real_name = '가입실명' where user_id = $1`, [fresh.id]);
    const { body } = await boot(admin.cookie);
    const users = byId(body.db.users);
    expect(Object.keys(users)).toHaveLength(8);
    expect(users[suspended.id]).toMatchObject({ status: 'suspended', role: 'MEMBER' });
    expect(users[fresh.id]).toMatchObject({ status: 'active', type: 'STUDENT', realName: '가입실명' });
    expect(JSON.stringify(body)).not.toContain('구글 이름');
    expect(users[fresh.id]).not.toHaveProperty('profile');
    expect(users[admin.id]).toMatchObject({ role: 'ADMIN', isAdmin: true });
    expect(users[student.id]?.consentedAt).toMatch(/Z$/);
    expect(users[student.id]?.joinedAt).toMatch(/Z$/);
  });
});

describe('me', () => {
  it('내 상태와 유형별 프로필, 내 알림 읽음 키만 담는다', async () => {
    const { boot, student, manager } = await crowd();
    await pool.query(`insert into notif_read (user_id, key) values ($1, 'comment:a'), ($1, 'comment:b'), ($2, 'comment:c')`, [
      student.id,
      manager.id,
    ]);
    const mine = (await boot(student.cookie)).body.me!;
    expect(mine).toMatchObject({ id: student.id, realName: null, role: 'MEMBER', type: 'STUDENT', status: 'active', tone: 1, hasProfile: true });
    expect(mine.consentedAt).toMatch(/Z$/);
    expect(mine.notifRead.sort()).toEqual(['comment:a', 'comment:b']);
    expect(mine.profile).toMatchObject(STUDENT_FIELDS);

    const staff = (await boot(manager.cookie)).body.me!;
    expect(staff).toMatchObject({ type: 'MANAGER', hasProfile: true, notifRead: ['comment:c'] });
    for (const key of STUDENT_KEYS) expect(staff.profile).not.toHaveProperty(key);
  });

  it('동의 전이면 consentedAt이 null이고 프로필이 없다', async () => {
    const { boot, before } = await crowd();
    const me = (await boot(before.cookie)).body.me!;
    expect(me).toMatchObject({ consentedAt: null, hasProfile: false, type: 'STUDENT' });
    expect(me).not.toHaveProperty('profile');
  });
});

describe('승인 대기(2.6절 변경 상자 9번)', () => {
  it('승인 대기인 사람은 ADMIN 말고 아무에게도 보이지 않고, 사진 주소도 막힌다', async () => {
    const { boot, byId, waiting, student, fresh, admin, call } = await crowd();
    for (const viewer of [student, fresh]) {
      expect(byId((await boot(viewer.cookie)).body.db.users)[waiting.id]).toBeUndefined();
    }
    expect((await call(`/api/photos/${waiting.id}`, { cookie: student.cookie })).status).toBe(404);
    const seen = byId((await boot(admin.cookie)).body.db.users)[waiting.id];
    expect(seen).toMatchObject({ approval: 'pending', requestedType: 'INSTRUCTOR', type: 'INSTRUCTOR' });
    expect((await call(`/api/photos/${waiting.id}`, { cookie: admin.cookie })).status).toBe(200);
  });

  it('승인 대기인 사람 자신은 미등록 회원과 같은 범위: 이름만, 공개 채용 열람 가능·스크랩 없음, 다른 사람 사진과 쓰기는 403 needs_approval', async () => {
    const { boot, byId, waiting, student, call } = await crowd();
    await pool.query(
      `insert into job (platform, company, title, url, url_key) values ('wanted', '회사', '공고 제목', 'https://a.example.com/1', 'a.example.com/1')`,
    );
    const { body } = await boot(waiting.cookie);
    expect(body.me).toMatchObject({ id: waiting.id, approval: 'pending', hasProfile: true, type: 'INSTRUCTOR' });
    expect(byId(body.db.users)[student.id]).toEqual({ id: student.id, isAdmin: false, name: '김수강' });
    expect(body.db.jobs).toHaveLength(1);
    expect(body.db.jobs[0]).toMatchObject({ title: '공고 제목' });
    expect(body.db.scraps).toEqual([]);
    const errorCodeOf = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;
    expect(await errorCodeOf(await call(`/api/photos/${student.id}`, { cookie: waiting.cookie }))).toBe('needs_approval');
    const write = await call('/api/posts', { method: 'POST', cookie: waiting.cookie, body: { category: 'free', title: '안녕하세요', body: '<p>반가워요</p>' } });
    expect(await errorCodeOf(write)).toBe('needs_approval');
    const scrap = await call('/api/scraps', { method: 'PUT', cookie: waiting.cookie, body: { targetType: 'post', targetId: '00000000-0000-4000-8000-000000000001', on: true } });
    expect(await errorCodeOf(scrap)).toBe('needs_approval');
  });
});

describe('응답 전체의 규칙', () => {
  it('어느 상태의 응답에도 이메일(@)이 없다', async () => {
    const people = await crowd();
    await pool.query(
      `insert into post (author_id, category, title, body, body_len) values ($1, 'free', '안녕하세요', '<p>반가워요</p>', 5)`,
      [people.student.id],
    );
    for (const cookie of [undefined, people.fresh.cookie, people.before.cookie, people.student.cookie, people.admin.cookie, people.waiting.cookie]) {
      const { text } = await people.boot(cookie);
      expect(text).not.toContain('@');
    }
  });

  it('관리자 모드 글의 authorId는 쓴 사람 본인에게만 채워지고 다른 사람에게는 null이다', async () => {
    const { boot, admin, student, join } = await crowd();
    const otherAdmin = await join('admin02@example.com', { role: 'ADMIN' });
    const { rows } = await pool.query<{ id: string }>(
      `insert into post (author_id, as_admin, category, title, body, body_len) values ($1, true, 'notice', '공지예요', '<p>공지</p>', 2) returning id`,
      [admin.id],
    );
    const postId = rows[0]!.id;
    const authorFor = async (cookie?: string) => (await boot(cookie)).body.db.posts.find((post) => post.id === postId);
    // 게시판 조회(load/board.ts, W2)가 글을 내보낼 때의 규칙이다. 아직 글을 내보내지 않으면 볼 것이 없다.
    for (const cookie of [undefined, student.cookie, otherAdmin.cookie]) {
      const post = await authorFor(cookie);
      if (post) expect(post).toMatchObject({ authorId: null, asAdmin: true });
    }
    const own = await authorFor(admin.cookie);
    if (own) expect(own.authorId).toBe(admin.id);
  });
});
