/**
 * bootstrap의 me와 users(LIVE-PLAN 4.3절), PUT /api/me/profile·POST /api/me/consent의 응답(me). 담당: W1.
 * 규칙
 * - 이메일은 어떤 응답에도 넣지 않는다(아래 SQL은 "user".email을 아예 읽지 않는다).
 * - 미등록 보는 사람에게는 이름·isAdmin만. 매니저·강사의 profile에는 수강생 항목 키가 아예 없다.
 * - 등록 회원에게는 등록한 활성 회원 전부(ADMIN도 자기 유형으로). ADMIN에게는 미등록·정지 회원과 관리 칸까지.
 * - 응답은 칸을 하나씩 골라 새 객체로 만든다. DB 행을 그대로 내보내지 않는다.
 */
import type { LiveProfile, LiveUser, Me, MemberStatus, Role, StudentFields, Tone, UserType } from '../../src/live/contract.js';
import type { Queryable, Seer } from './types.js';

/** 알림 읽음 키는 최근 것만 보낸다(4.3절). */
const NOTIF_READ_LIMIT = 500;

interface MemberRow {
  id: string;
  googleName: string;
  role: Role;
  type: UserType | null;
  status: MemberStatus;
  consentedAt: Date | null;
  tone: number;
  joinedAt: Date;
  hasBase: boolean;
  name: string | null;
  statusMsg: string | null;
  registeredAt: Date | null;
  updatedAt: Date | null;
  hasStudent: boolean;
  goal: StudentFields['goal'] | null;
  prevJobs: string[] | null;
  prevJobEtc: string | null;
  prevDomains: string[] | null;
  prevDomainEtc: string | null;
  wantJobs: string[] | null;
  wantJobEtc: string | null;
  wantDomains: string[] | null;
  wantDomainEtc: string | null;
  sido: string | null;
  sigungu: string | null;
  gender: StudentFields['gender'] | null;
  photoAt: Date | null;
}

const MEMBER_SQL = `
  select m.user_id as id, u.name as "googleName", m.role, m.type, m.status,
         m.consented_at as "consentedAt", m.tone, m.joined_at as "joinedAt",
         p.user_id is not null as "hasBase", p.name, p.status_msg as "statusMsg",
         p.registered_at as "registeredAt", p.updated_at as "updatedAt",
         sp.user_id is not null as "hasStudent", sp.goal,
         sp.prev_jobs as "prevJobs", sp.prev_job_etc as "prevJobEtc",
         sp.prev_domains as "prevDomains", sp.prev_domain_etc as "prevDomainEtc",
         sp.want_jobs as "wantJobs", sp.want_job_etc as "wantJobEtc",
         sp.want_domains as "wantDomains", sp.want_domain_etc as "wantDomainEtc",
         sp.sido, sp.sigungu, sp.gender,
         ph.updated_at as "photoAt"
  from member m
  join "user" u on u.id = m.user_id
  left join profile p on p.user_id = m.user_id
  left join student_profile sp on sp.user_id = m.user_id
  left join profile_photo ph on ph.user_id = m.user_id`;

const ORDER = 'order by p.registered_at desc nulls last, m.joined_at desc, m.user_id';

/** 프로필 등록 상태(2.4절 끝). guards.ts의 VIEWER_SQL과 같은 규칙이다. */
const isRegistered = (row: MemberRow): boolean =>
  row.hasBase && row.type !== null && (row.type !== 'STUDENT' || row.hasStudent);

const iso = (date: Date): string => date.toISOString();

/** 사진 주소. 바꾸면 ?v=가 달라져 브라우저가 새로 받는다(7절). 사진이 없으면 '' */
export const photoUrl = (id: string, at: Date | null): string =>
  at ? `/api/photos/${encodeURIComponent(id)}?v=${at.getTime()}` : '';

/** 수강생 항목. 비어 있는 '기타' 칸은 키를 넣지 않는다. */
function studentFieldsOf(row: MemberRow): StudentFields {
  return {
    goal: row.goal!,
    prevJobs: row.prevJobs ?? [],
    ...(row.prevJobEtc ? { prevJobEtc: row.prevJobEtc } : {}),
    prevDomains: row.prevDomains ?? [],
    ...(row.prevDomainEtc ? { prevDomainEtc: row.prevDomainEtc } : {}),
    wantJobs: row.wantJobs ?? [],
    ...(row.wantJobEtc ? { wantJobEtc: row.wantJobEtc } : {}),
    wantDomains: row.wantDomains ?? [],
    ...(row.wantDomainEtc ? { wantDomainEtc: row.wantDomainEtc } : {}),
    sido: row.sido!,
    sigungu: row.sigungu!,
    gender: row.gender!,
  };
}

/** 유형별 프로필. 매니저·강사(또는 수강생 항목이 아직 없는 수강생)는 공통 칸만. 공통 프로필이 없으면 undefined */
function profileOf(row: MemberRow): LiveProfile | undefined {
  if (!row.hasBase) return undefined;
  const base = {
    name: row.name!,
    status: row.statusMsg ?? '',
    photo: photoUrl(row.id, row.photoAt),
    registeredAt: iso(row.registeredAt!),
    updatedAt: iso(row.updatedAt!),
  };
  return row.type === 'STUDENT' && row.hasStudent ? { ...base, ...studentFieldsOf(row) } : base;
}

const toneOf = (row: MemberRow): Tone => row.tone as Tone;

/** 로그인한 나. 로그인하지 않았거나 계정이 없으면 null */
export async function loadMe(db: Queryable, seer: Seer): Promise<Me | null> {
  if (!seer) return null;
  const { rows } = await db.query<MemberRow>(`${MEMBER_SQL} where m.user_id = $1`, [seer.id]);
  const row = rows[0];
  if (!row) return null;
  const { rows: read } = await db.query<{ key: string }>(
    'select key from notif_read where user_id = $1 order by read_at desc, key limit $2',
    [seer.id, NOTIF_READ_LIMIT],
  );
  const profile = profileOf(row);
  return {
    id: row.id,
    googleName: row.googleName,
    role: row.role,
    type: row.type,
    status: row.status,
    consentedAt: row.consentedAt ? iso(row.consentedAt) : null,
    tone: toneOf(row),
    hasProfile: isRegistered(row),
    ...(profile ? { profile } : {}),
    notifRead: read.map(({ key }) => key),
  };
}

/** 등록 회원에게 보이는 한 명: 유형, 바탕색, 유형별 프로필(사진 주소 포함) */
function cardOf(row: MemberRow): LiveUser {
  const profile = profileOf(row);
  return {
    id: row.id,
    isAdmin: row.role === 'ADMIN',
    ...(row.type ? { type: row.type } : {}),
    tone: toneOf(row),
    ...(profile ? { profile } : {}),
  };
}

/** bootstrap의 users. 보는 사람의 상태(4.3절 표)에 맞게 거른다. */
export async function loadUsers(db: Queryable, seer: Seer): Promise<LiveUser[]> {
  if (!seer) return [];

  if (seer.role === 'ADMIN') {
    // 회원 관리(SCR-ADMIN-05): 미등록·정지 회원까지 모두
    const { rows } = await db.query<MemberRow>(`${MEMBER_SQL} ${ORDER}`);
    return rows.map((row) => ({
      ...cardOf(row),
      role: row.role,
      status: row.status,
      consentedAt: row.consentedAt ? iso(row.consentedAt) : null,
      joinedAt: iso(row.joinedAt),
      googleName: row.googleName,
    }));
  }

  const { rows } = await db.query<MemberRow>(`${MEMBER_SQL} where m.status = 'active' ${ORDER}`);
  const registered = rows.filter(isRegistered);
  if (seer.hasProfile) return registered.map(cardOf);
  // 미등록(동의 전 포함): 글쓴이 이름을 보여 줄 만큼만
  return registered.map((row) => ({ id: row.id, isAdmin: row.role === 'ADMIN', name: row.name! }));
}
