/**
 * 내 정보: POST /consent, POST /type, PUT /profile(LIVE-PLAN 4.1절, 2.6절 변경 상자). 경로는 /api/me 아래라 여기서는 '/consent'처럼 적는다. 담당: W1.
 *
 * 회원 구분(2.6절 변경 상자 9번)
 * - 가입 동의 때 회원 구분(STUDENT/INSTRUCTOR/MANAGER)을 꼭 고른다. 수강생은 바로 approved, 강사·매니저는 pending(승인 대기).
 * - 한 번 동의한 뒤에는 /consent로 구분을 바꿀 수 없다(409). 거절(rejected)된 사람만 /type으로 다시 고른다.
 *
 * 프로필 저장 규칙
 * - 유형은 프로필 저장에서 고르지 않는다. 서버가 member.type을 보고 입력 모양을 고른다. 승인 대기·거절이어도 저장할 수 있다.
 *   매니저·강사는 사진·이름·상태 메시지만(수강생 칸이 같이 오면 400), 수강생은 수강생 칸까지 필수.
 * - 본문에 type이 오면 확인만 한다: 정해진 유형과 다르면 409 type_locked(유형 변경은 관리자만, 4.5절).
 * - 사진은 아직 저장된 사진이 없으면 필수, 있으면 빠져도 기존 사진을 그대로 둔다.
 * - profile·student_profile·profile_photo를 한 트랜잭션에서 저장한다. 매니저·강사로 바뀐 사람의 수강생 항목은 지우지 않는다(2.6절).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { MeResponse, UserType } from '../../src/live/contract.js';
import { cleanText, hasHiddenChar, nameProblem, NAME_MAX } from '../../src/lib/textRules.js';
import { DOMAINS, JOBS, MAJORS, REGIONS, WANT_DOMAINS } from '../../src/mock/codes.js';
import { notifyLater, signupMessage } from '../alerts.js';
import { needConsent, needLogin, viewerOf } from '../guards.js';
import { badBody, fail, readBody, type AppEnv } from '../http.js';
import { loadMe } from '../load/members.js';
import { readPhoto, type Photo } from '../photo.js';
import { hitLimit, purgeOldRates } from '../rateLimit.js';
import { inTransaction } from '../transaction.js';
import type { RouteDeps } from './deps.js';

// ── 입력 검사(zod) ─────────────────────────────────────────

/** DB의 char_length와 같게 글자(코드 포인트)로 센다. */
const chars = (text: string): number => [...text].length;
const NEWLINE = /[\r\n]/;

const codesOf = (list: [string, string][]) => list.map(([code]) => code);
const PREV_JOBS = codesOf(JOBS);
const WANT_JOBS = PREV_JOBS.filter((code) => code !== 'none');
// 이전 도메인은 전공도 고를 수 있다(화면 ProfileForm의 PREV_DOMAINS).
const PREV_DOMAINS = [...codesOf(DOMAINS), ...codesOf(MAJORS)];
const WANT_DOMAIN_CODES = codesOf(WANT_DOMAINS);

/** 목록 안의 코드만, 겹치지 않게 */
const codeList = (allowed: string[], min = 0) =>
  z
    .array(z.string())
    .min(min)
    .max(allowed.length)
    .refine((codes) => codes.every((code) => allowed.includes(code)), 'unknown code')
    .refine((codes) => new Set(codes).size === codes.length, 'duplicate code');

/** '기타'를 골랐을 때 직접 적는 칸(0~20자) */
const etcText = z
  .string()
  // 해가 없는 숨은 글자는 조용히 지우고, ZWJ·U+FE0F만이면 빈 칸으로 본다(SECURITY-REVIEW 재검증 2)
  .overwrite(cleanText)
  .refine((text) => chars(text) <= 20 && !NEWLINE.test(text), 'too long')
  // 글자 방향 뒤집기·보이지 않는 글자(SECURITY-REVIEW R-3)
  .refine((text) => !hasHiddenChar(text), 'hidden char')
  .optional();

const staffShape = {
  name: z
    .string()
    .trim()
    .refine((text) => chars(text) >= 1 && chars(text) <= NAME_MAX && !NEWLINE.test(text), `name must be 1~${NAME_MAX} chars`)
    // 관리자 사칭(예약어)과 글자 방향 뒤집기·폭 없는 글자(SECURITY-REVIEW L4)
    .refine((text) => nameProblem(text) === null, 'name is not allowed'),
  status: z
    .string()
    .overwrite(cleanText)
    .refine((text) => chars(text) <= 50 && !NEWLINE.test(text), 'status must be 0~50 chars')
    // 카드에 보이는 글이라 이름과 같은 규칙으로 숨은 글자를 막는다(SECURITY-REVIEW R-3)
    .refine((text) => !hasHiddenChar(text), 'status has a hidden char'),
  // 256×256 사진의 dataURL. 정확한 검사는 readPhoto가 한다. 본문 한도(256KB)보다 길 수 없다.
  photo: z.string().max(300_000).optional(),
};

const staffSchema = z.strictObject(staffShape);

const studentSchema = z
  .strictObject({
    ...staffShape,
    goal: z.enum(['edu', 'job', 'both']),
    prevJobs: codeList(PREV_JOBS, 1).refine((codes) => !codes.includes('none') || codes.length === 1, 'none goes alone'),
    prevJobEtc: etcText,
    prevDomains: codeList(PREV_DOMAINS),
    prevDomainEtc: etcText,
    wantJobs: codeList(WANT_JOBS, 1),
    wantJobEtc: etcText,
    wantDomains: codeList(WANT_DOMAIN_CODES).refine((codes) => !codes.includes('any') || codes.length === 1, 'any goes alone'),
    wantDomainEtc: etcText,
    sido: z.string().refine((sido) => Object.hasOwn(REGIONS, sido), 'unknown sido'),
    sigungu: z.string(),
    gender: z.enum(['f', 'm']),
  })
  .superRefine((input, ctx) => {
    if (!(REGIONS[input.sido] ?? []).includes(input.sigungu)) {
      ctx.addIssue({ code: 'custom', path: ['sigungu'], message: 'unknown sigungu' });
    }
    // '기타'를 골랐으면 직접 적은 글이 있어야 한다(화면의 etcMissing과 같은 규칙).
    const pairs = [
      ['prevJobs', 'prevJobEtc'],
      ['prevDomains', 'prevDomainEtc'],
      ['wantJobs', 'wantJobEtc'],
      ['wantDomains', 'wantDomainEtc'],
    ] as const;
    for (const [list, etc] of pairs) {
      if (input[list].includes('etc') && !input[etc]) {
        ctx.addIssue({ code: 'custom', path: [etc], message: 'write the etc text' });
      }
    }
  });

type StaffInput = z.infer<typeof staffSchema>;
type StudentInput = z.infer<typeof studentSchema>;

/** 틀린 칸의 이름. 모르는 칸이 왔으면 그 칸의 이름 */
function fieldOf(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'body';
  if (issue.code === 'unrecognized_keys') return issue.keys[0] ?? 'body';
  return String(issue.path[0] ?? 'body');
}

const USER_TYPES = ['MANAGER', 'INSTRUCTOR', 'STUDENT'] as const satisfies readonly UserType[];

const consentSchema = z.strictObject({
  name: staffShape.name,
  termsVersion: z.string().trim().min(1).max(20),
  type: z.enum(USER_TYPES),
});

const typeSchema = z.strictObject({ type: z.enum(USER_TYPES) });

/** 고른 구분을 member에 적는 SQL 조각: 수강생은 approved, 강사·매니저는 pending(신청 시각 기록) */
const CHOOSE_TYPE_SET = `type = $2, requested_type = $2,
  approval = case when $2 = 'STUDENT' then 'approved' else 'pending' end,
  requested_at = case when $2 = 'STUDENT' then null else now() end`;

// ── 저장 ────────────────────────────────────────────────

/** '기타'를 고르지 않았으면 직접 적은 글은 버린다. */
const etcOf = (codes: string[], etc: string | undefined): string | null => (codes.includes('etc') && etc ? etc : null);

type SaveResult = 'saved' | 'needs_photo' | 'type_changed' | 'too_many';

/** 프로필 저장은 한 사람 1시간 20번(LIVE-PLAN 4.6절). 사진(최대 200KB)을 매번 덮어써서 DB 쓰기 부담이 크다. */
export const PROFILE_SAVE_LIMIT = { max: 20, windowSeconds: 60 * 60 };

async function saveProfile(
  deps: RouteDeps,
  userId: string,
  type: UserType,
  input: StaffInput | StudentInput,
  photo: Photo | null,
): Promise<SaveResult> {
  // 옛 행 청소는 트랜잭션 밖에서 한다(SECURITY-REVIEW I-2). 저장이 취소돼도 청소는 해도 된다.
  let purge = false;
  const result = await inTransaction(deps.pool, async (client) => {
    // 같은 사람의 저장이 겹치거나 관리자가 그 사이 유형을 바꿔도 엇갈리지 않게 회원 행을 잠근다.
    const { rows } = await client.query<{ type: UserType | null; hasPhoto: boolean }>(
      `select m.type, exists (select 1 from profile_photo ph where ph.user_id = m.user_id) as "hasPhoto"
       from member m where m.user_id = $1 for update`,
      [userId],
    );
    if (rows[0]?.type !== type) return 'type_changed';
    if (!photo && !rows[0].hasPhoto) return 'needs_photo';
    // 실제로 저장할 때만 센다. 저장이 실패해 트랜잭션이 취소되면 센 것도 취소된다.
    const allowed = await hitLimit(client, `profile:${userId}`, PROFILE_SAVE_LIMIT.max, PROFILE_SAVE_LIMIT.windowSeconds, () => {
      purge = true;
    });
    if (!allowed) return 'too_many';

    await client.query(
      `insert into profile (user_id, name, status_msg) values ($1, $2, $3)
       on conflict (user_id) do update set name = excluded.name, status_msg = excluded.status_msg, updated_at = now()`,
      [userId, input.name, input.status],
    );
    if ('goal' in input) {
      await client.query(
        `insert into student_profile (user_id, goal, prev_jobs, prev_job_etc, prev_domains, prev_domain_etc,
           want_jobs, want_job_etc, want_domains, want_domain_etc, sido, sigungu, gender)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         on conflict (user_id) do update set
           goal = excluded.goal, prev_jobs = excluded.prev_jobs, prev_job_etc = excluded.prev_job_etc,
           prev_domains = excluded.prev_domains, prev_domain_etc = excluded.prev_domain_etc,
           want_jobs = excluded.want_jobs, want_job_etc = excluded.want_job_etc,
           want_domains = excluded.want_domains, want_domain_etc = excluded.want_domain_etc,
           sido = excluded.sido, sigungu = excluded.sigungu, gender = excluded.gender, updated_at = now()`,
        [
          userId,
          input.goal,
          input.prevJobs,
          etcOf(input.prevJobs, input.prevJobEtc),
          input.prevDomains,
          etcOf(input.prevDomains, input.prevDomainEtc),
          input.wantJobs,
          etcOf(input.wantJobs, input.wantJobEtc),
          input.wantDomains,
          etcOf(input.wantDomains, input.wantDomainEtc),
          input.sido,
          input.sigungu,
          input.gender,
        ],
      );
    }
    if (photo) {
      await client.query(
        `insert into profile_photo (user_id, bytes, content_type) values ($1, $2, $3)
         on conflict (user_id) do update set bytes = excluded.bytes, content_type = excluded.content_type, updated_at = now()`,
        [userId, photo.bytes, photo.contentType],
      );
    }
    return 'saved';
  });
  // 청소가 실패해도 저장 결과는 그대로 알린다. 다음 구간 시작 때 다시 지운다.
  if (purge) await purgeOldRates(deps.pool).catch(() => {});
  return result;
}

// ── 주소 ────────────────────────────────────────────────

export function meRoutes(deps: RouteDeps): Hono<AppEnv> {
  const { pool } = deps;
  const app = new Hono<AppEnv>();

  const answerMe = async (c: Parameters<typeof viewerOf>[0]) => {
    const me = await loadMe(pool, viewerOf(c));
    if (!me) return fail(c, 401, 'signed_out', 'account was deleted');
    const body: MeResponse = { me };
    return c.json(body);
  };

  // 강사·매니저 신청은 운영진 Slack 채널에 알린다. 응답 뒤에 보내서 Slack이 실패해도 가입 신청은 그대로 성공한다.
  const notifySignup = (userId: string, type: UserType) => {
    if (type === 'STUDENT') return;
    notifyLater(deps.slack, 'signup', async () => {
      const { rows } = await pool.query<{ name: string; email: string }>(
        `select m.real_name as name, u.email from member m join "user" u on u.id = m.user_id where m.user_id = $1`,
        [userId],
      );
      return rows[0] ? signupMessage(deps.stage, deps.appUrl, { ...rows[0], type }) : null;
    });
  };

  // 가입 동의(AUTH-02). 동의 전에도 부를 수 있다(app.ts의 BEFORE_CONSENT).
  app.post('/consent', needLogin, async (c) => {
    const body = await readBody(c);
    if (!body) return badBody(c);
    const parsed = consentSchema.safeParse(body);
    if (!parsed.success) return fail(c, 400, 'bad_request', 'invalid consent', { field: fieldOf(parsed.error) });
    const { rowCount } = await pool.query(
      `update member set consented_at = now(), terms_version = $3, real_name = $4, ${CHOOSE_TYPE_SET}
       where user_id = $1 and consented_at is null`,
      [viewerOf(c).id, parsed.data.type, parsed.data.termsVersion, parsed.data.name],
    );
    if (!rowCount) return fail(c, 409, 'conflict', 'already consented');
    notifySignup(viewerOf(c).id, parsed.data.type);
    return answerMe(c);
  });

  // 거절된 강사·매니저 신청 뒤 구분을 다시 고른다. 거절 상태가 아니면 409
  app.post('/type', needConsent, async (c) => {
    const body = await readBody(c);
    if (!body) return badBody(c);
    const parsed = typeSchema.safeParse(body);
    if (!parsed.success) return fail(c, 400, 'bad_request', 'invalid type', { field: fieldOf(parsed.error) });
    const { rowCount } = await pool.query(
      `update member set ${CHOOSE_TYPE_SET} where user_id = $1 and approval = 'rejected'`,
      [viewerOf(c).id, parsed.data.type],
    );
    if (!rowCount) return fail(c, 409, 'conflict', 'only a rejected sign-up can choose the type again');
    notifySignup(viewerOf(c).id, parsed.data.type);
    return answerMe(c);
  });

  // 프로필 등록·수정(PROF-01·03). 행이 없으면 등록, 있으면 수정
  app.put('/profile', needConsent, async (c) => {
    const viewer = viewerOf(c);
    const body = await readBody(c);
    if (!body) return badBody(c);
    const { type: sentType, ...rest } = body;
    if (viewer.type === null) return fail(c, 400, 'bad_request', 'member type is not set', { field: 'type' });
    if (sentType !== undefined) {
      if (!(USER_TYPES as readonly unknown[]).includes(sentType)) return fail(c, 400, 'bad_request', 'unknown type', { field: 'type' });
      if (sentType !== viewer.type) return fail(c, 409, 'type_locked', 'only an admin can change the member type');
    }

    const parsed = viewer.type === 'STUDENT' ? studentSchema.safeParse(rest) : staffSchema.safeParse(rest);
    if (!parsed.success) return fail(c, 400, 'bad_request', 'invalid profile', { field: fieldOf(parsed.error) });
    const photo = parsed.data.photo === undefined ? null : readPhoto(parsed.data.photo);
    if (parsed.data.photo !== undefined && !photo) {
      return fail(c, 400, 'bad_request', 'photo must be a 256x256 JPEG or WebP up to 200KB', { field: 'photo' });
    }

    const result = await saveProfile(deps, viewer.id, viewer.type, parsed.data, photo);
    if (result === 'needs_photo') return fail(c, 400, 'bad_request', 'photo is required', { field: 'photo' });
    if (result === 'type_changed') return fail(c, 409, 'type_locked', 'member type changed, reload and try again');
    if (result === 'too_many') return fail(c, 429, 'too_many', 'too many profile saves, try again later');
    return answerMe(c);
  });

  // 탈퇴: 계정 행을 지우면 개인정보와 로그인 연결은 cascade로 삭제되고, 글·댓글 작성자는 null로 남아요.
  app.delete('/', needLogin, async (c) => {
    await pool.query('delete from "user" where id = $1', [viewerOf(c).id]);
    return c.body(null, 204);
  });

  return app;
}
