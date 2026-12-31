/** 마이그레이션 실행기(참고 구현 그대로)와 001~015의 표·제약(LIVE-PLAN 3절, 2.6절 변경 상자) */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

describe('migrations/ 001~015', () => {
  /** 실제 마이그레이션을 적용하고, 회원 한 명(u1, 프로필 등록 전)을 만든다. */
  const setUp = async () => {
    expect(await runMigrations(client, 'migrations')).toEqual([
      '001_auth.sql',
      '002_member.sql',
      '003_board.sql',
      '004_feeds.sql',
      '005_notif.sql',
      '006_approval.sql',
      '007_app_rate.sql',
      '008_member_real_name.sql',
      '009_news_insight.sql',
      '010_job_link.sql',
      '011_job_image.sql',
      '012_job_logo.sql',
      '013_job_employment.sql',
      '014_news_yozm.sql',
      '014_post_promo.sql',
      '015_news_ai_category.sql',
      '016_post_body_limit.sql',
      '017_job_region.sql',
      '018_job_career.sql',
      '019_job_career_recheck.sql',
      '020_anon_board.sql',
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
      'account', 'app_rate', 'comment', 'heart', 'job', 'job_link', 'member', 'news', 'notif_read', 'post', 'post_view', 'profile',
      'profile_photo', 'rateLimit', 'schema_migration', 'scrap', 'session', 'student_profile', 'user', 'verification',
    ]);
  });

  it('회원의 기본값: MEMBER, 유형 없음, active, 동의 전, 바탕 1, 승인됨(신청 없음)', async () => {
    await setUp();
    const { rows } = await client.query('select role, type, status, consented_at, real_name, tone, approval, requested_type, requested_at from member');
    expect(rows).toEqual([
      { role: 'MEMBER', type: null, status: 'active', consented_at: null, real_name: null, tone: 1, approval: 'approved', requested_type: null, requested_at: null },
    ]);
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

  it('가입 승인: 대기·거절은 강사·매니저만, 값은 정해진 셋만', async () => {
    await setUp();
    expect(await codeOf(`update member set type = 'STUDENT', approval = 'pending'`)).toBe(CHECK);
    expect(await codeOf(`update member set type = null, approval = 'pending'`)).toBe(CHECK);
    expect(await codeOf(`update member set type = 'INSTRUCTOR', approval = 'waiting'`)).toBe(CHECK);
    expect(await codeOf(`update member set requested_type = 'TEACHER'`)).toBe(CHECK);
    expect(await codeOf(`update member set type = 'MANAGER', approval = 'pending', requested_at = now()`)).toBe('ok');
    expect(await codeOf(`update member set approval = 'rejected'`)).toBe('ok');
  });

  it('이미 있던 회원은 006을 적용하면 모두 승인됨이고, 강사·매니저 이메일 표는 없어진다', async () => {
    const files = ['001_auth.sql', '002_member.sql', '003_board.sql', '004_feeds.sql', '005_notif.sql'];
    for (const name of files) writeFileSync(join(folder, name), readFileSync(join('migrations', name)));
    await runMigrations(client, folder);
    await client.query(`insert into "user" (id, name, email, "emailVerified") values ('u1', '', 'u1@example.com', true)`);
    await client.query(`insert into member (user_id, type, consented_at) values ('u1', 'INSTRUCTOR', now())`);
    await client.query(`insert into staff_email (email, type) values ('teacher@example.com', 'INSTRUCTOR')`);
    writeFileSync(join(folder, '006_approval.sql'), readFileSync(join('migrations', '006_approval.sql')));
    expect(await runMigrations(client, folder)).toEqual(['006_approval.sql']);
    expect((await client.query('select type, approval from member')).rows).toEqual([{ type: 'INSTRUCTOR', approval: 'approved' }]);
    expect(await tables()).not.toContain('staff_email');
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

  it('추가 원문 링크(010): 표준 모양은 추가 링크끼리 겹칠 수 없고, 한 공고에 7개까지, http(s)만 받는다', async () => {
    await setUp();
    const { rows } = await client.query<{ id: string }>(
      `insert into job (platform, company, title, url, url_key) values ('wanted', '회사', '공고 제목', 'https://a.example.com/1', 'k0') returning id`,
    );
    const id = rows[0]!.id;
    const link = (position: number, url: string, key: string, platform = 'saramin') =>
      codeOf(`insert into job_link (job_id, position, platform, url, url_key) values ($1, $2, $3, $4, $5)`, [id, position, platform, url, key]);
    expect(await link(1, 'https://b.example.com/1', 'k1')).toBe('ok');
    expect(await link(2, 'https://b.example.com/1?x', 'k1')).toBe('23505');
    expect(await link(1, 'https://b.example.com/2', 'k2')).toBe('23505');
    expect(await link(8, 'https://b.example.com/3', 'k3')).toBe(CHECK);
    expect(await link(2, 'javascript:alert(1)', 'k4')).toBe(CHECK);
    expect(await link(2, 'https://b.example.com/5', 'k5', 'linkedin')).toBe(CHECK);
    expect((await client.query('select posted_on from job')).rows).toEqual([{ posted_on: null }]);
  });

  it('이미 있던 공고는 010을 적용해도 그대로이고, 추가 링크 없이 게시일만 비어 있다', async () => {
    const files = readdirSync('migrations').filter((name) => name.endsWith('.sql') && name < '010');
    for (const name of files) writeFileSync(join(folder, name), readFileSync(join('migrations', name)));
    await runMigrations(client, folder);
    await client.query(`insert into job (platform, company, title, url, url_key) values ('wanted', '회사', '공고 제목', 'https://a.example.com/1', 'k0')`);
    writeFileSync(join(folder, '010_job_link.sql'), readFileSync(join('migrations', '010_job_link.sql')));
    expect(await runMigrations(client, folder)).toEqual(['010_job_link.sql']);
    expect((await client.query('select company, url, url_key, posted_on from job')).rows).toEqual([
      { company: '회사', url: 'https://a.example.com/1', url_key: 'k0', posted_on: null },
    ]);
    expect((await client.query('select count(*)::int as n from job_link')).rows).toEqual([{ n: 0 }]);
  });

  it('소식 분류(015): 핀테크·PM·개발·AI만 받고, 이미 있던 글은 그대로다', async () => {
    const files = readdirSync('migrations').filter((name) => name.endsWith('.sql') && name < '015');
    for (const name of files) writeFileSync(join(folder, name), readFileSync(join('migrations', name)));
    await runMigrations(client, folder);
    const news = (category: string) =>
      codeOf(`insert into news (platform, category, outlet, title, url, url_key, published_at) values ('web', $1, '매체', '소식 제목', 'https://n.example.com/' || $1, 'n.example.com/' || $1, now())`, [category]);
    expect(await news('pm')).toBe('ok');
    expect(await news('ai')).toBe(CHECK);
    writeFileSync(join(folder, '015_news_ai_category.sql'), readFileSync(join('migrations', '015_news_ai_category.sql')));
    expect(await runMigrations(client, folder)).toEqual(['015_news_ai_category.sql']);
    expect((await client.query('select category from news')).rows).toEqual([{ category: 'pm' }]);
    expect(await news('ai')).toBe('ok');
    expect(await news('fintech')).toBe('ok');
    expect(await news('dev')).toBe('ok');
    expect(await news('etc')).toBe(CHECK);
  });

  it('이미지 주소(011): 이미 있던 공고는 빈 목록이 되고, 한 공고에 10개까지만 받는다', async () => {
    const files = readdirSync('migrations').filter((name) => name.endsWith('.sql') && name < '011');
    for (const name of files) writeFileSync(join(folder, name), readFileSync(join('migrations', name)));
    await runMigrations(client, folder);
    await client.query(`insert into job (platform, company, title, url, url_key) values ('wanted', '회사', '공고 제목', 'https://a.example.com/1', 'k0')`);
    writeFileSync(join(folder, '011_job_image.sql'), readFileSync(join('migrations', '011_job_image.sql')));
    expect(await runMigrations(client, folder)).toEqual(['011_job_image.sql']);
    expect((await client.query('select title, image_urls from job')).rows).toEqual([{ title: '공고 제목', image_urls: [] }]);
    const set = async (n: number) => {
      try {
        await client.query('update job set image_urls = $1::text[]', [Array.from({ length: n }, (_, i) => `https://i.ibb.co/${i}.png`)]);
        return 'ok';
      } catch (error) {
        return errorCode(error);
      }
    };
    expect(await set(10)).toBe('ok');
    expect(await set(11)).toBe('23514');
  });

  it('회사 로고 주소(012): 이미 있던 공고는 비어 있고, 500자까지만 받는다', async () => {
    const files = readdirSync('migrations').filter((name) => name.endsWith('.sql') && name < '012');
    for (const name of files) writeFileSync(join(folder, name), readFileSync(join('migrations', name)));
    await runMigrations(client, folder);
    await client.query(`insert into job (platform, company, title, url, url_key) values ('wanted', '회사', '공고 제목', 'https://a.example.com/1', 'k0')`);
    writeFileSync(join(folder, '012_job_logo.sql'), readFileSync(join('migrations', '012_job_logo.sql')));
    expect(await runMigrations(client, folder)).toEqual(['012_job_logo.sql']);
    expect((await client.query('select title, logo_url from job')).rows).toEqual([{ title: '공고 제목', logo_url: null }]);
    const set = async (value: string) => {
      try {
        await client.query('update job set logo_url = $1', [value]);
        return 'ok';
      } catch (error) {
        return errorCode(error);
      }
    };
    expect(await set('a'.repeat(500))).toBe('ok');
    expect(await set('a'.repeat(501))).toBe('23514');
  });

  it('지역(017): 이미 있던 공고는 모두 서울이고 근무지는 그대로다. 서울·경기만 받는다', async () => {
    const files = readdirSync('migrations').filter((name) => name.endsWith('.sql') && name < '017');
    for (const name of files) writeFileSync(join(folder, name), readFileSync(join('migrations', name)));
    await runMigrations(client, folder);
    await client.query(`insert into job (platform, company, title, url, url_key, location) values ('wanted', '회사', '공고 제목', 'https://a.example.com/1', 'k0', '경기 성남시')`);
    writeFileSync(join(folder, '017_job_region.sql'), readFileSync(join('migrations', '017_job_region.sql')));
    expect(await runMigrations(client, folder)).toEqual(['017_job_region.sql']);
    expect((await client.query('select region, location from job')).rows).toEqual([{ region: 'seoul', location: '경기 성남시' }]);
    expect(await codeOf(`update job set region = 'gyeonggi'`)).toBe('ok');
    expect(await codeOf(`update job set region = 'busan'`)).toBe(CHECK);
    expect(await codeOf(`update job set region = null`)).toBe('23502');
  });
});
