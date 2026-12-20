import type { Db, User } from '../mock'
import { authorName, displayName } from '../store/selectors'
import { deadlineOf, todayYmd } from './time'

// 알림센터: 알림은 저장하지 않고 지금 데이터(글·댓글·스크랩·공고 마감일)에서 계산해요.
// 읽음 표시만 공용 데이터와 따로 localStorage에 둬요(공용 데이터 구조를 안 바꾸려고).

export type NotifFilter = 'all' | 'comment' | 'deadline'

export interface Notif {
  id: string
  kind: 'comment' | 'reply' | 'deadline'
  at: string
  who: string // 굵게 보여 줄 이름(사람 또는 회사)
  lead: string // 이름 바로 뒤에 이어 붙는 문장
  snippet: string // 댓글 내용 또는 공고 제목
  context: string // 어느 글에 달렸는지(댓글) 또는 안내(마감)
  to: string // 눌렀을 때 갈 주소(해시 뒤 경로)
  commentId?: string
  deadline?: string // 마감일(마감 알림)
  days?: number // 마감까지 남은 날
}

/** 마감 알림은 마감 3일 전부터 보여요. 알림 단계는 3일 전 · 1일 전 · 오늘 마감 세 번이고, 단계가 바뀌면 새 알림이 떠요. */
export const DEADLINE_WINDOW = 3
const stageOf = (days: number) => (days <= 0 ? 0 : days <= 1 ? 1 : DEADLINE_WINDOW)

function deadlineLead(days: number) {
  if (days <= 0) return ' 공고가 오늘 마감돼요'
  if (days === 1) return ' 공고가 내일 마감돼요'
  return ` 공고가 ${days}일 뒤 마감돼요`
}

export function computeNotifications(db: Db, me: User): Notif[] {
  const name = displayName(me)
  const commentById = new Map(db.comments.map((c) => [c.id, c]))
  const out: Notif[] = []

  // 내가 답글을 단 묶음(원댓글 id → 내 첫 답글 시각). 삭제한 답글은 참여로 보지 않아요.
  const joinedAt = new Map<string, number>()
  for (const c of db.comments) {
    if (c.deletedAt || c.authorId !== me.id || !c.parentId) continue
    joinedAt.set(c.parentId, Math.min(joinedAt.get(c.parentId) ?? Infinity, Date.parse(c.createdAt)))
  }

  // ① 내 글에 달린 댓글 · 내 댓글에 달린 답글(내 이름을 @로 부른 답글 포함) · 내가 참여한 묶음의 새 답글
  for (const c of db.comments) {
    if (c.deletedAt || c.authorId === me.id) continue
    const post = db.posts.find((p) => p.id === c.postId)
    if (!post || post.deletedAt) continue
    const parent = c.parentId ? commentById.get(c.parentId) : undefined
    const toMyComment = !!parent && !parent.deletedAt && parent.authorId === me.id
    const mentionsMe = !!c.parentId && c.body.startsWith(`@${name}`)
    const isReply = toMyComment || mentionsMe
    const onMyPost = post.authorId === me.id
    const inMyThread = !!c.parentId && Date.parse(c.createdAt) > (joinedAt.get(c.parentId) ?? Infinity)
    if (!isReply && !onMyPost && !inMyThread) continue
    out.push({
      id: `comment:${c.id}`,
      kind: isReply || !onMyPost ? 'reply' : 'comment',
      at: c.createdAt,
      who: authorName(db, c),
      lead: isReply ? '님이 내 댓글에 답글을 남겼어요' : onMyPost ? '님이 내 글에 댓글을 남겼어요' : '님이 내가 참여한 대화에 답글을 남겼어요',
      snippet: c.body.trim(),
      context: post.title,
      to: `/board/${post.id}?c=${c.id}`,
      commentId: c.id,
    })
  }

  // ② 스크랩한 채용 공고 마감
  const today = `${todayYmd()}T00:00:00+09:00`
  for (const s of db.scraps) {
    if (s.userId !== me.id || s.type !== 'job') continue
    const job = db.jobs.find((j) => j.id === s.targetId)
    if (!job || job.hidden || job.deletedAt || !job.deadline) continue
    const d = deadlineOf(job.deadline, job.recruitClosed)
    if (d.closed || d.days > DEADLINE_WINDOW) continue
    out.push({
      id: `job:${job.id}:${stageOf(d.days)}`,
      kind: 'deadline',
      at: today,
      who: job.company,
      lead: deadlineLead(d.days),
      snippet: job.title,
      context: '스크랩한 공고',
      to: `/jobs/${job.id}`,
      deadline: job.deadline,
      days: d.days,
    })
  }

  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.days ?? 0) - (b.days ?? 0))
}

export const inFilter = (n: Notif, f: NotifFilter) => f === 'all' || (f === 'deadline' ? n.kind === 'deadline' : n.kind !== 'deadline')

// ── 읽음 표시(사용자별) ──
export const READ_KEY = 'aha-prototype:notif-read'

function loadAll(): Record<string, string[]> {
  try {
    const v = JSON.parse(localStorage.getItem(READ_KEY) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch { return {} }
}

export const loadRead = (userId: string): Set<string> => new Set(loadAll()[userId] ?? [])

export function saveRead(userId: string, ids: Set<string>) {
  try { localStorage.setItem(READ_KEY, JSON.stringify({ ...loadAll(), [userId]: [...ids] })) } catch { /* 저장 공간이 없으면 이번 화면에서만 기억해요 */ }
}

// ── 댓글 위치로 이동 ──
/** 댓글 위치로 스크롤하고 잠깐 강조해요. 댓글이 아직 화면에 없으면 false. */
export function focusComment(id: string): boolean {
  const el = document.getElementById(`comment-${id}`)
  if (!el) return false
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' })
  el.classList.remove('notif-focus')
  void el.offsetWidth // 같은 댓글을 다시 눌러도 강조가 다시 시작되게
  el.classList.add('notif-focus')
  window.setTimeout(() => el.classList.remove('notif-focus'), 2600)
  return true
}
