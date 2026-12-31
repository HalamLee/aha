import type { Comment, Db, Job, News, Post, Profile, Scrap, User } from '../mock'
import type { ProfileInput } from '../store/types'
import type {
  BootstrapResponse, LiveComment, LiveHearts, LiveJob, LiveNews, LivePost, LiveProfile, LiveScrap, LiveUser, Me,
  StudentFields, ProfileInput as LiveProfileInput,
} from './contract'

// 서버 응답(contract.ts)을 화면의 Db(src/mock/types.ts) 모양으로 바꿔요(LIVE-PLAN 5.4절).
// 그래서 selectors.ts·알림 계산·화면 코드는 데모와 실제가 같아요.

/** 좋아요를 누른 다른 사람 자리(서버는 개수만 알려 줘요). 회원 ID와 겹치지 않는 모양이에요 */
const OTHER = '~other:'

/** { count, mine } → 누른 회원 ID 목록. 내가 눌렀으면 내 ID, 나머지는 빈 자리로 채워요 */
export function heartList(h: { count: number; mine: boolean }, meId: string | undefined): string[] {
  const mine = h.mine && !!meId
  const others = Math.max(0, h.count - (mine ? 1 : 0))
  return [...(mine ? [meId] : []), ...Array.from({ length: others }, (_, i) => `${OTHER}${i}`)]
}

const toHearts = (hearts: LiveHearts, meId: string | undefined): Db['hearts'] =>
  Object.fromEntries(Object.entries(hearts).map(([k, v]) => [k, heartList(v, meId)]))

function toProfile(p: LiveProfile): Profile {
  return { ...p }
}

/** 미등록 보는 사람에게는 이름만 와요 → 사진 없는 프로필(아바타가 이름 첫 글자로 보여요) */
function nameOnly(name: string): Profile {
  return { name, status: '', photo: '', registeredAt: '', updatedAt: '' }
}

export function toUser(u: LiveUser): User {
  const profile = u.profile ? toProfile(u.profile) : u.name !== undefined ? nameOnly(u.name) : undefined
  const role = u.role ?? (u.isAdmin ? 'ADMIN' : 'MEMBER')
  return {
    id: u.id,
    realName: u.realName ?? undefined,
    email: '', // 이메일은 서버가 보내지 않아요
    role,
    isAdmin: role === 'ADMIN',
    type: u.type,
    // 승인 정보는 ADMIN 보기에만 와요. 다른 사람에게는 승인된 회원만 오니 approved예요
    approval: u.approval ?? 'approved',
    ...(u.requestedType ? { requestedType: u.requestedType } : {}),
    ...(u.requestedAt ? { requestedAt: u.requestedAt } : {}),
    status: u.status ?? 'active',
    joinedAt: u.joinedAt ?? u.profile?.registeredAt ?? '',
    consentedAt: u.consentedAt ?? undefined,
    tone: u.tone ?? 1,
    profile,
  }
}

/** 로그인한 나. 프로필 등록 상태(hasProfile)가 아니면 프로필이 없는 것으로 봐요(화면의 "프로필 미등록").
 *  그때 받은 공통 프로필(강사·매니저용으로 쓴 사진·이름·상태 메시지)은 draft로 넘겨 수강생 프로필 등록에 채워 둬요. */
export function meToUser(me: Me, listed: User | undefined): User {
  return {
    id: me.id,
    realName: me.realName ?? undefined,
    email: '',
    role: me.role,
    isAdmin: me.role === 'ADMIN',
    type: me.type ?? undefined,
    approval: me.approval,
    ...(me.requestedType ? { requestedType: me.requestedType } : {}),
    ...(listed?.requestedAt ? { requestedAt: listed.requestedAt } : {}),
    status: me.status,
    joinedAt: listed?.joinedAt ?? '',
    consentedAt: me.consentedAt ?? undefined,
    tone: me.tone,
    profile: me.hasProfile && me.profile ? toProfile(me.profile) : undefined,
    ...(!me.hasProfile && me.profile ? { draft: toProfile(me.profile) } : {}),
  }
}

export function toPost(p: LivePost, meId: string | undefined): Post {
  return {
    id: p.id,
    authorId: p.authorId ?? '',
    category: p.category,
    title: p.title,
    body: p.body ?? '',
    views: p.views,
    viewedBy: p.viewedByMe && meId ? [meId] : [],
    ...(p.pinned ? { pinned: true } : {}),
    ...(p.asAdmin ? { asAdmin: true } : {}),
    ...(p.anonymous ? { anonymous: true } : {}),
    createdAt: p.createdAt,
    ...(p.updatedAt ? { updatedAt: p.updatedAt } : {}),
    ...(p.deletedAt ? { deletedAt: p.deletedAt } : {}),
    ...(p.deletedBy ? { deletedBy: p.deletedBy } : {}),
  }
}

export function toComment(c: LiveComment): Comment {
  return {
    id: c.id,
    postId: c.postId,
    ...(c.parentId ? { parentId: c.parentId } : {}),
    authorId: c.authorId ?? '',
    ...(c.asAdmin ? { asAdmin: true } : {}),
    ...(c.anonNo !== undefined ? { anonNo: c.anonNo } : {}),
    body: c.body ?? '',
    createdAt: c.createdAt,
    ...(c.updatedAt ? { updatedAt: c.updatedAt } : {}),
    ...(c.deletedAt ? { deletedAt: c.deletedAt } : {}),
    ...(c.deletedBy ? { deletedBy: c.deletedBy } : {}),
  }
}

export const toJob = (j: LiveJob): Job => ({ ...j, content: j.content ?? '' })
export const newsBody = (n: LiveNews) => ({ content: n.content ?? '', insight: n.insight })
export const toNews = (n: LiveNews): News => ({ ...n, ...newsBody(n) })
/** 스크랩할 때 저장해 둔 정보(채용: 회사·제목·마감일·링크, 소식: 매체·제목·분류·발행일·링크) */
const toScrap = (s: LiveScrap, meId: string): Scrap => ({ userId: meId, type: s.type, targetId: s.targetId, at: s.at, ...(s.saved ? { saved: { ...s.saved } } : {}) })

export interface Adapted {
  db: Db
  /** 가입 동의까지 마친 나(동의 전이면 undefined — 화면에서는 아직 로그인 전으로 보여요) */
  me: User | undefined
  /** 세션의 회원 ID(동의 전 포함). 쓰기 요청의 X-User-Id예요 */
  sessionId: string | null
  /** 로그인했지만 가입 동의 전 */
  needsConsent: boolean
  notifRead: string[]
}

export function adapt(res: BootstrapResponse): Adapted {
  const meId = res.me?.id
  const listed = res.db.users.map(toUser)
  const self = res.me ? meToUser(res.me, listed.find((u) => u.id === meId)) : undefined
  // 회원 목록의 "나"는 내 정보(Me)로 맞춰요. 목록에 없으면(미등록) 넣어 둬요.
  const users = self ? [...listed.filter((u) => u.id !== self.id), self] : listed
  const db: Db = {
    users,
    posts: res.db.posts.map((p) => toPost(p, meId)),
    comments: res.db.comments.map(toComment),
    hearts: toHearts(res.db.hearts, meId),
    scraps: meId ? res.db.scraps.map((s) => toScrap(s, meId)) : [],
    jobs: res.db.jobs.map(toJob),
    news: res.db.news.map(toNews),
    sources: res.db.sources,
  }
  const consented = !!res.me?.consentedAt
  return {
    db,
    me: consented ? self : undefined,
    sessionId: meId ?? null,
    needsConsent: !!res.me && !consented,
    notifRead: res.me?.notifRead ?? [],
  }
}

// ── 화면 입력 → 서버 입력 ───────────────────────────────

const STUDENT_KEYS: (keyof StudentFields)[] = [
  'goal', 'prevJobs', 'prevJobEtc', 'prevDomains', 'prevDomainEtc', 'wantJobs', 'wantJobEtc', 'wantDomains', 'wantDomainEtc', 'sido', 'sigungu', 'gender',
]

/** 프로필 저장 입력. 서버는 모르는 칸을 거절해서(strict) 필요한 칸만 골라요.
 *  사진은 새로 고른 것(dataURL)만 보내요. 이미 저장된 사진 주소(/api/photos/…)면 빼서 기존 사진을 유지해요. */
export function profileInput(p: ProfileInput, student: boolean): LiveProfileInput {
  const base = { name: p.name, status: p.status, ...(p.photo.startsWith('data:') ? { photo: p.photo } : {}) }
  if (!student) return base
  const fields = Object.fromEntries(STUDENT_KEYS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]))
  return { ...base, ...fields } as LiveProfileInput
}
