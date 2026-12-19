/**
 * 요청한 사람을 읽는 곳과 주소별 검사(LIVE-PLAN 2.4절 5·6번).
 * 각 주소는 필요한 검사 하나만 붙인다. 뒤의 검사는 앞의 검사를 포함한다: needLogin < needConsent < needMember < needProfile.
 * needMember·needProfile은 가입 승인(approval = approved)까지 본다. 강사·매니저의 승인 대기·거절은 403 needs_approval.
 * needAdmin은 app.ts가 /api/admin/* 전체에 붙인다(관리자가 아니면 404).
 */
import type { Context, MiddlewareHandler } from 'hono';
import type { Pool, PoolClient } from 'pg';
import type { Approval, Role, UserType } from '../src/live/contract.js';
import { fail, type AppEnv, type Viewer } from './http.js';

type Queryable = Pick<Pool | PoolClient, 'query'>;

interface ViewerRow {
  role: Role | null;
  type: UserType | null;
  status: 'active' | 'suspended' | null;
  approval: Approval | null;
  consented: boolean;
  hasProfile: boolean;
}

const VIEWER_SQL = `
  select m.role, m.type, m.status, m.approval,
         m.consented_at is not null as consented,
         (p.user_id is not null and m.type is not null and (m.type <> 'STUDENT' or sp.user_id is not null)) as "hasProfile"
  from "user" u
  left join member m on m.user_id = u.id
  left join profile p on p.user_id = u.id
  left join student_profile sp on sp.user_id = u.id
  where u.id = $1`;

/**
 * 회원 행을 만든다(없을 때만). 회원 구분(type)은 가입 동의 때 본인이 고르므로 여기서는 비워 둔다(2.6절 변경 상자 9번).
 * 역할은 언제나 MEMBER로 시작한다. 처음 관리자는 개발자가 DB에서 바꾼다(변경 상자 7번).
 */
export async function ensureMember(db: Queryable, userId: string): Promise<void> {
  await db.query(
    `insert into member (user_id) select u.id from "user" u where u.id = $1 on conflict (user_id) do nothing`,
    [userId],
  );
}

export type LoadedViewer = Viewer & { status: 'active' | 'suspended' };

/** 세션의 사람을 읽는다. 회원 행이 없으면 만든다. 계정이 지워졌으면 null */
export async function loadViewer(db: Queryable, userId: string): Promise<LoadedViewer | null> {
  const read = async () => (await db.query<ViewerRow>(VIEWER_SQL, [userId])).rows[0];
  let row = await read();
  if (!row) return null;
  if (row.role === null) {
    await ensureMember(db, userId);
    row = await read();
    if (!row || row.role === null || row.status === null) return null;
  }
  const { role, type, status, consented, hasProfile, approval } = row;
  return { id: userId, role, type, status: status ?? 'active', consented, hasProfile, approval: approval ?? 'approved' };
}

/** 검사를 통과한 뒤 쓰는 요청한 사람. 검사 없이 부르면 던진다. */
export function viewerOf(c: Context<AppEnv>): Viewer {
  const viewer = c.get('viewer');
  if (!viewer) throw new Error('viewerOf는 needLogin 뒤에서만 부른다');
  return viewer;
}

export const needLogin: MiddlewareHandler<AppEnv> = async (c, next) =>
  c.get('viewer') ? next() : fail(c, 401, 'signed_out', 'sign in first');

export const needConsent: MiddlewareHandler<AppEnv> = async (c, next) => {
  const viewer = c.get('viewer');
  if (!viewer) return fail(c, 401, 'signed_out', 'sign in first');
  if (!viewer.consented) return fail(c, 403, 'needs_consent', 'agree to the terms first');
  return next();
};

/** 동의 + 가입 승인. 프로필은 보지 않는다(채용 상세처럼 미등록 회원도 되는 주소) */
export const needMember: MiddlewareHandler<AppEnv> = async (c, next) => {
  const viewer = c.get('viewer');
  if (!viewer) return fail(c, 401, 'signed_out', 'sign in first');
  if (!viewer.consented) return fail(c, 403, 'needs_consent', 'agree to the terms first');
  if (viewer.approval !== 'approved') return fail(c, 403, 'needs_approval', 'wait for the admin to approve your sign-up');
  return next();
};

export const needProfile: MiddlewareHandler<AppEnv> = async (c, next) => {
  const viewer = c.get('viewer');
  if (!viewer) return fail(c, 401, 'signed_out', 'sign in first');
  if (!viewer.consented) return fail(c, 403, 'needs_consent', 'agree to the terms first');
  if (viewer.approval !== 'approved') return fail(c, 403, 'needs_approval', 'wait for the admin to approve your sign-up');
  if (!viewer.hasProfile) return fail(c, 403, 'needs_profile', 'register a profile first');
  return next();
};

/** 관리자가 아니면 주소가 없는 것처럼 404(SPEC 2.2 "관리자 화면 404") */
export const needAdmin: MiddlewareHandler<AppEnv> = async (c, next) =>
  c.get('viewer')?.role === 'ADMIN' ? next() : fail(c, 404, 'not_found', 'not found');
