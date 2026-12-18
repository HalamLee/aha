import type { Category, Comment, Db, Job, News, Post, Profile, Role, Scrap, StaffType, UserType } from '../mock'
import { nowIso } from '../lib/time'
import { staffTypeOf } from './selectors'

// 데이터를 바꾸는 순수 함수들이에요. 항상 새 객체를 돌려줘요(원본은 그대로).
// 실제 서비스에서는 이 자리가 서버 API 호출로 바뀌어요.

export const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const mapById = <T extends { id: string }>(list: T[], id: string, fn: (x: T) => T) => list.map((x) => (x.id === id ? fn(x) : x))

/** 프로필 저장. 처음 등록할 때 유형이 정해져요: 관리자가 미리 등록한 이메일이면 그 유형, 아니면 수강생.
 *  매니저·강사는 사진·이름·상태 메시지만 넘겨요(이전에 있던 수강생 항목은 지우지 않고 화면에서만 안 써요). */
export function saveProfile(db: Db, userId: string, profile: Omit<Profile, 'registeredAt' | 'updatedAt'>): Db {
  const now = nowIso()
  return {
    ...db,
    users: mapById(db.users, userId, (u) => ({
      ...u,
      type: u.type ?? staffTypeOf(db, u.email) ?? 'STUDENT',
      profile: { ...u.profile, ...profile, registeredAt: u.profile?.registeredAt ?? now, updatedAt: now },
    })),
  }
}

export const consent = (db: Db, userId: string): Db => ({ ...db, users: mapById(db.users, userId, (u) => ({ ...u, consentedAt: nowIso() })) })

export const resetNewbie = (db: Db, userId: string): Db =>
  ({ ...db, users: mapById(db.users, userId, (u) => ({ ...u, profile: undefined, type: undefined, consentedAt: u.consentedAt ?? nowIso() })) })

type PostInput = { category: Category; title: string; body: string; pinned?: boolean }
/** 고정은 공지(관리자 모드 글)만 할 수 있어요 */
export function createPost(db: Db, authorId: string, input: PostInput, id: string, asAdmin = false): Db {
  const { pinned, ...rest } = input
  const post: Post = { id, authorId, ...rest, views: 0, viewedBy: [], createdAt: nowIso(), ...(asAdmin ? { asAdmin: true } : {}), ...(asAdmin && pinned ? { pinned: true } : {}) }
  return { ...db, posts: [...db.posts, post] }
}

export const updatePost = (db: Db, id: string, input: PostInput): Db =>
  ({ ...db, posts: mapById(db.posts, id, (p) => {
    const { pinned, ...rest } = input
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
  const c: Comment = { id: uid('c'), postId, authorId, body, createdAt: nowIso(), ...(parentId ? { parentId } : {}), ...(asAdmin ? { asAdmin: true } : {}) }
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

export function toggleScrap(db: Db, userId: string, type: Scrap['type'], targetId: string): [Db, boolean] {
  const has = db.scraps.some((s) => s.userId === userId && s.type === type && s.targetId === targetId)
  const scraps = has
    ? db.scraps.filter((s) => !(s.userId === userId && s.type === type && s.targetId === targetId))
    : [{ userId, type, targetId, at: nowIso() }, ...db.scraps]
  return [{ ...db, scraps }, !has]
}

export const setJobHidden = (db: Db, id: string, hidden: boolean): Db => ({ ...db, jobs: mapById(db.jobs, id, (j) => ({ ...j, hidden })) })
export const setNewsHidden = (db: Db, id: string, hidden: boolean): Db => ({ ...db, news: mapById(db.news, id, (n) => ({ ...n, hidden })) })

export type JobInput = Pick<Job, 'platform' | 'platformEtc' | 'company' | 'title' | 'url' | 'role' | 'career' | 'location' | 'domain' | 'content' | 'hidden'> & { deadline?: string }
export function saveJob(db: Db, input: JobInput, id?: string): Db {
  if (id) return { ...db, jobs: mapById(db.jobs, id, (j) => ({ ...j, ...input, deadline: input.deadline || undefined })) }
  const now = nowIso()
  const job: Job = { id: uid('j'), ...input, deadline: input.deadline || undefined, postedAt: now, collectedAt: now }
  return { ...db, jobs: [job, ...db.jobs] }
}
export const deleteJob = (db: Db, id: string): Db => ({ ...db, jobs: mapById(db.jobs, id, (j) => ({ ...j, deletedAt: nowIso() })) })

export type NewsInput = Pick<News, 'platform' | 'platformEtc' | 'outlet' | 'title' | 'url' | 'category' | 'publishedAt' | 'content' | 'hidden'> & { summary?: string }
export function saveNews(db: Db, input: NewsInput, id?: string): Db {
  if (id) return { ...db, news: mapById(db.news, id, (n) => ({ ...n, ...input })) }
  const n: News = { id: uid('n'), ...input, collectedAt: nowIso() }
  return { ...db, news: [n, ...db.news] }
}
export const deleteNews = (db: Db, id: string): Db => ({ ...db, news: mapById(db.news, id, (n) => ({ ...n, deletedAt: nowIso() })) })

/** SRC-04 지금 모으기(흉내): GeekNews 피드를 다시 읽어 성공으로 바꿔요 */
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

/** 유형 바꾸기. 수강생 → 매니저·강사는 수강생 항목을 지우지 않고 화면에서만 안 써요.
 *  매니저·강사 → 수강생인데 수강생 항목이 없으면 "프로필 미등록"이 돼서 본인이 다시 채워요. */
export const setUserType = (db: Db, id: string, type: UserType): Db =>
  ({ ...db, users: mapById(db.users, id, (u) => ({ ...u, type, profile: type === 'STUDENT' && u.profile && !hasStudentFields(u.profile) ? undefined : u.profile })) })

/** 역할 바꾸기. 관리자가 0명이 되는 변경은 막아요. */
export function setUserRole(db: Db, id: string, role: Role): Db {
  if (role === 'MEMBER' && db.users.filter((u) => u.isAdmin).length <= 1 && db.users.find((u) => u.id === id)?.isAdmin) return db
  return { ...db, users: mapById(db.users, id, (u) => ({ ...u, role, isAdmin: role === 'ADMIN' })) }
}

// ── 강사·매니저 이메일 (관리자 화면에서만 보여요) ──
const sameEmail = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** 등록하면 그 이메일로 이미 가입한 회원의 유형도 바로 바뀌어요 */
export function setStaffEmail(db: Db, email: string, type: StaffType): Db {
  const e = email.trim()
  const has = db.staffEmails.some((s) => sameEmail(s.email, e))
  const staffEmails = has
    ? db.staffEmails.map((s) => (sameEmail(s.email, e) ? { ...s, type } : s))
    : [{ email: e, type, createdAt: nowIso() }, ...db.staffEmails]
  const member = db.users.find((u) => u.type && sameEmail(u.email, e))
  return member ? setUserType({ ...db, staffEmails }, member.id, type) : { ...db, staffEmails }
}

/** 지워도 이미 가입한 사람의 유형은 그대로예요(바꾸려면 회원 관리에서) */
export const removeStaffEmail = (db: Db, email: string): Db =>
  ({ ...db, staffEmails: db.staffEmails.filter((s) => !sameEmail(s.email, email)) })
