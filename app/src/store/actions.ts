import { isAnonCategory } from '../lib/anon'
import type { Category, Comment, Db, Job, JobLink, News, Post, Profile, Role, Scrap, ScrapSaved, UserType } from '../mock'
import { nowIso } from '../lib/time'
import { urlKey } from '../../server/urlKey'

// 데이터를 바꾸는 순수 함수들이에요. 항상 새 객체를 돌려줘요(원본은 그대로).
// 실제 서비스에서는 이 자리가 서버 API 호출로 바뀌어요.

export const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const mapById = <T extends { id: string }>(list: T[], id: string, fn: (x: T) => T) => list.map((x) => (x.id === id ? fn(x) : x))

/** 프로필 저장. 유형은 가입 동의 때 이미 골랐어요(옛 데이터처럼 없으면 수강생).
 *  매니저·강사는 사진·이름·상태 메시지만 넘겨요(이전에 있던 수강생 항목은 지우지 않고 화면에서만 안 써요). */
export function saveProfile(db: Db, userId: string, profile: Omit<Profile, 'registeredAt' | 'updatedAt'>): Db {
  const now = nowIso()
  return {
    ...db,
    users: mapById(db.users, userId, (u) => ({
      ...u,
      type: u.type ?? 'STUDENT',
      draft: undefined,
      profile: { ...u.profile, ...profile, registeredAt: u.profile?.registeredAt ?? u.draft?.registeredAt ?? now, updatedAt: now },
    })),
  }
}

/** 고른 회원 구분: 수강생은 바로 승인, 강사·매니저는 승인 대기(신청 시각 기록) */
const chosen = (type: UserType) =>
  type === 'STUDENT'
    ? { type, requestedType: type, approval: 'approved' as const, requestedAt: undefined }
    : { type, requestedType: type, approval: 'pending' as const, requestedAt: nowIso() }

/** 가입 동의 + 실명 입력 + 회원 구분 고르기 */
export const consent = (db: Db, userId: string, type: UserType, realName: string): Db =>
  ({ ...db, users: mapById(db.users, userId, (u) => ({ ...u, realName, consentedAt: nowIso(), ...chosen(type) })) })

/** 거절된 사람이 구분을 다시 골라요(거절 상태일 때만). 수강생을 고르면 미리 쓴 프로필은 수강생 프로필 등록에 채워 둬요 */
export function chooseType(db: Db, userId: string, type: UserType): Db {
  const u = db.users.find((x) => x.id === userId)
  if (u?.approval !== 'rejected') return db
  const typed = setUserType(db, userId, type)
  return { ...typed, users: mapById(typed.users, userId, (x) => ({ ...x, ...chosen(type) })) }
}

export type ApprovalDecision = 'approve' | 'student' | 'reject'
/** 관리자 가입 승인: [승인] · [수강생으로 바꿔 승인] · [거절]. 승인 대기인 사람만 처리해요 */
export function decideApproval(db: Db, userId: string, decision: ApprovalDecision): Db {
  const u = db.users.find((x) => x.id === userId)
  if (!u || u.approval !== 'pending') return db
  if (decision === 'reject') return { ...db, users: mapById(db.users, userId, (x) => ({ ...x, approval: 'rejected' as const })) }
  const approved = { ...db, users: mapById(db.users, userId, (x) => ({ ...x, approval: 'approved' as const })) }
  return decision === 'student' ? setUserType(approved, userId, 'STUDENT') : approved
}

/** 데모 "프로필 미등록": 수강생을 골라 동의만 한 상태 */
export const resetNewbie = (db: Db, userId: string): Db =>
  ({ ...db, users: mapById(db.users, userId, (u) => ({ ...u, realName: u.realName ?? '김하윤', profile: undefined, draft: undefined, type: 'STUDENT' as const, requestedType: 'STUDENT' as const, approval: 'approved' as const, consentedAt: u.consentedAt ?? nowIso() })) })

/** 데모 "승인 대기": 강사로 가입해 승인을 기다리는 상태로 되돌려요(관리자가 처리했어도) */
export const resetPending = (db: Db, userId: string): Db =>
  ({ ...db, users: mapById(db.users, userId, (u) => {
    const profile = u.profile ?? u.draft
    return { ...u, profile, draft: undefined, type: 'INSTRUCTOR' as const, requestedType: 'INSTRUCTOR' as const, approval: 'pending' as const, requestedAt: u.requestedAt ?? nowIso() }
  }) })

type PostInput = { category: Category; title: string; body: string; pinned?: boolean }
/** 고정은 공지(관리자 모드 글)만 할 수 있어요 */
export function createPost(db: Db, authorId: string, input: PostInput, id: string, asAdmin = false): Db {
  const { pinned, ...rest } = input
  const post: Post = { id, authorId, ...rest, ...(isAnonCategory(rest.category) ? { anonymous: true } : {}), views: 0, viewedBy: [], createdAt: nowIso(), ...(asAdmin ? { asAdmin: true } : {}), ...(asAdmin && pinned ? { pinned: true } : {}) }
  return { ...db, posts: [...db.posts, post] }
}

export const updatePost = (db: Db, id: string, input: PostInput): Db =>
  ({ ...db, posts: mapById(db.posts, id, (p) => {
    const { pinned, ...input2 } = input
    // 공지는 다른 카테고리로, 일반 글은 공지로 바꿀 수 없어요(2.6절 변경 상자 10번 ⑧)
    // 익명·문의/건의는 다른 카테고리와 서로 바꿀 수 없어요(익명이 풀리거나 생기지 않게)
    const locked = (input2.category === 'notice') !== (p.category === 'notice') || isAnonCategory(input2.category) || isAnonCategory(p.category)
    const rest = locked ? { ...input2, category: p.category } : input2
    const keep = pinned === undefined || !p.asAdmin ? p.pinned : pinned // 관리자 모드 글만 고정을 바꿀 수 있어요
    const { pinned: _old, ...base } = p
    return { ...base, ...rest, ...(keep ? { pinned: true } : {}), updatedAt: nowIso() }
  }) })

/** 관리자 화면 공지 목록의 [고정 켜기/끄기] (수정 표시는 붙이지 않아요) */
export const setPinned = (db: Db, id: string, pinned: boolean): Db =>
  ({ ...db, posts: mapById(db.posts, id, (p) => {
    const { pinned: _old, ...base } = p
    return p.asAdmin && pinned ? { ...base, pinned: true } : base
  }) })

export const deletePost = (db: Db, id: string, by: 'author' | 'admin'): Db =>
  ({ ...db, posts: mapById(db.posts, id, (p) => ({ ...p, deletedAt: nowIso(), deletedBy: by })) })

/** BOARD-03: 로그인한 사람마다 한 번, 작성자 본인은 세지 않아요 */
export const viewPost = (db: Db, id: string, userId: string): Db =>
  ({ ...db, posts: mapById(db.posts, id, (p) => (p.authorId === userId || p.viewedBy.includes(userId) ? p : { ...p, views: p.views + 1, viewedBy: [...p.viewedBy, userId] })) })

export function addComment(db: Db, postId: string, authorId: string, body: string, parentId?: string, asAdmin = false): Db {
  const post = db.posts.find((p) => p.id === postId)
  let anonNo: number | undefined
  if (post?.anonymous && !asAdmin) {
    const onPost = db.comments.filter((x) => x.postId === postId)
    anonNo = !post.asAdmin && post.authorId === authorId ? 0
      : onPost.find((x) => x.authorId === authorId && !!x.anonNo)?.anonNo ?? Math.max(0, ...onPost.map((x) => x.anonNo ?? 0)) + 1
  }
  const c: Comment = { id: uid('c'), postId, authorId, body, ...(anonNo !== undefined ? { anonNo } : {}), createdAt: nowIso(), ...(parentId ? { parentId } : {}), ...(asAdmin ? { asAdmin: true } : {}) }
  return { ...db, comments: [...db.comments, c] }
}

export const editComment = (db: Db, id: string, body: string): Db =>
  ({ ...db, comments: mapById(db.comments, id, (c) => ({ ...c, body, updatedAt: nowIso() })) })

export const deleteComment = (db: Db, id: string, by: 'author' | 'admin'): Db =>
  ({ ...db, comments: mapById(db.comments, id, (c) => ({ ...c, deletedAt: nowIso(), deletedBy: by })) })

export function toggleHeart(db: Db, key: string, userId: string): Db {
  const list = db.hearts[key] ?? []
  const next = list.includes(userId) ? list.filter((u) => u !== userId) : [...list, userId]
  return { ...db, hearts: { ...db.hearts, [key]: next } }
}

/** 채용·소식을 스크랩할 때 저장해 두는 정보(SPEC JOB-03·NEWS-04: 내려가도 마이페이지에 남음) */
function savedOf(db: Db, type: Scrap['type'], targetId: string): ScrapSaved | undefined {
  if (type === 'job') {
    const j = db.jobs.find((x) => x.id === targetId)
    return j && { title: j.title, url: j.url, company: j.company, ...(j.deadline ? { deadline: j.deadline } : {}) }
  }
  if (type === 'news') {
    const n = db.news.find((x) => x.id === targetId)
    return n && { title: n.title, url: n.url, outlet: n.outlet, category: n.category, publishedAt: n.publishedAt }
  }
  return undefined
}

export function toggleScrap(db: Db, userId: string, type: Scrap['type'], targetId: string): [Db, boolean] {
  const has = db.scraps.some((s) => s.userId === userId && s.type === type && s.targetId === targetId)
  const scraps = has
    ? db.scraps.filter((s) => !(s.userId === userId && s.type === type && s.targetId === targetId))
    : [{ userId, type, targetId, at: nowIso(), ...(savedOf(db, type, targetId) ? { saved: savedOf(db, type, targetId) } : {}) }, ...db.scraps]
  return [{ ...db, scraps }, !has]
}

export const setJobHidden = (db: Db, id: string, hidden: boolean): Db => ({ ...db, jobs: mapById(db.jobs, id, (j) => ({ ...j, hidden })) })
export const setNewsHidden = (db: Db, id: string, hidden: boolean): Db => ({ ...db, news: mapById(db.news, id, (n) => ({ ...n, hidden })) })

/** 서버 JobInput과 같아요: postedOn ''은 비우기, 고칠 때 links·postedOn·imageUrls·region을 빼면 그대로 둬요 */
export type JobInput = Pick<Job, 'platform' | 'platformEtc' | 'company' | 'title' | 'url' | 'role' | 'career' | 'location' | 'domain' | 'content' | 'hidden' | 'employment' | 'region'> & { deadline?: string; postedOn?: string; links?: JobLink[]; imageUrls?: string[] }
/**
 * 같은 원문 링크(꼬리표를 뗀 표준 모양, 서버와 같은 urlKey)로 이미 있는 채용·소식의 ID. 숨기거나 지운 것도 겹치면 막아요(SPEC ADMIN-01).
 * 고치는 중인 그 글(exceptId)은 빼요. 없으면 undefined
 */
export function duplicateOf(list: { id: string; url: string }[], url: string, exceptId?: string): string | undefined {
  const key = urlKey(url)
  return key === null ? undefined : list.find((x) => x.id !== exceptId && urlKey(x.url) === key)?.id
}

/**
 * 채용공고의 대표·추가 원문 링크 중 다른 공고(숨김·지운 것 포함)의 대표·추가 링크와 겹치는 첫 번째(서버 409와 같아요).
 * field는 겹친 칸: 대표 링크면 'url', 추가 링크면 'links.N'
 */
export function jobDuplicateOf(
  jobs: { id: string; url: string; links?: JobLink[] }[],
  input: { url: string; links?: JobLink[] },
  exceptId?: string,
): { id: string; field: string } | undefined {
  const keysOf = (j: { url: string; links?: JobLink[] }) => [j.url, ...(j.links ?? []).map((l) => l.url)].map((u) => urlKey(u))
  const mine = keysOf(input)
  for (const [i, key] of mine.entries()) {
    const found = key === null ? undefined : jobs.find((j) => j.id !== exceptId && keysOf(j).includes(key))
    if (found) return { id: found.id, field: i === 0 ? 'url' : `links.${i - 1}` }
  }
  return undefined
}

export function saveJob(db: Db, input: JobInput, id?: string): Db {
  const { postedOn, links, imageUrls, region, ...rest } = input
  if (id) {
    return {
      ...db,
      jobs: mapById(db.jobs, id, (j) => ({
        ...j, ...rest, deadline: rest.deadline || undefined,
        links: links ?? j.links, imageUrls: imageUrls ?? j.imageUrls, region: region ?? j.region, postedOn: postedOn === undefined ? j.postedOn : postedOn || undefined,
      })),
    }
  }
  const now = nowIso()
  const job: Job = { id: uid('j'), ...rest, deadline: rest.deadline || undefined, links: links ?? [], imageUrls: imageUrls ?? [], region: region ?? 'seoul', postedOn: postedOn || undefined, postedAt: now, collectedAt: now }
  return { ...db, jobs: [job, ...db.jobs] }
}
export const deleteJob = (db: Db, id: string): Db => ({ ...db, jobs: mapById(db.jobs, id, (j) => ({ ...j, deletedAt: nowIso() })) })

export type NewsInput = Pick<News, 'platform' | 'platformEtc' | 'outlet' | 'title' | 'url' | 'category' | 'publishedAt' | 'summary' | 'insight' | 'content' | 'hidden'>
export function saveNews(db: Db, input: NewsInput, id?: string): Db {
  if (id) return { ...db, news: mapById(db.news, id, (n) => ({ ...n, ...input })) }
  const n: News = { id: uid('n'), ...input, collectedAt: nowIso() }
  return { ...db, news: [n, ...db.news] }
}
export const deleteNews = (db: Db, id: string): Db => ({ ...db, news: mapById(db.news, id, (n) => ({ ...n, deletedAt: nowIso() })) })

/** SRC-04 지금 읽기(흉내): GeekNews 피드를 다시 읽어 성공으로 바꿔요 */
export function collectNow(db: Db): Db {
  const now = nowIso()
  return {
    ...db,
    lastCollectAt: now,
    sources: db.sources.map((s) => ({ ...s, status: 'ok' as const, error: undefined, lastSuccessAt: now, lastTriedAt: now })),
  }
}

export const setUserStatus = (db: Db, id: string, status: 'active' | 'suspended'): Db => ({ ...db, users: mapById(db.users, id, (u) => ({ ...u, status })) })

// ── 회원 관리: 유형·역할 (관리자만) ──

/** 수강생 항목(참여 목적 등)이 있는 프로필인지 */
export const hasStudentFields = (p?: Profile) => !!p?.goal && !!p.gender

/** 유형 바꾸기(관리자). 관리자가 바꾼 구분은 승인된 것으로 봐요. 수강생 → 매니저·강사는 수강생 항목을 지우지 않고 화면에서만 안 써요.
 *  매니저·강사 → 수강생인데 수강생 항목이 없으면 "프로필 미등록"이 돼서 본인이 다시 채워요(쓴 사진·이름·상태 메시지는 draft로 남겨 채워 둬요). */
export const setUserType = (db: Db, id: string, type: UserType): Db =>
  ({ ...db, users: mapById(db.users, id, (u) => {
    const drop = type === 'STUDENT' && !!u.profile && !hasStudentFields(u.profile)
    return { ...u, type, approval: 'approved' as const, profile: drop ? undefined : u.profile, ...(drop ? { draft: u.profile } : {}) }
  }) })

/** 역할 바꾸기. 관리자가 0명이 되는 변경은 막아요. */
export function setUserRole(db: Db, id: string, role: Role): Db {
  if (role === 'MEMBER' && db.users.filter((u) => u.isAdmin).length <= 1 && db.users.find((u) => u.id === id)?.isAdmin) return db
  return { ...db, users: mapById(db.users, id, (u) => ({ ...u, role, isAdmin: role === 'ADMIN' })) }
}
