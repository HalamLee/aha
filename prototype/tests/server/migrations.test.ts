/** 마이그레이션 실행기(참고 구현 그대로)와 001~005의 표·제약(LIVE-PLAN 3절, 2.6절 변경 상자) */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../scripts/runMigrations.js';
import { errorCode } from '../../server/errorCode.js';
import { openLocalDb, type LocalDb } from '../../server/localDb.js';

let db: LocalDb;
let client: pg.Client;
let folder: string;

beforeAll(async () => {
  db = await openLocalDb(0);
});
afterAll(() => db.close());

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'migrations-'));
  client = new pg.Client({ connectionString: db.url });
  await client.connect();
});
afterEach(async () => {
  await client.query('drop schema public cascade');
  await client.query('create schema public');
  await client.end();
  rmSync(folder, { recursive: true });
});

const write = (name: string, sql: string) => writeFileSync(join(folder, name), sql);
const tables = async () =>
  (
    await client.query<{ name: string }>(
      `select table_name as name from information_schema.tables where table_schema = 'public' order by 1`,
    )
  ).rows.map(({ name }) => name);

describe('runMigrations', () => {
  it('이름 순서대로 적용하고 sql이 아닌 파일은 건너뛴다. 두 번 실행해도 결과가 같다', async () => {
    write('002_b.sql', 'create table b (a_id integer references a(id)); insert into b values (1);');
    write('001_a.sql', 'create table a (id integer primary key); insert into a values (1);');
    write('.gitkeep', '');
    expect(await runMigrations(client, folder)).toEqual(['001_a.sql', '002_b.sql']);
    expect(await runMigrations(client, folder)).toEqual([]);
    expect((await client.query('select a_id from b')).rows).toEqual([{ a_id: 1 }]);
  });

  it('가운데서 실패하면 그 파일만 모두 취소하고, 오류에는 파일 이름과 종류만 남긴다', async () => {
    write('001_a.sql', 'create table a (id integer);');
    write('002_b.sql', 'create table b (id integer); insert into a values (1); select 1 / 0;');
    const error = await runMigrations(client, folder).catch((reason: unknown) => reason);
    expect(String(error)).toMatch(/002_b\.sql.*\(22012\)/);
    expect(inspect(error)).not.toContain('division by zero');
    expect(await tables()).toEqual(['a', 'schema_migration']);
    expect((await client.query('select id from a')).rows).toEqual([]);
  });
});

describe('migrations/ 001~005', () => {
  /** 실제 마이그레이션을 적용하고, 회원 한 명(u1, 프로필 등록 전)을 만든다. */
  const setUp = async () => {
    expect(await runMigrations(client, 'migrations')).toEqual([
      '001_auth.sql',
      '002_member.sql',
      '003_board.sql',
      '004_feeds.sql',
      '005_notif.sql',
    ]);
    await client.query(
      `insert into "user" (id, name, email, "emailVerified") values ('u1', '', 'u1@example.com', true)`,
    );
    await client.query(`insert into member (user_id) values ('u1')`);
  };
  /** 제약에 걸리면 PostgreSQL 오류 코드를 돌려준다. 걸리지 않으면 'ok' */
  const codeOf = async (sql: string, values: unknown[] = []) => {
    try {
      await client.query(sql, values);
      return 'ok';
    } catch (error) {
      return errorCode(error);
    }
  };
  const CHECK = '23514';
  const FOREIGN_KEY = '23503';

  it('두 번 실행해도 같은 결과이고 표가 모두 있다', async () => {
    await setUp();
    expect(await runMigrations(client, 'migrations')).toEqual([]);
    expect(await tables()).toEqual([
      'account', 'comment', 'heart', 'job', 'member', 'news', 'notif_read', 'post', 'post_view', 'profile',
      'profile_photo', 'rateLimit', 'schema_migration', 'scrap', 'session', 'staff_email', 'student_profile', 'user', 'verification',
    ]);
  });

  it('회원의 기본값: MEMBER, 유형 없음, active, 동의 전, 바탕 1', async () => {
    await setUp();
    const { rows } = await client.query('select role, type, status, consented_at, tone from member');
    expect(rows).toEqual([{ role: 'MEMBER', type: null, status: 'active', consented_at: null, tone: 1 }]);
    expect(await codeOf(`update member set role = 'OWNER'`)).toBe(CHECK);
    expect(await codeOf(`update member set type = 'TEACHER'`)).toBe(CHECK);
  });

  it('수강생 항목은 공통 프로필 없이 저장할 수 없고, 필수 칸이 비면 거절한다', async () => {
    await setUp();
    const student = `insert into student_profile (user_id, goal, prev_jobs, want_jobs, sido, sigungu, gender)
                     values ('u1', 'job', $1, $2, '서울특별시', '영등포구', 'f')`;
    expect(await codeOf(student, [['pm'], ['pm']])).toBe(FOREIGN_KEY);
    await client.query(`insert into profile (user_id, name) values ('u1', '가나다')`);
    expect(await codeOf(student, [[], ['pm']])).toBe(CHECK);
    expect(await codeOf(student, [['pm'], []])).toBe(CHECK);
    expect(await codeOf(student, [['pm'], ['pm']])).toBe('ok');
    expect(await codeOf(`insert into profile (user_id, name) values ('u2', '')`)).not.toBe('ok');
    expect(await codeOf(`update profile set name = $1`, ['가'.repeat(21)])).toBe(CHECK);
  });

  it('강사·매니저 이메일은 소문자만, 유형은 MANAGER·INSTRUCTOR만', async () => {
    await setUp();
    expect(await codeOf(`insert into staff_email (email, type) values ('Teacher@example.com', 'INSTRUCTOR')`)).toBe(CHECK);
    expect(await codeOf(`insert into staff_email (email, type) values ('teacher@example.com', 'STUDENT')`)).toBe(CHECK);
    expect(await codeOf(`insert into staff_email (email, type) values ('not-an-email', 'MANAGER')`)).toBe(CHECK);
    expect(await codeOf(`insert into staff_email (email, type) values ('teacher@example.com', 'INSTRUCTOR')`)).toBe('ok');
  });

  it('글: 관리자 모드 기본 꺼짐, 공지는 관리자 모드로만, 고정은 공지만', async () => {
    await setUp();
    const post = (category: string, asAdmin: boolean, pinned: boolean) =>
      codeOf(
        `insert into post (author_id, as_admin, category, title, body, body_len, pinned) values ('u1', $1, $2, '제목입니다', '<p>본문</p>', 2, $3)`,
        [asAdmin, category, pinned],
      );
    expect(await post('notice', false, false)).toBe(CHECK);
    expect(await post('free', false, true)).toBe(CHECK);
    expect(await post('free', true, true)).toBe(CHECK);
    expect(await post('notice', true, true)).toBe('ok');
    expect(await post('free', false, false)).toBe('ok');
    expect(await post('event', false, false)).toBe(CHECK);
    await client.query(`insert into post (author_id, category, title, body, body_len) values ('u1', 'ask', '제목입니다', 'x', 1)`);
    const { rows } = await client.query(`select as_admin, pinned from post where category = 'ask'`);
    expect(rows).toEqual([{ as_admin: false, pinned: false }]);
  });

  it('댓글의 관리자 모드도 기본 꺼짐, 회원을 지우면 글은 남고 작성자만 비워진다', async () => {
    await setUp();
    const { rows } = await client.query<{ id: string }>(
      `insert into post (author_id, category, title, body, body_len) values ('u1', 'free', '제목입니다', 'x', 1) returning id`,
    );
    await client.query(`insert into comment (post_id, author_id, body) values ($1, 'u1', '댓글')`, [rows[0]!.id]);
    expect((await client.query('select as_admin from comment')).rows).toEqual([{ as_admin: false }]);
    await client.query(`delete from "user" where id = 'u1'`);
    expect((await client.query('select author_id from post')).rows).toEqual([{ author_id: null }]);
    expect((await client.query('select author_id from comment')).rows).toEqual([{ author_id: null }]);
  });

  it('채용·소식 원문 링크의 표준 모양은 겹칠 수 없고, http(s) 링크만 받는다', async () => {
    await setUp();
    const job = (url: string, key: string) =>
      codeOf(`insert into job (platform, company, title, url, url_key) values ('wanted', '회사', '공고 제목', $1, $2)`, [url, key]);
    expect(await job('https://a.example.com/1', 'a.example.com/1')).toBe('ok');
    expect(await job('https://a.example.com/1?utm_source=x', 'a.example.com/1')).toBe('23505');
    expect(await job('javascript:alert(1)', 'x')).toBe(CHECK);
  });
});
