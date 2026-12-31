import type { Comment, Db, Job, News, Post, User, UserType } from '../mock'
import { deadlineOf } from '../lib/time'

// 화면이 데이터를 읽는 방법을 한곳에 모았어요.

/** pending: 강사·매니저 가입 승인 대기(또는 거절 뒤 다시 고르기 전). 비로그인과 같은 범위 + 내 프로필 저장만 돼요 */
export type DemoState = 'guest' | 'pending' | 'noprofile' | 'member' | 'admin'

export function stateOf(user: User | undefined): DemoState {
  if (!user) return 'guest'
  if (user.approval === 'pending' || user.approval === 'rejected') return 'pending'
  if (!user.profile) return 'noprofile'
  return user.isAdmin ? 'admin' : 'member'
}

export const userById = (db: Db, id: string) => db.users.find((u) => u.id === id)
export const memberName = (u?: User) => u?.profile?.name ?? u?.draft?.name ?? u?.realName
export const displayName = (u?: User) => u ? memberName(u) ?? '프로필 등록 전' : '탈퇴한 회원'
/** 회원 유형(프로필 등록 전이거나 옛 데이터면 수강생으로 봐요) */
export const typeOf = (u?: User): UserType => u?.type ?? 'STUDENT'
/** 관리자 화면 가입 승인 목록: 승인 대기인 사람, 신청 오래된 순 */
export const pendingUsers = (db: Db): User[] =>
  db.users.filter((u) => u.approval === 'pending').sort((a, b) => (a.requestedAt ?? '').localeCompare(b.requestedAt ?? ''))
/** 가입 동의를 마친 지 7일이 안 된 회원, 최신순. 관리자 첫 화면(SECURITY-REVIEW M1: 모르는 사람을 빨리 찾아 정지) */
export function recentSignups(db: Db): User[] {
  const since = Date.now() - 7 * 86_400_000
  const at = (u: User) => Date.parse(u.consentedAt ?? '')
  return db.users.filter((u) => at(u) >= since).sort((a, b) => at(b) - at(a))
}
/** 관리자 화면의 회원 상태 */
export const memberStatusName = (u: User) =>
  u.status !== 'active' ? '정지' : u.approval === 'pending' ? '승인 대기' : u.approval === 'rejected' ? '거절' : '이용 중'
/** 강사·매니저로 신청했는데 관리자가 [수강생으로 바꿔 승인]해서, 아직 수강생 프로필을 채우지 않은 사람 */
export const isConvertedToStudent = (u?: User) =>
  !!u && u.approval !== 'pending' && u.approval !== 'rejected' && typeOf(u) === 'STUDENT' && !!u.requestedType && u.requestedType !== 'STUDENT' && !u.profile

/** 관리자 모드로 쓴 글·댓글에 보이는 이름 */
export const ADMIN_NAME = '관리자'
/** 정지된 회원(또는 목록에 없는 회원)의 글·댓글 작성자 이름(2.6절 변경 상자 10번 ⑥). 기본 아바타, 카드 창 없음 */
export const UNKNOWN_NAME = '알 수 없는 회원'
/** 글·댓글 작성자: 이용 중인 회원만 돌려줘요. 정지됐거나 탈퇴했거나 목록에 없으면 undefined(카드 창을 열지 않아요) */
export const authorOf = (db: Db, authorId: string): User | undefined => {
  const u = authorId ? userById(db, authorId) : undefined
  return u && u.status === 'active' ? u : undefined
}
/** 작성자 이름(관리자 모드 글이 아닐 때): 탈퇴(작성자 없음)는 "탈퇴한 회원", 정지·알 수 없음은 "알 수 없는 회원" */
export const authorLabel = (db: Db, authorId: string) => {
  const u = authorOf(db, authorId)
  return u ? displayName(u) : authorId ? UNKNOWN_NAME : displayName(undefined)
}
/** 익명 글·댓글에 보이는 이름(AHA-76) */
export const ANON_NAME = '익명'
/** 익명으로 보여야 하면 그 이름("익명" 또는 "익1"), 아니면 undefined. 댓글은 anonNo, 글은 anonymous로 정해요 */
export const anonName = (item: { anonymous?: boolean; anonNo?: number; asAdmin?: boolean }): string | undefined => {
  if (item.asAdmin) return undefined
  if (item.anonNo !== undefined) return item.anonNo > 0 ? `익${item.anonNo}` : ANON_NAME
  return item.anonymous ? ANON_NAME : undefined
}
/** 글·댓글 작성자 이름: 관리자 모드로 썼으면 "관리자", 익명이면 "익명"·"익n", 아니면 쓴 사람 이름 */
export const authorName = (db: Db, item: { authorId: string; asAdmin?: boolean; anonymous?: boolean; anonNo?: number }) =>
  item.asAdmin ? ADMIN_NAME : anonName(item) ?? authorLabel(db, item.authorId)
/** 수정 권한: 내 이름으로 쓴 글은 쓴 사람만, 관리자 모드로 쓴 글·댓글은 관리자 누구나 */
export const canEdit = (me: User | undefined, item: { authorId: string; asAdmin?: boolean }) =>
  !!me && (item.asAdmin ? me.isAdmin : me.id === item.authorId)

/** 최신순, 삭제 제외 */
export const visiblePosts = (db: Db): Post[] =>
  db.posts.filter((p) => !p.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt))

/** 게시판 목록: 고정 공지는 1쪽 맨 위(최신순), 나머지는 그 아래 최신순(중복 없음). 검색 중에는 고정 없이 결과만 최신순 */
export function boardList(db: Db, cat: Post['category'] | null, term: string): { pinned: Post[]; normal: Post[] } {
  const searching = term.length >= 2
  const all = visiblePosts(db).filter((p) => (!cat || p.category === cat) && (!searching || p.title.includes(term)))
  return searching ? { pinned: [], normal: all } : { pinned: all.filter((p) => p.pinned), normal: all.filter((p) => !p.pinned) }
}

/** 목록 번호: 오래된 글이 1번 */
export function postNumbers(db: Db): Record<string, number> {
  const asc = [...visiblePosts(db)].reverse()
  return Object.fromEntries(asc.map((p, i) => [p.id, i + 1]))
}

export const heartsOf = (db: Db, key: string) => db.hearts[key] ?? []

/** BOARD-07: 보이는 댓글 + 대댓글 수(삭제 제외) */
export const commentCount = (db: Db, postId: string) => db.comments.filter((c) => c.postId === postId && !c.deletedAt).length

export interface Thread { comment: Comment; replies: Comment[] }

/** BOARD-08: 대댓글이 남은 삭제 댓글만 자리를 남겨요 */
export function threadsOf(db: Db, postId: string): Thread[] {
  const all = db.comments.filter((c) => c.postId === postId).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return all
    .filter((c) => !c.parentId)
    .map((c) => ({ comment: c, replies: all.filter((r) => r.parentId === c.id && !r.deletedAt) }))
    .filter((t) => !t.comment.deletedAt || t.replies.length > 0)
}

export const isScrapped = (db: Db, userId: string | undefined, type: 'post' | 'job' | 'news', id: string) =>
  !!userId && db.scraps.some((s) => s.userId === userId && s.type === type && s.targetId === id)

/** 수강생 목록: 유형이 수강생이고 프로필을 등록한 활성 회원(관리자 역할이어도 수강생이면 나와요). 매니저·강사는 안 나와요. 프로필 등록 최신순, 나는 맨 앞 */
export function memberList(db: Db, meId?: string): User[] {
  const list = db.users.filter((u) => u.profile && typeOf(u) === 'STUDENT' && u.status === 'active' && (u.approval ?? 'approved') === 'approved')
    .sort((a, b) => b.profile!.registeredAt.localeCompare(a.profile!.registeredAt))
  const me = list.find((u) => u.id === meId)
  return me ? [me, ...list.filter((u) => u !== me)] : list
}

const dayMs = 86_400_000
const isLive = (j: Job) => !j.hidden && !j.deletedAt

/** 채용공고 정렬 기준: 마감 임박순(기본) 또는 최신 업로드순. 사용자·관리자 화면에서 같이 써요(AHA-23) */
export type JobSortMode = 'deadline' | 'latest'

/** JOB-01 정렬: 마감 안 된 것(핀테크 먼저 → 최근 등록) → 마감(최신 마감일 순). 마감 30일 지난 건 빼요 */
export function jobList(db: Db, sort: JobSortMode = 'deadline') {
  const live = db.jobs.filter(isLive).map((j) => ({ job: j, dl: deadlineOf(j.deadline, j.recruitClosed) }))
  const byLatest = (a: typeof live[number], b: typeof live[number]) => b.job.postedAt.localeCompare(a.job.postedAt)
  const open = live.filter((x) => !x.dl.closed)
    // 마감 임박순(상시 채용은 맨 뒤), 같은 날이면 최근 올라온 공고 먼저. 최신 업로드순은 올라온 순서만 봐요
    .sort(sort === 'latest' ? byLatest : (a, b) => a.dl.days - b.dl.days || byLatest(a, b))
  const closed = live.filter((x) => x.dl.closed && (!x.job.deadline || Date.now() - new Date(x.job.deadline).getTime() < 30 * dayMs))
    .sort(sort === 'latest' ? byLatest : (a, b) => (b.job.deadline ?? '').localeCompare(a.job.deadline ?? ''))
  return { open, closed }
}

/** HOME-01: 마감 안 된 것 중 D-7 안 먼저(개수는 카드 높이에 따라 화면이 잘라요) */
export function homeJobs(db: Db) {
  const { open } = jobList(db)
  const soon = open.filter((x) => x.dl.days <= 7).sort((a, b) => a.dl.days - b.dl.days)
  return [...soon, ...open.filter((x) => x.dl.days > 7)]
}

const liveNews = (db: Db) => db.news.filter((n) => !n.hidden && !n.deletedAt).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))

export type NewsFilter = { q?: string; outlet?: string }

/** 전체 탭은 모든 소식을 발행일 최신순으로, 분류 탭은 그 분류만 보여요. 검색어(두 글자부터, 제목·매체·요약)와 매체(뉴스레터) 이름으로 더 걸러요 */
export function newsList(db: Db, category: string | null, filter: NewsFilter = {}): News[] {
  const all = liveNews(db)
  const byCategory = category === 'fintech' || category === 'pm' || category === 'dev' || category === 'ai' ? all.filter((n) => n.category === category) : all
  const term = (filter.q ?? '').trim().toLowerCase()
  const q = term.length >= 2 ? term : ''
  return byCategory.filter((n) =>
    (!filter.outlet || n.outlet === filter.outlet) &&
    (!q || [n.title, n.outlet, n.summary ?? ''].some((t) => t.toLowerCase().includes(q))))
}

/** 매체(뉴스레터) 필터에 보여 줄 이름들: 지금 보이는 소식의 매체를 한글 먼저 가나다순으로 */
export function newsOutlets(db: Db): string[] {
  return [...new Set(liveNews(db).map((n) => n.outlet))].sort((a, b) => a.localeCompare(b, 'ko'))
}

/** HOME-01: 핀테크 2 · PM 1 · 개발 1, 그 아래는 남은 글을 최신순으로(개수는 화면이 잘라요) */
export function homeNews(db: Db): News[] {
  const all = liveNews(db)
  const want: [News['category'], number][] = [['fintech', 2], ['pm', 1], ['dev', 1]]
  const picked = want.flatMap(([c, n]) => all.filter((x) => x.category === c).slice(0, n))
  const rest = all.filter((x) => !picked.includes(x))
  return [...picked, ...rest]
}

export const failedSources = (db: Db) => db.sources.filter((s) => s.status === 'fail')
