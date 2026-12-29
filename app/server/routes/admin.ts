/**
 * 관리자: jobs, news, users/:id, approvals(LIVE-PLAN 4.5절, 2.6절 변경 상자 9번). 경로는 /api/admin 아래이고 needAdmin은 app.ts가 이미 붙였다.
 * 담당: W3. 입력은 모두 zod로 검사하고(실패하면 400 bad_request + field), 같은 원문 링크는 숨김·지운 것과도 겹치면 409 duplicate_url이다.
 * 채용은 대표 링크(url)와 추가 링크(links)를 모두 비교해서, 어떤 공고의 어떤 링크와도 같으면 409(field: url 또는 links.N)다.
 * 회원 변경은 관리자 행을 잠근 트랜잭션 안에서 해서, 두 관리자가 동시에 서로를 내려 관리자가 0명이 되는 일을 막는다.
 */
import { Hono, type Context } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import type {
  AdminUserChange,
  JobResponse,
  LiveUser,
  NewsResponse,
  ApprovalInput,
  ApprovalsResponse,
  Tone,
  UserResponse,
} from '../../src/live/contract.js';
import { normalizeCareer } from '../../src/lib/career.js';
import { IMAGE_MAX, isImageUrl } from '../../src/lib/imageUrls.js';
import { cleanInsight, hasHiddenChar, INSIGHT_MAX } from '../../src/lib/textRules.js';
import { UNIQUE_VIOLATION } from '../errorCode.js';
import { viewerOf } from '../guards.js';
import { badBody, fail, readBody, type AppEnv } from '../http.js';
import { loadJob, loadNews } from '../load/feeds.js';
import { loadAdminUser, loadPendingUsers } from '../load/members.js';
import type { Queryable } from '../load/types.js';
import { AUTO_PLATFORMS } from '../collect/autoSources.js';
import { inTransaction } from '../transaction.js';
import { urlKey } from '../urlKey.js';
import type { RouteDeps } from './deps.js';

// ── 입력(zod) ───────────────────────────────────────────

const chars = (s: string): number => [...s].length;
const clean = (s: string): boolean => !s.includes('\u0000');
/** 글자 수는 PostgreSQL처럼 코드 포인트로 센다(이모지 한 개가 1자) */
const text = (min: number, max: number, oneLine = true) =>
  z
    .string()
    .trim()
    .refine((s) => chars(s) >= min && chars(s) <= max && clean(s) && (!oneLine || !/[\r\n]/.test(s)));
const optionalText = (max: number) => text(0, max).optional();
export const longText = z.string().refine((s) => chars(s) <= 20000 && clean(s));
export const insightText = z.string().overwrite(cleanInsight).refine((s) => chars(s) <= INSIGHT_MAX && !hasHiddenChar(s));
const insightSchema = z.strictObject({ insight: insightText, content: longText.optional() });

const isYmd = (s: string): boolean => {
  const d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const ymd = z.string().refine(isYmd);
/** 소식 발행일: 날짜만 오면 그날 오전 9시(한국)로 둔다. 화면이 같은 값(T09:00:00+09:00)을 보낸다 */
const publishedAt = z
  .string()
  .refine((s) => isYmd(s) || (/^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s))))
  .transform((s) => new Date(isYmd(s) ? `${s}T09:00:00+09:00` : s).toISOString());

const httpUrl = z
  .string()
  .trim()
  .refine((s) => chars(s) <= 500 && /^https?:\/\//.test(s) && urlKey(s) !== null && clean(s));

const JOB_PLATFORMS = ['wanted', 'saramin', 'jobkorea', 'remember', 'rocketpunch', 'jumpit', 'company', 'etc'] as const;
const NEWS_PLATFORMS = ['email', 'web', 'etc'] as const; // geeknews·yozm은 서버가 자동으로 넣어서 고를 수 없다

/** platform이 etc일 때만 직접 적은 이름이 필요하다(1~20자). 아니면 버린다. */
const etcName = (platform: string, etc: string | undefined, ctx: z.RefinementCtx) => {
  if (platform === 'etc' && !(etc && chars(etc) >= 1 && chars(etc) <= 20)) {
    ctx.addIssue({ code: 'custom', path: ['platformEtc'], message: 'platformEtc is required for etc' });
  }
};

/** 추가 원문 링크 한 개(SPEC ADMIN-01). 대표 링크(url)와 같은 규칙이에요 */
const jobLinkSchema = z
  .strictObject({
    platform: z.enum(JOB_PLATFORMS),
    platformEtc: optionalText(20),
    url: httpUrl,
  })
  .superRefine((v, ctx) => etcName(v.platform, v.platformEtc, ctx));

/** 한 공고에 더할 수 있는 추가 링크 수(대표 링크 빼고). 플랫폼 여덟 곳 중 대표를 뺀 수예요 */
const LINKS_MAX = 7;

export const jobSchema = z
  .strictObject({
    platform: z.enum(JOB_PLATFORMS),
    platformEtc: optionalText(20),
    company: text(1, 40),
    title: text(2, 100),
    url: httpUrl,
    links: z.array(jobLinkSchema).max(LINKS_MAX).optional(),
    role: optionalText(40),
    career: optionalText(40),
    location: optionalText(30),
    region: z.enum(['seoul', 'gyeonggi']).optional(),
    employment: optionalText(30),
    deadline: z.union([ymd, z.literal('')]).optional(),
    postedOn: z.union([ymd, z.literal('')]).optional(),
    domain: optionalText(40),
    content: longText,
    imageUrls: z.array(z.string().trim().refine(isImageUrl)).max(IMAGE_MAX).optional(),
    imageOnly: z.boolean().optional(),
    recruitClosed: z.boolean().optional(),
    hidden: z.boolean(),
  })
  .superRefine((v, ctx) => {
    etcName(v.platform, v.platformEtc, ctx);
    // 한 공고 안에서 대표·추가 링크의 표준 모양이 겹치면 입력 잘못이에요(다른 공고와 겹치면 409)
    const keys = [v.url, ...(v.links ?? []).map((l) => l.url)].map((u) => urlKey(u));
    if (new Set(keys).size !== keys.length) ctx.addIssue({ code: 'custom', path: ['links'], message: 'the same link appears twice' });
  });

const newsSchemaFor = <P extends readonly [string, ...string[]]>(platforms: P) =>
  z
    .strictObject({
      platform: z.enum(platforms),
      platformEtc: optionalText(20),
      category: z.enum(['fintech', 'pm', 'dev', 'ai']),
      outlet: text(1, 30),
      title: text(2, 100),
      url: httpUrl,
      publishedAt,
      summary: optionalText(120),
      insight: insightText.optional(),
      content: longText,
      hidden: z.boolean(),
    })
    .superRefine((v, ctx) => etcName(v.platform, v.platformEtc, ctx));

export const newsSchema = newsSchemaFor(NEWS_PLATFORMS);
/** 개발계가 운영으로 게시할 때의 검사. 직접 등록 폼과 같지만 자동 수집 출처(yozm)도 받는다. */
export const syncNewsSchema = newsSchemaFor([...NEWS_PLATFORMS, 'yozm'] as const);

const hiddenSchema = z.strictObject({ hidden: z.boolean() });

const userChangeSchema = z
  .strictObject({
    status: z.enum(['active', 'suspended']).optional(),
    type: z.enum(['MANAGER', 'INSTRUCTOR', 'STUDENT']).optional(),
    role: z.enum(['MEMBER', 'ADMIN']).optional(),
  })
  .refine((v) => v.status !== undefined || v.type !== undefined || v.role !== undefined, { message: 'nothing to change' });

const approvalSchema = z.strictObject({ decision: z.enum(['approve', 'student', 'reject']) });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 본문을 읽어 검사한다. 틀리면 400 응답을 돌려준다(field는 첫 번째로 틀린 칸). */
async function parseBody<T>(c: Context<AppEnv>, schema: z.ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; res: Response }> {
  const raw = await readBody(c);
  if (!raw) return { ok: false, res: badBody(c) };
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issue = parsed.error.issues[0];
  const field = issue?.path[0] !== undefined ? String(issue.path[0]) : undefined;
  return { ok: false, res: fail(c, 400, 'bad_request', 'invalid input', field ? { field } : {}) };
}

// ── 채용·소식 저장 ───────────────────────────────────────

export type JobInputParsed = z.infer<typeof jobSchema>;
export type NewsInputParsed = z.infer<typeof syncNewsSchema>;

export const emptyToNull = (s: string | undefined): string | null => (s ? s : null);

const jobColumns = (v: JobInputParsed) => [
  v.platform,
  v.platform === 'etc' ? emptyToNull(v.platformEtc) : null,
  v.company,
  v.title,
  v.url,
  v.role ?? '',
  normalizeCareer(v.career),
  v.domain ?? '',
  v.location ?? '',
  emptyToNull(v.deadline),
  v.content,
  v.hidden,
];

export const newsColumns = (v: NewsInputParsed) => [
  v.platform,
  v.platform === 'etc' ? emptyToNull(v.platformEtc) : null,
  v.category,
  v.outlet,
  v.title,
  emptyToNull(v.summary),
  v.url,
  v.content,
  v.publishedAt,
  v.hidden,
  emptyToNull(v.insight),
];

const isUniqueViolation = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { code?: string }).code === UNIQUE_VIOLATION;

/** 같은 원문 링크가 이미 있는지(숨김·지운 것 포함). 자기 자신은 뺀다. 있으면 그 id */
async function existingByKey(pool: Pool, table: 'job' | 'news', key: string, exceptId?: string): Promise<string | null> {
  const { rows } = await pool.query<{ id: string }>(`select id from ${table} where url_key = $1 and ($2::uuid is null or id <> $2::uuid)`, [
    key,
    exceptId ?? null,
  ]);
  return rows[0]?.id ?? null;
}

const duplicate = (c: Context<AppEnv>, id: string | null, field?: string) =>
  fail(c, 409, 'duplicate_url', 'the same link is already registered', { ...(id ? { id } : {}), ...(field ? { field } : {}) });

// ── 채용: 대표 링크 + 추가 링크 저장 ─────────────────────

export type JobSaveResult =
  | { kind: 'ok'; id: string }
  | { kind: 'duplicate'; id: string; field: string }
  | { kind: 'bad'; field: string }
  | { kind: 'not_found' };

/** 대표·추가 링크의 표준 모양 중 다른 공고(숨김·지운 것 포함)의 대표·추가 링크와 겹치는 첫 번째. field는 url 또는 links.N */
async function jobClash(db: Queryable, keys: string[], exceptId: string | null): Promise<{ id: string; field: string } | null> {
  const { rows } = await db.query<{ id: string; key: string }>(
    `select id, url_key as key from job where url_key = any($1::text[]) and ($2::uuid is null or id <> $2::uuid)
     union all
     select job_id, url_key from job_link where url_key = any($1::text[]) and ($2::uuid is null or job_id <> $2::uuid)`,
    [keys, exceptId],
  );
  const index = keys.findIndex((k) => rows.some((r) => r.key === k));
  return index < 0 ? null : { id: rows.find((r) => r.key === keys[index])!.id, field: index === 0 ? 'url' : `links.${index - 1}` };
}

async function writeLinks(db: Queryable, jobId: string, links: NonNullable<JobInputParsed['links']>): Promise<void> {
  await db.query('delete from job_link where job_id = $1', [jobId]);
  for (const [i, l] of links.entries()) {
    await db.query(
      `insert into job_link (job_id, position, platform, platform_etc, url, url_key) values ($1, $2, $3, $4, $5, $6)`,
      [jobId, i + 1, l.platform, l.platform === 'etc' ? emptyToNull(l.platformEtc) : null, l.url, urlKey(l.url)!],
    );
  }
}

/**
 * 공고 등록(id 없음)·수정. 링크 확인과 저장을 한 트랜잭션에서 하고, 채용 링크 저장끼리는 잠금으로 줄을 세워
 * job.url_key와 job_link.url_key 사이의 중복(표가 달라 unique로는 못 막는 것)도 막는다.
 * 수정에서 links·imageUrls·employment·region을 빼면 지금 값을 그대로 둔다.
 */
export async function saveJobRow(pool: Pool, v: JobInputParsed, by: string | null, id?: string): Promise<JobSaveResult> {
  return inTransaction(pool, async (db): Promise<JobSaveResult> => {
    await db.query(`select pg_advisory_xact_lock(hashtext('job_url_key'))`);
    if (id && !(await db.query('select 1 from job where id = $1 and deleted_at is null for update', [id])).rowCount) return { kind: 'not_found' };
    const links =
      v.links ??
      (id
        ? (await db.query<{ platform: JobInputParsed['platform']; platform_etc: string | null; url: string }>(
            'select platform, platform_etc, url from job_link where job_id = $1 order by position',
            [id],
          )).rows.map((r) => ({ platform: r.platform, platformEtc: r.platform_etc ?? undefined, url: r.url }))
        : []);
    const keys = [v.url, ...links.map((l) => l.url)].map((u) => urlKey(u)!);
    // links를 빼고 고친 대표 링크가 남겨 둔 자기 추가 링크와 같아지는 경우
    if (new Set(keys).size !== keys.length) return { kind: 'bad', field: 'url' };
    const clash = await jobClash(db, keys, id ?? null);
    if (clash) return { kind: 'duplicate', ...clash };

    let jobId = id;
    if (!jobId) {
      const { rows } = await db.query<{ id: string }>(
        `insert into job (platform, platform_etc, company, title, url, role, career, domain, location, deadline, content, hidden,
                          url_key, recruit_closed, created_by, posted_on, image_urls, employment, region)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11, $12, $13, $14, $15, $16::date, $17::text[], $18, $19) returning id`,
        [...jobColumns(v), keys[0], v.recruitClosed ?? false, by, emptyToNull(v.postedOn), v.imageUrls ?? [], v.employment ?? '', v.region ?? 'seoul'],
      );
      jobId = rows[0]!.id;
    } else {
      await db.query(
        `update job set platform = $2, platform_etc = $3, company = $4, title = $5, url = $6, role = $7, career = $8, domain = $9,
                        location = $10, deadline = $11::date, content = $12, hidden = $13,
                        url_key = $14, recruit_closed = coalesce($15, recruit_closed),
                        posted_on = case when $16::boolean then $17::date else posted_on end,
                        image_urls = coalesce($18::text[], image_urls), employment = coalesce($19, employment),
                        region = coalesce($20, region), updated_at = now()
         where id = $1`,
        [jobId, ...jobColumns(v), keys[0], v.recruitClosed ?? null, v.postedOn !== undefined, emptyToNull(v.postedOn), v.imageUrls ?? null, v.employment ?? null, v.region ?? null],
      );
    }
    if (v.links || !id) await writeLinks(db, jobId, links);
    return { kind: 'ok', id: jobId };
  });
}

// ── 회원 ────────────────────────────────────────────────

interface UserRow {
  user_id: string;
  role: 'MEMBER' | 'ADMIN';
  type: 'MANAGER' | 'INSTRUCTOR' | 'STUDENT' | null;
  status: 'active' | 'suspended';
  tone: number;
  consented_at: Date | null;
  joined_at: Date;
  real_name: string | null;
  profile_name: string | null;
}

const USER_SQL = `
  select m.user_id, m.role, m.type, m.status, m.tone, m.consented_at, m.joined_at,
         m.real_name, p.name as profile_name
  from member m
  left join profile p on p.user_id = m.user_id
  where m.user_id = $1`;

/** 변경한 회원 한 명(관리자 보기). 사진·수강생 항목이 든 전체 카드는 bootstrap이 준다. */
function toUser(r: UserRow): LiveUser {
  return {
    id: r.user_id,
    isAdmin: r.role === 'ADMIN',
    ...(r.profile_name ? { name: r.profile_name } : {}),
    ...(r.type ? { type: r.type } : {}),
    tone: r.tone as Tone,
    role: r.role,
    status: r.status,
    consentedAt: r.consented_at ? r.consented_at.toISOString() : null,
    joinedAt: r.joined_at.toISOString(),
    realName: r.real_name,
  };
}

type UserChangeResult =
  | { kind: 'ok'; user: LiveUser }
  | { kind: 'not_found' }
  | { kind: 'conflict'; message: string };

/** 규칙은 LIVE-PLAN 4.5절 "PUT /api/admin/users/:id 규칙"과 같다. 관리자 행을 먼저 잠가 동시 변경이 줄을 서게 한다. */
async function changeUser(pool: Pool, requesterId: string, targetId: string, change: AdminUserChange): Promise<UserChangeResult> {
  return inTransaction(pool, async (db): Promise<UserChangeResult> => {
    const admins = (await db.query<{ user_id: string }>(`select user_id from member where role = 'ADMIN' order by user_id for update`)).rows.map(
      (r) => r.user_id,
    );
    // 기다리는 사이에 요청한 사람이 이미 관리자에서 내려갔다면 관리자 주소가 없는 것과 같다.
    if (!admins.includes(requesterId)) return { kind: 'not_found' };

    const target = (
      await db.query<{ role: 'MEMBER' | 'ADMIN'; status: 'active' | 'suspended'; has_profile: boolean }>(
        `select m.role, m.status, exists (select 1 from profile p where p.user_id = m.user_id) as has_profile
         from member m where m.user_id = $1 for update of m`,
        [targetId],
      )
    ).rows[0];
    if (!target) return { kind: 'not_found' };

    const self = targetId === requesterId;
    const finalRole = change.role ?? target.role;
    const finalStatus = change.status ?? target.status;
    const conflict = (message: string): UserChangeResult => ({ kind: 'conflict', message });

    if (change.status === 'suspended' && (self || target.role === 'ADMIN' || finalRole === 'ADMIN')) {
      return conflict('admins and yourself cannot be suspended');
    }
    if (change.role === 'MEMBER' && target.role === 'ADMIN') {
      if (self) return conflict('you cannot remove your own admin role');
      if (admins.filter((id) => id !== targetId).length === 0) return conflict('the last admin cannot be demoted');
    }
    if (change.role === 'ADMIN' && finalStatus === 'suspended') return conflict('a suspended member cannot become an admin');
    if (change.type !== undefined && !target.has_profile) return conflict('the member has not registered a profile yet');

    // 관리자가 바꾼 구분은 승인된 것으로 본다(2.6절 변경 상자 9번)
    await db.query(
      `update member set status = coalesce($2, status), type = coalesce($3, type), role = coalesce($4, role),
         approval = case when $3::text is null then approval else 'approved' end
       where user_id = $1`,
      [targetId, change.status ?? null, change.type ?? null, change.role ?? null],
    );
    // 정지하면 그 사람의 로그인을 모두 끝낸다. 다음 요청부터 거절된다.
    if (change.status === 'suspended') await db.query('delete from session where "userId" = $1', [targetId]);

    const row = (await db.query<UserRow>(USER_SQL, [targetId])).rows[0];
    return row ? { kind: 'ok', user: toUser(row) } : { kind: 'not_found' };
  });
}

// ── 가입 승인 ──────────────────────────────────────────

type ApprovalResult = 'ok' | 'not_found' | 'done_already';

/** 승인 대기인 사람만 처리한다. 회원 행을 잠가 두 관리자가 동시에 눌러도 한 번만 처리된다. */
async function decide(pool: Pool, id: string, decision: ApprovalInput['decision']): Promise<ApprovalResult> {
  return inTransaction(pool, async (db): Promise<ApprovalResult> => {
    const row = (await db.query<{ approval: string }>('select approval from member where user_id = $1 for update', [id])).rows[0];
    if (!row) return 'not_found';
    if (row.approval !== 'pending') return 'done_already';
    const set =
      decision === 'approve'
        ? `approval = 'approved'`
        : decision === 'student'
          ? `approval = 'approved', type = 'STUDENT'`
          : `approval = 'rejected'`;
    await db.query(`update member set ${set} where user_id = $1`, [id]);
    return 'ok';
  });
}

export function adminRoutes({ pool }: RouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // ── 채용 ──
  /** 저장 결과를 응답으로. 잠금 밖에서 겹쳤으면(unique 위반) 다시 찾아 409로 알린다 */
  const jobSaved = async (c: Context<AppEnv>, v: JobInputParsed, id?: string): Promise<Response> => {
    let result: JobSaveResult;
    try {
      result = await saveJobRow(pool, v, viewerOf(c).id, id);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const keys = [v.url, ...(v.links ?? []).map((l) => l.url)].map((u) => urlKey(u)!);
      const clash = await jobClash(pool, keys, id ?? null);
      return duplicate(c, clash?.id ?? null, clash?.field);
    }
    if (result.kind === 'not_found') return fail(c, 404, 'not_found', 'job not found');
    if (result.kind === 'bad') return fail(c, 400, 'bad_request', 'invalid input', { field: result.field });
    if (result.kind === 'duplicate') return duplicate(c, result.id, result.field);
    const res: JobResponse = { job: (await loadJob(pool, viewerOf(c), result.id))! };
    return c.json(res, id ? 200 : 201);
  };

  app.post('/jobs', async (c) => {
    const body = await parseBody(c, jobSchema);
    if (!body.ok) return body.res;
    return jobSaved(c, body.data);
  });

  app.put('/jobs/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', 'job not found');
    const body = await parseBody(c, jobSchema);
    if (!body.ok) return body.res;
    return jobSaved(c, body.data, id);
  });

  app.put('/jobs/:id/hidden', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', 'job not found');
    const body = await parseBody(c, hiddenSchema);
    if (!body.ok) return body.res;
    const { rowCount } = await pool.query('update job set hidden = $2, updated_at = now() where id = $1 and deleted_at is null', [id, body.data.hidden]);
    if (!rowCount) return fail(c, 404, 'not_found', 'job not found');
    const res: JobResponse = { job: (await loadJob(pool, viewerOf(c), id))! };
    return c.json(res);
  });

  app.delete('/jobs/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', 'job not found');
    const { rowCount } = await pool.query('update job set deleted_at = now() where id = $1 and deleted_at is null', [id]);
    return rowCount ? c.body(null, 204) : fail(c, 404, 'not_found', 'job not found');
  });

  // ── 소식 ──
  app.post('/news', async (c) => {
    const body = await parseBody(c, newsSchema);
    if (!body.ok) return body.res;
    const key = urlKey(body.data.url)!;
    const found = await existingByKey(pool, 'news', key);
    if (found) return duplicate(c, found);
    try {
      const { rows } = await pool.query<{ id: string }>(
        `insert into news (platform, platform_etc, category, outlet, title, summary, url, content, published_at, hidden, insight, url_key, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10, $11, $12, $13) returning id`,
        [...newsColumns(body.data), key, viewerOf(c).id],
      );
      const res: NewsResponse = { news: (await loadNews(pool, viewerOf(c), rows[0]!.id))! };
      return c.json(res, 201);
    } catch (error) {
      if (isUniqueViolation(error)) return duplicate(c, await existingByKey(pool, 'news', key));
      throw error;
    }
  });

  /** 자동 수집(GeekNews·요즘IT) 글은 숨김과 인사이트만 된다. 수정·삭제는 409 */
  const geeknewsLocked = async (id: string): Promise<boolean> =>
    ((await pool.query("select 1 from news where id = $1 and platform = any($2::text[])", [id, AUTO_PLATFORMS])).rowCount ?? 0) > 0;

  app.put('/news/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', 'news not found');
    const body = await parseBody(c, newsSchema);
    if (!body.ok) return body.res;
    if (await geeknewsLocked(id)) return fail(c, 409, 'conflict', 'automatically collected news can only be hidden');
    const key = urlKey(body.data.url)!;
    const found = await existingByKey(pool, 'news', key, id);
    if (found) return duplicate(c, found);
    try {
      const { rowCount } = await pool.query(
        `update news set platform = $2, platform_etc = $3, category = $4, outlet = $5, title = $6, summary = $7, url = $8,
                         content = $9, published_at = $10::timestamptz, hidden = $11, insight = $12, url_key = $13, updated_at = now()
         where id = $1 and deleted_at is null`,
        [id, ...newsColumns(body.data), key],
      );
      if (!rowCount) return fail(c, 404, 'not_found', 'news not found');
    } catch (error) {
      if (isUniqueViolation(error)) return duplicate(c, await existingByKey(pool, 'news', key, id));
      throw error;
    }
    const res: NewsResponse = { news: (await loadNews(pool, viewerOf(c), id))! };
    return c.json(res);
  });

  // 자동 수집 제목·링크는 유지하고, 관리자가 쓴 인사이트와 편집 본문을 저장한다.
  app.put('/news/:id/insight', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', 'news not found');
    const body = await parseBody(c, insightSchema);
    if (!body.ok) return body.res;
    const { rowCount } = await pool.query(
      `update news set insight = $2, content = coalesce($3, content), updated_at = now()
       where id = $1 and platform = any($4::text[]) and deleted_at is null`,
      [id, emptyToNull(body.data.insight), body.data.content ?? null, AUTO_PLATFORMS],
    );
    if (!rowCount) return fail(c, 404, 'not_found', 'news not found');
    const res: NewsResponse = { news: (await loadNews(pool, viewerOf(c), id))! };
    return c.json(res);
  });

  app.put('/news/:id/hidden', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', 'news not found');
    const body = await parseBody(c, hiddenSchema);
    if (!body.ok) return body.res;
    const { rowCount } = await pool.query('update news set hidden = $2, updated_at = now() where id = $1 and deleted_at is null', [id, body.data.hidden]);
    if (!rowCount) return fail(c, 404, 'not_found', 'news not found');
    const res: NewsResponse = { news: (await loadNews(pool, viewerOf(c), id))! };
    return c.json(res);
  });

  app.delete('/news/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', 'news not found');
    if (await geeknewsLocked(id)) return fail(c, 409, 'conflict', 'automatically collected news can only be hidden');
    const { rowCount } = await pool.query('update news set deleted_at = now() where id = $1 and deleted_at is null', [id]);
    return rowCount ? c.body(null, 204) : fail(c, 404, 'not_found', 'news not found');
  });

  // ── 회원 관리(상태·유형·역할) ──
  app.put('/users/:id', async (c) => {
    const id = c.req.param('id');
    if (id.length > 128 || id.includes('\u0000')) return fail(c, 404, 'not_found', 'member not found');
    const body = await parseBody(c, userChangeSchema);
    if (!body.ok) return body.res;
    const result = await changeUser(pool, viewerOf(c).id, id, body.data);
    if (result.kind === 'not_found') return fail(c, 404, 'not_found', 'member not found');
    if (result.kind === 'conflict') return fail(c, 409, 'conflict', result.message);
    const res: UserResponse = { user: result.user };
    return c.json(res);
  });

  app.delete('/users/:id', async (c) => {
    const id = c.req.param('id');
    if (!id || id.length > 128 || id.includes('\u0000')) return fail(c, 404, 'not_found', 'member not found');
    const requesterId = viewerOf(c).id;
    const result = await inTransaction(pool, async (db) => {
      const admins = (await db.query<{ user_id: string }>(`select user_id from member where role = 'ADMIN' order by user_id for update`)).rows;
      if (!admins.some((a) => a.user_id === requesterId)) return 'not_found' as const;
      const target = (await db.query<{ role: string }>('select role from member where user_id = $1 for update', [id])).rows[0];
      if (!target) return 'not_found' as const;
      if (id === requesterId || target.role === 'ADMIN') return 'conflict' as const;
      await db.query('delete from "user" where id = $1', [id]);
      return 'ok' as const;
    });
    if (result === 'not_found') return fail(c, 404, 'not_found', 'member not found');
    if (result === 'conflict') return fail(c, 409, 'conflict', 'admins and yourself cannot be withdrawn');
    return c.body(null, 204);
  });

  // ── 가입 승인(2.6절 변경 상자 9번) ──
  app.get('/approvals', async (c) => {
    const res: ApprovalsResponse = { users: await loadPendingUsers(pool) };
    return c.json(res);
  });

  app.post('/approvals/:id', async (c) => {
    const id = c.req.param('id');
    if (id.length > 128 || id.includes('\u0000')) return fail(c, 404, 'not_found', 'member not found');
    const body = await parseBody(c, approvalSchema);
    if (!body.ok) return body.res;
    const result = await decide(pool, id, body.data.decision);
    if (result === 'not_found') return fail(c, 404, 'not_found', 'member not found');
    if (result === 'done_already') return fail(c, 409, 'conflict', 'this sign-up is not waiting for approval');
    const res: UserResponse = { user: (await loadAdminUser(pool, id))! };
    return c.json(res);
  });

  return app;
}
