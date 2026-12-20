/** 가입 동의, 프로필 등록·수정(유형별 검증), 프로필 사진(LIVE-PLAN 4.1·4.4·7절, 8.2절 profile.test.ts). 담당: W1 */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Me, MeResponse } from '../../src/live/contract.js';
import { readPhoto } from '../../server/photo.js';
import { emptyTables, errorOf, openApp, openTestDb, STUDENT_FIELDS } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

// ── 시험용 사진(이 파일 안의 도우미) ─────────────────────────

const bytes = (...parts: (number[] | Uint8Array)[]) => Buffer.concat(parts.map((part) => Buffer.from(part)));
const segment = (marker: number, data: number[] | Uint8Array) =>
  bytes([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255], data);

/** 구조가 올바른 JPEG(크기 구역 + 그림 구역). pad만큼 주석 구역으로 크기를 늘린다. */
function jpeg(width = 256, height = 256, pad = 0): Buffer {
  const comments: Buffer[] = [];
  for (let left = pad; left > 0; left -= 60_000) comments.push(segment(0xfe, new Uint8Array(Math.min(left, 60_000))));
  return bytes(
    [0xff, 0xd8],
    ...comments,
    segment(0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]),
    segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]),
    [0x12, 0x34, 0x56, 0x78],
    [0xff, 0xd9],
  );
}

/** 무손실 WebP(VP8L) 머리만 있는 파일 */
function webp(width = 256, height = 256): Buffer {
  const bits = (width - 1) | ((height - 1) << 14);
  const data = [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255, 0];
  const chunk = bytes(Buffer.from('VP8L'), [data.length, 0, 0, 0], data);
  return bytes(Buffer.from('RIFF'), [chunk.length + 4, 0, 0, 0], Buffer.from('WEBP'), chunk);
}

const dataUrl = (file: Buffer, type = 'jpeg') => `data:image/${type};base64,${file.toString('base64')}`;
const PHOTO = dataUrl(jpeg());
const PNG = dataUrl(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], new Uint8Array(64)), 'jpeg');

const STUDENT = { name: '김하늘', status: '반가워요', ...STUDENT_FIELDS, prevJobs: [...STUDENT_FIELDS.prevJobs], prevDomains: [...STUDENT_FIELDS.prevDomains], wantJobs: [...STUDENT_FIELDS.wantJobs], wantDomains: [...STUDENT_FIELDS.wantDomains] };
const STAFF = { name: '이강사', status: '질문 환영해요' };

// ── 부르기 ─────────────────────────────────────────────

function opened() {
  const app = openApp(pool);
  const save = (cookie: string, body: unknown) => app.call('/api/me/profile', { method: 'PUT', cookie, body });
  const meOf = async (response: Response): Promise<Me> => ((await response.json()) as MeResponse).me;
  /** 동의만 마친(프로필 미등록) 회원 */
  const fresh = (email: string, type?: 'MANAGER' | 'INSTRUCTOR' | 'STUDENT') => app.join(email, { profile: false, ...(type ? { type } : {}) });
  return { ...app, save, meOf, fresh };
}

const fieldOf = async (response: Response) => ((await response.json()) as { error?: { field?: string } }).error?.field;

describe('가입 동의(POST /api/me/consent)', () => {
  it('동의 전에는 프로필 저장이 403 needs_consent, 동의하면 me에 동의 시각이 생긴다', async () => {
    const { call, join, save, meOf } = opened();
    const { cookie } = await join('member01@example.com', { consented: false, profile: false });
    expect(await errorOf(await save(cookie, { ...STUDENT, photo: PHOTO }))).toBe('needs_consent');

    const response = await call('/api/me/consent', { method: 'POST', cookie, body: { termsVersion: '2026-12-19', type: 'STUDENT', name: '  김하늘  ' } });
    expect(response.status).toBe(200);
    const me = await meOf(response);
    expect(me.consentedAt).toMatch(/Z$/);
    expect(me).toMatchObject({ realName: '김하늘', hasProfile: false, type: 'STUDENT', approval: 'approved', requestedType: 'STUDENT' });
    expect((await save(cookie, { ...STUDENT, photo: PHOTO })).status).toBe(200);
  });

  it.each(['MANAGER', 'INSTRUCTOR'] as const)('%s를 고르면 승인 대기(신청 시각 기록)로 가입되고, 다시 동의하면 409', async (type) => {
    const { call, join, meOf } = opened();
    const { cookie, id } = await join(`${type.toLowerCase()}@example.com`, { consented: false, profile: false });
    const me = await meOf(await call('/api/me/consent', { method: 'POST', cookie, body: { termsVersion: 'v1', type, name: '윤하늘' } }));
    expect(me).toMatchObject({ realName: '윤하늘', hasProfile: false, type, approval: 'pending', requestedType: type });
    const { rows } = await pool.query<{ requested_at: Date | null }>('select requested_at from member where user_id = $1', [id]);
    expect(rows[0]?.requested_at).toBeInstanceOf(Date);
    const again = await call('/api/me/consent', { method: 'POST', cookie, body: { termsVersion: 'v1', type: 'STUDENT', name: '김하늘' } });
    expect(again.status).toBe(409);
    expect((await pool.query('select type, approval, real_name from member where user_id = $1', [id])).rows).toEqual([{ type, approval: 'pending', real_name: '윤하늘' }]);
  });

  it('이름 누락·공백·예약어·숨은 문자·기호만 있는 이름·21자 이상은 거절하고 20자까지 저장한다', async () => {
    const { call, join, meOf } = opened();
    const { cookie } = await join('name@example.com', { consented: false, profile: false });
    const submit = (name?: string) => call('/api/me/consent', { method: 'POST', cookie, body: { termsVersion: 'v1', type: 'STUDENT', name } });
    for (const name of [undefined, '', '  ', '관 리 자', '김\u200b하윤', '김\n하윤', '!!', '가'.repeat(21)]) {
      const response = await submit(name);
      expect(response.status).toBe(400);
      expect(await fieldOf(response)).toBe('name');
    }
    expect((await meOf(await submit('가'.repeat(20)))).realName).toBe('가'.repeat(20));
  });

  it('약관 버전이 없거나 20자를 넘으면 400, 로그인하지 않았으면 401', async () => {
    const { call, join } = opened();
    const { cookie } = await join('member02@example.com', { consented: false, profile: false });
    const bodies = [
      {},
      { termsVersion: 'v1' }, // 회원 구분은 꼭 골라야 해요
      { termsVersion: 'v1', type: 'ADMIN' },
      { termsVersion: '', type: 'STUDENT' },
      { termsVersion: 'x'.repeat(21), type: 'STUDENT' },
      { termsVersion: 'v1', type: 'STUDENT', extra: 1 },
    ];
    for (const body of bodies) {
      const response = await call('/api/me/consent', { method: 'POST', cookie, body: { ...body, name: '김하늘' } });
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    expect(await errorOf(await call('/api/me/consent', { method: 'POST', body: { termsVersion: 'v1', type: 'STUDENT', name: '김하늘' } }))).toBe('signed_out');
  });
});

describe('수강생 프로필', () => {
  it('사진·수강생 항목을 모두 보내면 등록되고, me에 수강생 항목과 사진 주소가 있다', async () => {
    const { fresh, save, meOf } = opened();
    const { cookie, id } = await fresh('member03@example.com');
    const response = await save(cookie, { ...STUDENT, photo: PHOTO });
    expect(response.status).toBe(200);
    const me = await meOf(response);
    expect(me).toMatchObject({ id, type: 'STUDENT', hasProfile: true });
    expect(me.profile).toMatchObject({ name: '김하늘', status: '반가워요', goal: 'job', prevJobs: ['pm'], sido: '서울특별시', gender: 'f' });
    expect(me.profile?.photo).toMatch(new RegExp(`^/api/photos/${id}\\?v=\\d+$`));
  });

  it.each([
    ['사진 없음', { ...STUDENT }, 'photo'],
    ['성별 없음', { ...STUDENT, photo: PHOTO, gender: undefined }, 'gender'],
    ['지역 없음', { ...STUDENT, photo: PHOTO, sido: undefined }, 'sido'],
    ['시·도와 맞지 않는 구', { ...STUDENT, photo: PHOTO, sigungu: '해운대구' }, 'sigungu'],
    ['목록에 없는 직무 코드', { ...STUDENT, photo: PHOTO, prevJobs: ['astronaut'] }, 'prevJobs'],
    ['경력 없음과 다른 직무를 함께', { ...STUDENT, photo: PHOTO, prevJobs: ['none', 'pm'] }, 'prevJobs'],
    ['희망 직무에 경력 없음', { ...STUDENT, photo: PHOTO, wantJobs: ['none'] }, 'wantJobs'],
    ['희망 직무 없음', { ...STUDENT, photo: PHOTO, wantJobs: [] }, 'wantJobs'],
    ['무관과 다른 도메인', { ...STUDENT, photo: PHOTO, wantDomains: ['any', 'fintech'] }, 'wantDomains'],
    ['같은 코드 두 번', { ...STUDENT, photo: PHOTO, wantDomains: ['fintech', 'fintech'] }, 'wantDomains'],
    ['기타를 골랐는데 글이 없음', { ...STUDENT, photo: PHOTO, prevJobs: ['etc'] }, 'prevJobEtc'],
    ['이름 없음', { ...STUDENT, photo: PHOTO, name: '   ' }, 'name'],
    ['이름 21자', { ...STUDENT, photo: PHOTO, name: '가'.repeat(21) }, 'name'],
    ['이름에 줄바꿈', { ...STUDENT, photo: PHOTO, name: '김\n하늘' }, 'name'],
    ['상태 메시지 51자', { ...STUDENT, photo: PHOTO, status: '가'.repeat(51) }, 'status'],
    ['참여 목적 값이 틀림', { ...STUDENT, photo: PHOTO, goal: 'fun' }, 'goal'],
    ['모르는 칸', { ...STUDENT, photo: PHOTO, email: 'x@example.com' }, 'email'],
  ])('%s이면 400이고 아무것도 저장하지 않는다', async (_name, body, field) => {
    const { fresh, save } = opened();
    const { cookie, id } = await fresh('member04@example.com');
    const response = await save(cookie, body);
    expect(response.status).toBe(400);
    expect(await fieldOf(response)).toBe(field);
    expect((await pool.query('select 1 from profile where user_id = $1', [id])).rowCount).toBe(0);
  });

  it('이전 도메인에는 전공을 고를 수 있고, 기타를 고르지 않으면 직접 적은 글은 버린다', async () => {
    const { fresh, save, meOf } = opened();
    const { cookie } = await fresh('member05@example.com');
    const body = { ...STUDENT, photo: PHOTO, prevJobs: ['etc'], prevJobEtc: ' 바리스타 ', prevDomains: ['major_business'], wantJobEtc: '버릴 글' };
    const me = await meOf(await save(cookie, body));
    expect(me.profile).toMatchObject({ prevJobs: ['etc'], prevJobEtc: '바리스타', prevDomains: ['major_business'] });
    expect(me.profile).not.toHaveProperty('wantJobEtc');
  });

  it('수정할 때 사진을 빼면 기존 사진을 그대로 두고 나머지는 바꾼다', async () => {
    const { fresh, save, meOf } = opened();
    const { cookie, id } = await fresh('member06@example.com');
    const first = await meOf(await save(cookie, { ...STUDENT, photo: PHOTO }));
    const before = (await pool.query('select bytes, updated_at from profile_photo where user_id = $1', [id])).rows[0];
    const second = await meOf(await save(cookie, { ...STUDENT, name: '김바다', sido: '경기도', sigungu: '광명시' }));
    expect(second.profile).toMatchObject({ name: '김바다', sido: '경기도', sigungu: '광명시' });
    expect(second.profile?.photo).toBe(first.profile?.photo);
    expect(second.profile?.registeredAt).toBe(first.profile?.registeredAt);
    expect((await pool.query('select bytes, updated_at from profile_photo where user_id = $1', [id])).rows[0]).toEqual(before);
  });

  it('관리자가 수강생으로 바꿔 수강생 항목이 없는 사람은 수강생 칸을 채우면 다시 등록 상태가 된다', async () => {
    const { fresh, save, meOf, call } = opened();
    const { cookie, id } = await fresh('member07@example.com', 'MANAGER');
    expect((await save(cookie, { ...STAFF, photo: PHOTO })).status).toBe(200);
    await pool.query(`update member set type = 'STUDENT' where user_id = $1`, [id]);
    const unregistered = (await (await call('/api/bootstrap', { cookie })).json()) as { me: Me };
    expect(unregistered.me.hasProfile).toBe(false);
    expect((await save(cookie, { ...STAFF })).status).toBe(400);
    expect((await meOf(await save(cookie, { ...STUDENT }))).hasProfile).toBe(true);
  });
});

describe('매니저·강사 프로필', () => {
  it.each(['MANAGER', 'INSTRUCTOR'] as const)('%s는 사진·이름·상태 메시지만으로 등록되고 수강생 항목 키가 없다', async (type) => {
    const { fresh, save, meOf } = opened();
    const { cookie } = await fresh(`${type.toLowerCase()}@example.com`, type);
    const me = await meOf(await save(cookie, { ...STAFF, photo: PHOTO }));
    expect(me).toMatchObject({ type, hasProfile: true });
    expect(Object.keys(me.profile ?? {}).sort()).toEqual(['name', 'photo', 'registeredAt', 'status', 'updatedAt']);
  });

  it('승인 대기인 강사도 프로필을 미리 저장할 수 있고, 자기 사진은 볼 수 있다', async () => {
    const { join, save, meOf, call } = opened();
    const { cookie, id } = await join('teacher@example.com', { type: 'INSTRUCTOR', approval: 'pending', profile: false });
    const me = await meOf(await save(cookie, { ...STAFF, photo: PHOTO }));
    expect(me).toMatchObject({ type: 'INSTRUCTOR', approval: 'pending', hasProfile: true });
    const photo = await call(me.profile!.photo, { cookie });
    expect(photo.status).toBe(200);
    expect(await errorOf(await call(`/api/photos/${id}x`, { cookie }))).toBe('needs_approval');
  });

  it('사진이 없으면 400, 수강생 칸을 같이 보내면 400', async () => {
    const { fresh, save } = opened();
    const { cookie } = await fresh('manager@example.com', 'MANAGER');
    const noPhoto = await save(cookie, STAFF);
    expect(noPhoto.status).toBe(400);
    expect(await fieldOf(noPhoto)).toBe('photo');
    const withStudent = await save(cookie, { ...STUDENT, photo: PHOTO });
    expect(withStudent.status).toBe(400);
    expect(await fieldOf(withStudent)).toBe('goal');
  });

  it('매니저·강사로 저장해도 남아 있던 수강생 항목은 지우지 않는다(다시 수강생이 되면 그대로 보임)', async () => {
    const { fresh, save } = opened();
    const { cookie, id } = await fresh('member08@example.com');
    expect((await save(cookie, { ...STUDENT, photo: PHOTO })).status).toBe(200);
    await pool.query(`update member set type = 'INSTRUCTOR' where user_id = $1`, [id]);
    expect((await save(cookie, { ...STAFF })).status).toBe(200);
    expect((await pool.query('select 1 from student_profile where user_id = $1', [id])).rowCount).toBe(1);
  });
});

describe('유형은 본인이 바꿀 수 없다', () => {
  it('정해진 유형과 다른 type을 보내면 409 type_locked, 같은 type이면 저장한다', async () => {
    const { fresh, save } = opened();
    const { cookie, id } = await fresh('member09@example.com');
    const locked = await save(cookie, { ...STAFF, photo: PHOTO, type: 'INSTRUCTOR' });
    expect(locked.status).toBe(409);
    expect(await errorOf(locked)).toBe('type_locked');
    expect((await pool.query('select type from member where user_id = $1', [id])).rows).toEqual([{ type: 'STUDENT' }]);
    expect((await save(cookie, { ...STUDENT, photo: PHOTO, type: 'STUDENT' })).status).toBe(200);
    expect(await errorOf(await save(cookie, { ...STUDENT, type: 'MANAGER' }))).toBe('type_locked');
  });

  it('모르는 type은 400, 유형이 정해지지 않은 회원의 저장도 400', async () => {
    const { fresh, save } = opened();
    const { cookie, id } = await fresh('member10@example.com');
    expect(await fieldOf(await save(cookie, { ...STUDENT, photo: PHOTO, type: 'ADMIN' }))).toBe('type');
    await pool.query('update member set type = null where user_id = $1', [id]);
    const response = await save(cookie, { ...STUDENT, photo: PHOTO });
    expect(response.status).toBe(400);
    expect(await fieldOf(response)).toBe('type');
  });
});

describe('사진 검사', () => {
  it.each([
    ['PNG 바이트', PNG],
    ['128×128 JPEG', dataUrl(jpeg(128, 128))],
    ['256×255 WebP', dataUrl(webp(256, 255), 'webp')],
    ['dataURL이 아님', 'https://img.example.com/a.jpg'],
    ['gif 종류', `data:image/gif;base64,${jpeg().toString('base64')}`],
    ['base64가 깨짐', 'data:image/jpeg;base64,@@@'],
  ])('%s은 400 field photo', async (_name, photo) => {
    const { fresh, save } = opened();
    const { cookie } = await fresh('member11@example.com');
    const response = await save(cookie, { ...STUDENT, photo });
    expect(response.status).toBe(400);
    expect(await fieldOf(response)).toBe('photo');
  });

  it('256×256 WebP는 받고, 종류는 바이트로 정한다', async () => {
    const { fresh, save, call } = opened();
    const { cookie, id } = await fresh('member12@example.com');
    // 글자로는 jpeg라고 했지만 바이트는 WebP다.
    expect((await save(cookie, { ...STUDENT, photo: dataUrl(webp(), 'jpeg') })).status).toBe(200);
    const response = await call(`/api/photos/${id}`, { cookie });
    expect(response.headers.get('content-type')).toBe('image/webp');
  });

  it('200KB를 넘는 사진은 받지 않는다(본문 한도에 먼저 걸리면 413)', async () => {
    expect(readPhoto(dataUrl(jpeg(256, 256, 199_000)))).not.toBeNull();
    expect(readPhoto(dataUrl(jpeg(256, 256, 205_000)))).toBeNull();
    const { fresh, save } = opened();
    const { cookie } = await fresh('member13@example.com');
    const response = await save(cookie, { ...STUDENT, photo: dataUrl(jpeg(256, 256, 205_000)) });
    expect(response.status).toBe(413);
    expect(await errorOf(response)).toBe('too_long');
  });
});

describe('사진 메타데이터(SECURITY-REVIEW L7)', () => {
  /** SOI·APP0(JFIF)·COM·APP1(EXIF GPS)·APP2·크기·그림·끝으로 된 256×256 JPEG */
  const withMeta = () => {
    const plain = jpeg();
    return bytes(
      [0xff, 0xd8],
      segment(0xe0, bytes(Buffer.from('JFIF\0'), [1, 1, 0, 0, 1, 0, 1, 0, 0])),
      segment(0xfe, Buffer.from('<script>alert(1)</script>')),
      [0xff], // 구역 사이를 채운 FF
      segment(0xe1, bytes(Buffer.from('Exif\0\0'), Buffer.from('GPSLatitude 37.5'))),
      segment(0xe2, Buffer.from('ICC_PROFILE\0')),
      plain.subarray(2),
    );
  };

  it('JPEG의 APP1~APP15·주석 구역은 빼고 APP0과 그림은 남긴다', () => {
    const photo = readPhoto(dataUrl(withMeta()));
    expect(photo?.contentType).toBe('image/jpeg');
    const text = photo!.bytes.toString('latin1');
    expect(text).not.toContain('GPSLatitude');
    expect(text).not.toContain('<script>');
    expect(text).not.toContain('ICC_PROFILE');
    expect(text).toContain('JFIF');
    // 메타데이터를 뺀 결과는 APP0 + 메타데이터가 없던 원래 JPEG와 같다.
    const plain = jpeg();
    expect(photo!.bytes).toEqual(bytes([0xff, 0xd8], segment(0xe0, bytes(Buffer.from('JFIF\0'), [1, 1, 0, 0, 1, 0, 1, 0, 0])), plain.subarray(2)));
    // 다시 읽어도 256×256 JPEG다.
    expect(readPhoto(dataUrl(photo!.bytes))?.bytes).toEqual(photo!.bytes);
  });

  it('API로 저장한 사진에도 EXIF·주석이 남지 않는다', async () => {
    const { fresh, save, call } = opened();
    const { cookie, id } = await fresh('member14@example.com');
    expect((await save(cookie, { ...STUDENT, photo: dataUrl(withMeta()) })).status).toBe(200);
    const { rows } = await pool.query<{ bytes: Buffer }>('select bytes from profile_photo where user_id = $1', [id]);
    expect(rows[0]!.bytes.toString('latin1')).not.toMatch(/GPSLatitude|<script>/);
    const served = Buffer.from(await (await call(`/api/photos/${id}`, { cookie })).arrayBuffer()).toString('latin1');
    expect(served).not.toMatch(/GPSLatitude|<script>/);
  });
});

describe('사진 주소(GET /api/photos/:userId)', () => {
  it('비로그인 401, 미등록 403, 등록 회원에게만 바이트를 준다', async () => {
    const { fresh, save, call, join } = opened();
    const owner = await fresh('member14@example.com');
    await save(owner.cookie, { ...STUDENT, photo: PHOTO });

    expect(await errorOf(await call(`/api/photos/${owner.id}`))).toBe('signed_out');
    const plain = await join('member15@example.com', { profile: false });
    expect(await errorOf(await call(`/api/photos/${owner.id}`, { cookie: plain.cookie }))).toBe('needs_profile');

    const viewer = await join('member16@example.com');
    const response = await call(`/api/photos/${owner.id}?v=1`, { cookie: viewer.cookie });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('cache-control')).toBe('private, max-age=604800');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(jpeg());
  });

  it('사진이 없거나 없는 회원이면 404(no-store)', async () => {
    const { call, join } = opened();
    const viewer = await join('member17@example.com');
    for (const path of [`/api/photos/${viewer.id}`, '/api/photos/nobody', `/api/photos/${'x'.repeat(101)}`]) {
      const response = await call(path, { cookie: viewer.cookie });
      expect(response.status, path).toBe(404);
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('정지된 회원의 사진은 ADMIN에게만 보인다', async () => {
    const { fresh, save, call, join } = opened();
    const owner = await fresh('member18@example.com');
    await save(owner.cookie, { ...STUDENT, photo: PHOTO });
    await pool.query(`update member set status = 'suspended' where user_id = $1`, [owner.id]);
    const member = await join('member19@example.com');
    expect((await call(`/api/photos/${owner.id}`, { cookie: member.cookie })).status).toBe(404);
    const admin = await join('admin@example.com', { role: 'ADMIN' });
    expect((await call(`/api/photos/${owner.id}`, { cookie: admin.cookie })).status).toBe(200);
  });
});

describe('저장 횟수(SECURITY-REVIEW L3, LIVE-PLAN 4.6절)', () => {
  it('한 사람 1시간 20번까지 저장하고, 21번째는 429 too_many로 바꾸지 않는다. 1시간이 지나면 다시 된다', async () => {
    const { fresh, save, meOf } = opened();
    const { cookie, id } = await fresh('instructor01@example.com', 'INSTRUCTOR');
    expect((await save(cookie, { ...STAFF, photo: PHOTO })).status).toBe(200);
    for (let i = 2; i <= 20; i += 1) expect((await save(cookie, { ...STAFF, status: `${i}번째` })).status).toBe(200);

    const over = await save(cookie, { ...STAFF, status: '21번째' });
    expect(over.status).toBe(429);
    expect(await errorOf(over)).toBe('too_many');
    expect((await pool.query('select status_msg from profile where user_id = $1', [id])).rows).toEqual([{ status_msg: '20번째' }]);

    // 다른 사람은 따로 센다.
    const other = await fresh('instructor02@example.com', 'INSTRUCTOR');
    expect((await save(other.cookie, { ...STAFF, photo: PHOTO })).status).toBe(200);

    await pool.query(`update app_rate set window_start = now() - interval '61 minutes' where key = $1`, [`profile:${id}`]);
    const again = await save(cookie, { ...STAFF, status: '다시' });
    expect(again.status).toBe(200);
    expect((await meOf(again)).profile?.status).toBe('다시');
  });

  // SECURITY-REVIEW I-2: 옛 행 청소는 트랜잭션 밖(pool)에서 한다. 안에서 하면 동시 저장끼리 지울 행을 두고 교착이 생길 수 있다.
  it('새 구간을 시작할 때 옛 행(2시간 지남) 청소는 트랜잭션이 열려 있는 동안 나가지 않고, 청소는 실제로 된다', async () => {
    // 연결마다 begin~commit/rollback 사이인지 따라가면서 delete가 어느 때 나갔는지 적는다.
    const open = new WeakMap<object, boolean>();
    const wrapped = new WeakSet<object>();
    const purges: { insideTransaction: boolean }[] = [];
    const spied = Object.create(pool) as Pool;
    // pg-pool의 query는 내부에서 this.connect(콜백)을 부르므로, query는 실제 pool로 넘긴다.
    spied.query = ((...args: unknown[]) => (pool.query as (...a: unknown[]) => unknown)(...args)) as Pool['query'];
    spied.connect = (async () => {
      const client = await pool.connect();
      if (!wrapped.has(client)) {
        wrapped.add(client);
        const original = client.query.bind(client) as (...a: unknown[]) => unknown;
        client.query = ((...args: unknown[]) => {
          const sql = String(typeof args[0] === 'string' ? args[0] : (args[0] as { text: string }).text);
          if (/^\s*begin/i.test(sql)) open.set(client, true);
          if (/^\s*(commit|rollback)/i.test(sql)) open.set(client, false);
          if (/delete\s+from\s+app_rate/i.test(sql)) purges.push({ insideTransaction: open.get(client) === true });
          return original(...args);
        }) as typeof client.query;
      }
      return client;
    }) as Pool['connect'];

    const app = openApp(spied);
    const { cookie, id } = await app.join('instructor01@example.com', { type: 'INSTRUCTOR', profile: false });
    await pool.query(`insert into app_rate (key, count, window_start) values ('guest:198.51.100.1', 5, now() - interval '3 hours')`);
    // 같은 사람의 옛 행: 새 구간으로 갱신한 행을 바로 지우려 들면 자기 잠금에 걸려 멈춘다.
    await pool.query(`insert into app_rate (key, count, window_start) values ($1, 7, now() - interval '3 hours')`, [`profile:${id}`]);
    purges.length = 0;

    const response = await app.call('/api/me/profile', { method: 'PUT', cookie, body: { ...STAFF, photo: PHOTO } });
    expect(response.status).toBe(200);

    expect(purges).toEqual([{ insideTransaction: false }]);
    expect((await pool.query(`select 1 from app_rate where key = 'guest:198.51.100.1'`)).rowCount).toBe(0);
    expect((await pool.query('select count from app_rate where key = $1', [`profile:${id}`])).rows).toEqual([{ count: 1 }]);
  });

  it('입력이 틀려 저장하지 않은 요청은 세지 않는다', async () => {
    const { fresh, save } = opened();
    const { cookie, id } = await fresh('instructor01@example.com', 'INSTRUCTOR');
    for (let i = 0; i < 25; i += 1) expect((await save(cookie, { ...STAFF, name: '' })).status).toBe(400);
    expect((await save(cookie, { ...STAFF })).status).toBe(400); // 사진 없음
    expect((await pool.query('select 1 from app_rate where key = $1', [`profile:${id}`])).rowCount).toBe(0);
    expect((await save(cookie, { ...STAFF, photo: PHOTO })).status).toBe(200);
  });
});
