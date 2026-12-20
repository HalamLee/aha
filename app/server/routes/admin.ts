/**
 * 관리자: jobs, news, users/:id, approvals(LIVE-PLAN 4.5절, 2.6절 변경 상자 9번). 경로는 /api/admin 아래이고 needAdmin은 app.ts가 이미 붙였다.
 * 담당: W3. 입력은 모두 zod로 검사하고(실패하면 400 bad_request + field), 같은 원문 링크는 숨김·지운 것과도 겹치면 409 duplicate_url이다.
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
import { cleanInsight, hasHiddenChar, INSIGHT_MAX } from '../../src/lib/textRules.js';
import { UNIQUE_VIOLATION } from '../errorCode.js';
import { viewerOf } from '../guards.js';
import { badBody, fail, readBody, type AppEnv } from '../http.js';
import { loadJob, loadNews } from '../load/feeds.js';
import { loadAdminUser, loadPendingUsers } from '../load/members.js';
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
const longText = z.string().refine((s) => chars(s) <= 20000 && clean(s));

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
const NEWS_PLATFORMS = ['email', 'web', 'etc'] as const; // geeknews는 서버가 자동으로 넣어서 고를 수 없다

/** platform이 etc일 때만 직접 적은 이름이 필요하다(1~20자). 아니면 버린다. */
const etcName = (platform: string, etc: string | undefined, ctx: z.RefinementCtx) => {
  if (platform === 'etc' && !(etc && chars(etc) >= 1 && chars(etc) <= 20)) {
    ctx.addIssue({ code: 'custom', path: ['platformEtc'], message: 'platformEtc is required for etc' });
  }
};

const jobSchema = z
  .strictObject({
    platform: z.enum(JOB_PLATFORMS),
    platformEtc: optionalText(20),
    company: text(1, 40),
    title: text(2, 100),
    url: httpUrl,
    role: optionalText(40),
    career: optionalText(40),
    location: optionalText(30),
    deadline: z.union([ymd, z.literal('')]).optional(),
    domain: optionalText(40),
    content: longText,
    imageOnly: z.boolean().optional(),
    recruitClosed: z.boolean().optional(),
    hidden: z.boolean(),
  })
  .superRefine((v, ctx) => etcName(v.platform, v.platformEtc, ctx));

const newsSchema = z
  .strictObject({
    platform: z.enum(NEWS_PLATFORMS),
    platformEtc: optionalText(20),
    category: z.enum(['fintech', 'pm', 'dev']),
    outlet: text(1, 30),
    title: text(2, 100),
    url: httpUrl,
    publishedAt,
    summary: optionalText(120),
    insight: z.string().overwrite(cleanInsight).refine((s) => chars(s) <= INSIGHT_MAX && !hasHiddenChar(s)).optional(),
    content: longText,
    hidden: z.boolean(),
  })
  .superRefine((v, ctx) => etcName(v.platform, v.platformEtc, ctx));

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

type JobInputParsed = z.infer<typeof jobSchema>;
type NewsInputParsed = z.infer<typeof newsSchema>;

const emptyToNull = (s: string | undefined): string | null => (s ? s : null);

const jobColumns = (v: JobInputParsed) => [
  v.platform,
  v.platform === 'etc' ? emptyToNull(v.platformEtc) : null,
  v.company,
  v.title,
  v.url,
  v.role ?? '',
  v.career ?? '',
  v.domain ?? '',
  v.location ?? '',
  emptyToNull(v.deadline),
  v.content,
  v.hidden,
];

const newsColumns = (v: NewsInputParsed) => [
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

const duplicate = (c: Context<AppEnv>, id: string | null) =>
  fail(c, 409, 'duplicate_url', 'the same link is already registered', id ? { id } : {});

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
  app.post('/jobs', async (c) => {
    const body = await parseBody(c, jobSchema);
    if (!body.ok) return body.res;
    const key = urlKey(body.data.url)!;
    const found = await existingByKey(pool, 'job', key);
    if (found) return duplicate(c, found);
    try {
      const { rows } = await pool.query<{ id: string }>(
        `insert into job (platform, platform_etc, company, title, url, role, career, domain, location, deadline, content, hidden,
                          url_key, recruit_closed, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11, $12, $13, $14, $15) returning id`,
        [...jobColumns(body.data), key, body.data.recruitClosed ?? false, viewerOf(c).id],
      );
      const job = await loadJob(pool, viewerOf(c), rows[0]!.id);
      const res: JobResponse = { job: job! };
      return c.json(res, 201);
    } catch (error) {
      if (isUniqueViolation(error)) return duplicate(c, await existingByKey(pool, 'job', key));
      throw error;
    }
  });

  app.put('/jobs/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', 'job not found');
    const body = await parseBody(c, jobSchema);
    if (!body.ok) return body.res;
    const key = urlKey(body.data.url)!;
    const found = await existingByKey(pool, 'job', key, id);
    if (found) return duplicate(c, found);
    try {
      const { rowCount } = await pool.query(
        `update job set platform = $2, platform_etc = $3, company = $4, title = $5, url = $6, role = $7, career = $8, domain = $9,
                        location = $10, deadline = $11::date, content = $12, hidden = $13,
                        url_key = $14, recruit_closed = coalesce($15, recruit_closed), updated_at = now()
         where id = $1 and deleted_at is null`,
        [id, ...jobColumns(body.data), key, body.data.recruitClosed ?? null],
      );
      if (!rowCount) return fail(c, 404, 'not_found', 'job not found');
    } catch (error) {
      if (isUniqueViolation(error)) return duplicate(c, await existingByKey(pool, 'job', key, id));
      throw error;
    }
    const res: JobResponse = { job: (await loadJob(pool, viewerOf(c), id))! };
    return c.json(res);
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

  /** 긱뉴스(자동 수집) 글은 숨김만 된다. 수정·삭제는 409 */
  const geeknewsLocked = async (id: string): Promise<boolean> =>
    ((await pool.query("select 1 from news where id = $1 and platform = 'geeknews'", [id])).rowCount ?? 0) > 0;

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
