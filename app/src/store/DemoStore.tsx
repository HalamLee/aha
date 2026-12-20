import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ADMIN_ID, createSeed, ME_ID, NEWBIE_ID, PENDING_ID, type Db, type Job, type News, type Role, type User } from '../mock'
import { isHtmlBody } from '../lib/richtext'
import { ApiError } from '../live/api'
import { makeAvatar } from '../mock/avatars'
import { loadRead, saveRead } from '../lib/notifications'
import * as A from './actions'
import { SIGNUP_KEY, StoreCtx } from './context'
import { stateOf, type DemoState } from './selectors'
import type { Actions, DemoActions, Store } from './types'

// 데이터는 이 브라우저의 localStorage에만 저장해요. "데모 초기화"로 처음 상태로 돌아가요.

const KEY = 'aha-prototype:v1'

interface Saved { db: Db; userId: string | null; upgrades?: string[] }

/** 예전 브라우저에 저장된 데모 데이터를 지금 모양으로 맞춰 줘요(서식 있는 데모 글, 관리자 계정 1개로 합치기).
 *  직접 쓰거나 고친 글(수정 표시가 있거나 HTML인 글)은 건드리지 않아요. */
const OLD_STAFF = ['s02', 's03']
/** 옛 도메인 코드 → 산업 단위 14개 코드 */
const DOMAIN_MAP: Record<string, string> = {
  bank: 'finance', securities: 'finance', insurance: 'finance', card_payment: 'finance',
  simple_pay: 'fintech', lending: 'fintech', crypto: 'fintech', it_platform: 'ai_saas', it_solution: 'ai_saas', education: 'edutech', media: 'content',
}
const mapDomains = (codes: string[]) => [...new Set(codes.map((c) => DOMAIN_MAP[c] ?? c))]
/** 옛 채용·소식의 source(노션·직접 등록)를 platform으로 바꿔요. 더미 글은 새 더미의 플랫폼·원문을 쓰고, 직접 쓴 글은 '기타'로 둬요. */
type OldFeed = { source?: string; platform?: string; content?: string }
function upgradeJob(j: Job & OldFeed, s?: Job): Job {
  const { source: _source, ...rest } = j
  if (rest.platform) return { ...rest, content: rest.content ?? '' } as Job
  return { ...rest, platform: s?.platform ?? 'etc', ...(s?.platformEtc ? { platformEtc: s.platformEtc } : s ? {} : { platformEtc: '직접 등록' }), content: s?.content ?? '' }
}
function upgradeNews(n: News & OldFeed, s?: News): News {
  const { source, ...rest } = n
  if (rest.platform) return { ...rest, content: rest.content ?? '' } as News
  const platform = s?.platform ?? (source === 'geeknews' ? 'geeknews' : source === 'manual' ? 'etc' : 'email')
  return { ...rest, platform, ...(s?.platformEtc ? { platformEtc: s.platformEtc } : source === 'manual' && !s ? { platformEtc: '직접 등록' } : {}), content: s?.content ?? '' }
}
function upgradeDemoData(saved: Saved): Saved {
  const seed = createSeed()
  const upgrades = saved.upgrades ?? []
  // 'admin-mode': 관리자 모드(asAdmin·공지)와 관리자 계정이 가상 이름의 수강생으로 바뀐 것. 한 번만 해요.
  const adminDone = upgrades.includes('admin-mode')
  // 'user-type': 회원 유형(수강생·매니저·강사)과 더미 매니저·강사. 한 번만 해요.
  const typeDone = upgrades.includes('user-type')
  // 'approval': 가입 승인(강사·매니저 이메일 목록은 없어짐). 모든 회원을 승인됨으로 채우고 승인 대기 강사 더미를 넣어요. 한 번만 해요.
  const approvalDone = upgrades.includes('approval')
  const toAdmin = (id: string) => (OLD_STAFF.includes(id) ? 's01' : id)
  const users: User[] = saved.db.users.filter((u) => !OLD_STAFF.includes(u.id)).map((u) => {
    const rest = u
    // 역할은 처음에는 예전 isAdmin에서 만들고, 그 뒤에는 저장된 값을 써요. isAdmin은 항상 role과 같아요.
    const role: Role = adminDone && (u.role === 'ADMIN' || u.role === 'MEMBER') ? u.role : u.isAdmin ? 'ADMIN' : 'MEMBER'
    const su = seed.users.find((x) => x.id === u.id)
    let profile = rest.profile
    const sp = su?.profile
    if (sp && profile && profile.updatedAt === sp.updatedAt) profile = sp // 직접 고치지 않은 데모 수강생은 새 더미로 바꿔요
    const staff = !!u.type && u.type !== 'STUDENT' // 매니저·강사 프로필은 수강생 항목이 없어서 그대로 둬요
    if (profile && !staff) {
      const { useGooglePhoto: _g, ...p } = profile as typeof profile & { useGooglePhoto?: boolean }
      const gender = (p.gender as string) === 'none' || !p.gender ? sp?.gender ?? 'f' : p.gender
      // 예전 데모에 빠졌던 거주지만 채워요. 직접 입력한 지역과 다른 수정 내용은 보존해요.
      const region = !p.sido && !p.sigungu && sp?.sido && sp.sigungu ? { sido: sp.sido, sigungu: sp.sigungu } : {}
      profile = { ...p, ...region, gender, photo: p.photo || sp?.photo || makeAvatar(u.id.length + u.joinedAt.length, gender), prevDomains: mapDomains(p.prevDomains ?? []), wantDomains: mapDomains(p.wantDomains ?? []) }
    }
    if (!adminDone && u.id === 's01' && su?.profile && profile) profile = { ...profile, name: su.profile.name, status: su.profile.status }
    // 유형이 없던 프로필 등록 회원은 수강생이에요(프로필 미등록 회원은 등록할 때 정해져요)
    const type = !typeDone && !u.type && profile ? 'STUDENT' as const : u.type
    const approval = approvalDone ? {} : { approval: u.approval ?? 'approved' as const, ...(type && !u.requestedType ? { requestedType: type } : {}) }
    // 직접 쓴 옛 프로필의 필수 지역이 빠졌으면 내용을 보관하고 등록 화면에서 이어 쓰게 해요.
    const needsRegion = (type ?? 'STUDENT') === 'STUDENT' && profile && (!profile.sido || !profile.sigungu)
    return { ...rest, role, isAdmin: role === 'ADMIN', type, ...approval, ...(needsRegion ? { profile: undefined, draft: profile } : { profile }) }
  })
  // 승인 대기 강사 더미가 없으면 넣어요
  if (!approvalDone) for (const su of seed.users) if (su.approval === 'pending' && !users.some((x) => x.id === su.id)) users.push(su)
  // 더미 매니저·강사가 없으면 넣어요(이미 있으면 건드리지 않아요)
  if (!typeDone) for (const su of seed.users) if (su.type && su.type !== 'STUDENT' && !users.some((x) => x.id === su.id)) users.push(su)
  const savedPostIds = new Set(saved.db.posts.map((p) => p.id))
  const posts = saved.db.posts.map((p) => {
    const s = seed.posts.find((x) => x.id === p.id)
    const stale = !isHtmlBody(p.body) && s && isHtmlBody(s.body)
    const oldWords = /운영진|운영 매니저/.test(p.body)
    const body = s && !p.updatedAt && p.body !== s.body && (stale || oldWords) ? s.body : p.body
    // 관리자 모드로 쓴 더미 글(공지)은 한 번만 옮겨요. 직접 고친 글은 그대로 둬요.
    const toNotice = !adminDone && !!s?.asAdmin && !p.updatedAt
    return { ...p, authorId: toAdmin(p.authorId), body, ...(toNotice ? { asAdmin: true, category: s.category } : {}) }
  })
  // 나중에 더한 더미 글은 이미 열어 본 브라우저에도 넣어 줘요
  for (const s of seed.posts) if (!posts.some((p) => p.id === s.id)) posts.push(s)
  // 멘션 기능이 없어서 예전 더미 답글의 @이름을 걷어 내요
  const comments = saved.db.comments.map((c) => ({
    ...c, authorId: toAdmin(c.authorId), body: c.id === 'c52' ? c.body.replace(/^@송유진 /, '') : c.body,
    ...(!adminDone && !c.updatedAt && seed.comments.find((x) => x.id === c.id)?.asAdmin ? { asAdmin: true } : {}),
  }))
  // 더미 매니저·강사가 쓴 댓글도 한 번만 넣어요
  const newComments: string[] = []
  if (!typeDone) for (const c of seed.comments) if (!comments.some((x) => x.id === c.id)) { comments.push(c); newComments.push(c.id) }
  // 알림 데모용 댓글·스크랩은 한 번만 넣어요(나중에 스크랩을 해제해도 다시 생기지 않게)
  let scraps = saved.db.scraps
  if (!upgrades.includes('notif-seed')) {
    for (const c of seed.comments) if (!comments.some((x) => x.id === c.id)) comments.push(c)
    const add = seed.scraps.filter((x) => x.type === 'job' && !scraps.some((y) => y.userId === x.userId && y.type === x.type && y.targetId === x.targetId))
    scraps = [...scraps, ...add]
    upgrades.push('notif-seed')
  }
  const hearts: Record<string, string[]> = Object.fromEntries(Object.entries(saved.db.hearts).map(([k, v]) => [k, [...new Set(v.map(toAdmin))]]))
  // 새로 들어온 더미 글·댓글의 좋아요도 같이 넣어요
  if (!typeDone) {
    const fresh = [...seed.posts.filter((p) => !savedPostIds.has(p.id)).map((p) => `post:${p.id}`), ...newComments.map((id) => `comment:${id}`)]
    for (const k of fresh) if (!(k in hearts) && seed.hearts[k]) hearts[k] = seed.hearts[k]
  }
  // 은행·증권·보험·카드 더미 공고는 '금융'으로 옮겼어요(이미 열어 본 브라우저도 맞춰요)
  const jobs = saved.db.jobs.map((j) => {
    const domain = DOMAIN_MAP[j.domain] ?? j.domain
    const s = seed.jobs.find((x) => x.id === j.id)
    return upgradeJob({ ...j, domain: s?.domain === 'finance' && domain === 'fintech' ? 'finance' : domain }, s)
  })
  const news = saved.db.news.map((n) => upgradeNews(n, seed.news.find((x) => x.id === n.id)))
  // 자동으로 들어오는 출처는 GeekNews 피드뿐이에요(옛 노션 출처는 지워요)
  const sources = saved.db.sources.filter((s) => s.key === 'geeknews')
  if (!adminDone) upgrades.push('admin-mode')
  if (!typeDone) upgrades.push('user-type')
  if (!approvalDone) upgrades.push('approval')
  // 강사·매니저 이메일 목록은 없어졌어요(옛 데이터의 staffEmails는 버려요)
  const { staffEmails: _staffEmails, ...db } = saved.db as Db & { staffEmails?: unknown }
  return { ...saved, upgrades, db: { ...db, users, posts, comments, hearts, jobs, news, scraps, sources: sources.length ? sources : seed.sources } }
}

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return upgradeDemoData(JSON.parse(raw) as Saved)
  } catch { /* 저장된 값이 깨졌으면 처음부터 */ }
  return { db: createSeed(), userId: ME_ID }
}

export function DemoStoreProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved>(load)
  const userId = saved.userId
  const [notifRead, setNotifRead] = useState<Set<string>>(() => loadRead(userId ?? ''))

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(saved)) }, [saved])
  useEffect(() => { setNotifRead(loadRead(userId ?? '')) }, [userId])

  // 데모 동작은 지금의 순수 함수(actions.ts) + setSaved예요. 내 ID는 저장된 상태에서 읽어요.
  const edit = useCallback((fn: (db: Db, me: string) => Db) => setSaved((s) => (s.userId ? { ...s, db: fn(s.db, s.userId) } : s)), [])
  const editDb = useCallback((fn: (db: Db) => Db) => setSaved((s) => ({ ...s, db: fn(s.db) })), [])
  const done = Promise.resolve()
  // 중복 링크 검사처럼 저장 전에 지금 데이터를 봐야 하는 동작용
  const dbRef = useRef(saved.db)
  dbRef.current = saved.db
  /** 서버처럼 같은 원문 링크면 409 duplicate_url(겹친 글 ID와 함께)로 거절해요 */
  const noDuplicate = (list: { id: string; url: string }[], url: string, id?: string) => {
    const found = A.duplicateOf(list, url, id)
    return found ? Promise.reject(new ApiError('duplicate_url', 409, 'url', found)) : undefined
  }

  const act = useMemo<Actions>(() => ({
    signIn: () => done, // 데모 로그인은 demo.loginAsNewcomer·loginAs가 해요
    signOut: () => { sessionStorage.removeItem(SIGNUP_KEY); setSaved((s) => ({ ...s, userId: null })); return done },
    withdraw: () => { const id = userId; if (id) setSaved((s) => ({ ...s, userId: null, db: { ...s.db, users: s.db.users.filter((u) => u.id !== id), posts: s.db.posts.map((p) => p.authorId === id ? { ...p, authorId: '' } : p), comments: s.db.comments.map((c) => c.authorId === id ? { ...c, authorId: '' } : c), hearts: Object.fromEntries(Object.entries(s.db.hearts).map(([key, ids]) => [key, ids.filter((userId) => userId !== id)]).filter(([, ids]) => ids.length)), scraps: s.db.scraps.filter((x) => x.userId !== id) } })); return done },
    // 동의 전에는 로그인되지 않은 상태라서, 가입 동의 화면에서는 NEWBIE_ID로 동의하고 로그인해요.
    consent: (type, name) => { setSaved((s) => { const id = s.userId ?? NEWBIE_ID; return { ...s, db: A.consent(s.db, id, type, name), userId: id } }); return done },
    chooseType: (type) => { edit((d, me) => A.chooseType(d, me, type)); return done },
    saveProfile: (p) => { edit((d, me) => A.saveProfile(d, me, p)); return done },
    createPost: (i) => {
      const id = A.uid('p')
      const { asAdmin, ...input } = i
      edit((d, me) => A.createPost(d, me, input, id, !!asAdmin))
      return Promise.resolve(id)
    },
    updatePost: (id, i) => { editDb((d) => A.updatePost(d, id, i)); return done },
    deletePost: (id, by) => { editDb((d) => A.deletePost(d, id, by)); return done },
    setPinned: (id, on) => { editDb((d) => A.setPinned(d, id, on)); return done },
    viewPost: (id) => edit((d, me) => A.viewPost(d, id, me)),
    addComment: (postId, body, parentId, asAdmin) => { edit((d, me) => A.addComment(d, postId, me, body, parentId, !!asAdmin)); return done },
    editComment: (id, body) => { editDb((d) => A.editComment(d, id, body)); return done },
    deleteComment: (id, by) => { editDb((d) => A.deleteComment(d, id, by)); return done },
    setHeart: (key, on) => { edit((d, me) => ((d.hearts[key] ?? []).includes(me) === on ? d : A.toggleHeart(d, key, me))); return done },
    setScrap: (type, id, on) => { edit((d, me) => (d.scraps.some((x) => x.userId === me && x.type === type && x.targetId === id) === on ? d : A.toggleScrap(d, me, type, id)[0])); return done },
    loadJob: async () => true, // 데모 더미에는 본문이 이미 있어요
    loadNews: async () => true,
    saveJob: (i, id) => {
      // 서버처럼 대표·추가 링크를 모든 공고의 대표·추가 링크와 견줘요. 고칠 때 links를 빼면 지금 링크를 그대로 둬요
      const links = i.links ?? (id ? dbRef.current.jobs.find((j) => j.id === id)?.links : undefined)
      const found = A.jobDuplicateOf(dbRef.current.jobs, { url: i.url, links }, id)
      if (found) return Promise.reject(new ApiError('duplicate_url', 409, found.field, found.id))
      editDb((d) => A.saveJob(d, i, id))
      return done
    },
    deleteJob: (id) => { editDb((d) => A.deleteJob(d, id)); return done },
    setJobHidden: (id, h) => { editDb((d) => A.setJobHidden(d, id, h)); return done },
    saveNews: (i, id) => noDuplicate(dbRef.current.news, i.url, id) ?? (editDb((d) => A.saveNews(d, i, id)), done),
    deleteNews: (id) => { editDb((d) => A.deleteNews(d, id)); return done },
    setNewsHidden: (id, h) => { editDb((d) => A.setNewsHidden(d, id, h)); return done },
    updateUser: (id, c) => {
      editDb((d) => {
        let db = d
        if (c.status) db = A.setUserStatus(db, id, c.status)
        // 서버와 같아요: 회원 구분은 프로필을 등록한 회원만 바꿔요
        if (c.type && db.users.find((u) => u.id === id)?.profile) db = A.setUserType(db, id, c.type)
        if (c.role) db = A.setUserRole(db, id, c.role)
        return db
      })
      return done
    },
      deleteUser: (id) => { editDb((d) => ({ ...d, users: d.users.filter((u) => u.id !== id), posts: d.posts.map((p) => p.authorId === id ? { ...p, authorId: '' } : p), comments: d.comments.map((c) => c.authorId === id ? { ...c, authorId: '' } : c), hearts: Object.fromEntries(Object.entries(d.hearts).map(([key, ids]) => [key, ids.filter((userId) => userId !== id)]).filter(([, ids]) => ids.length)), scraps: d.scraps.filter((s) => s.userId !== id) })); return done },
    decideApproval: (id, decision) => { editDb((d) => A.decideApproval(d, id, decision)); return done },
    markRead: (keys) => {
      setNotifRead((prev) => { const next = new Set(prev); keys.forEach((k) => next.add(k)); saveRead(userId ?? '', next); return next })
    },
  }), [edit, editDb, userId]) // eslint-disable-line react-hooks/exhaustive-deps

  const demo = useMemo<DemoActions>(() => ({
    setDemo: (st: DemoState) => {
      sessionStorage.removeItem('aha:strip-closed')
      sessionStorage.removeItem(SIGNUP_KEY) // 가입 동의 중이던 데모도 다른 상태로 바꾸면 빠져나와요
      setSaved((s) => {
        if (st === 'guest') return { ...s, userId: null }
        if (st === 'noprofile') return { db: A.resetNewbie(s.db, NEWBIE_ID), userId: NEWBIE_ID }
        if (st === 'pending') return { db: A.resetPending(s.db, PENDING_ID), userId: PENDING_ID }
        return { ...s, userId: st === 'admin' ? ADMIN_ID : ME_ID }
      })
    },
    loginAs: (id) => setSaved((s) => ({ ...s, userId: id })),
    // 가짜 구글 로그인: 처음 온 사람(동의·프로필 전)을 준비만 해 둬요. 동의하기 전에는 로그인되지 않은 상태(userId null)로 두고,
    // 가입 동의 화면이 NEWBIE_ID로 로그인시켜요(Signup).
    loginAsNewcomer: () => {
      sessionStorage.setItem(SIGNUP_KEY, '1')
      setSaved((s) => ({ ...s, db: { ...s.db, users: s.db.users.map((u) => (u.id === NEWBIE_ID ? { ...u, realName: undefined, profile: undefined, draft: undefined, consentedAt: undefined, type: undefined, approval: undefined, requestedType: undefined, requestedAt: undefined } : u)) }, userId: null }))
    },
    resetAll: () => {
      sessionStorage.clear()
      setSaved({ db: createSeed(), userId: ME_ID, upgrades: ['notif-seed', 'admin-mode', 'user-type', 'approval'] })
    },
    collectNow: () => setSaved((s) => ({ ...s, db: A.collectNow(s.db) })),
  }), [])

  const value = useMemo<Store>(() => {
    const me = saved.userId ? saved.db.users.find((u) => u.id === saved.userId) : undefined
    return { db: saved.db, me, state: stateOf(me), mode: 'demo', status: 'ready', act, notifRead, demo }
  }, [saved, act, notifRead, demo])

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
}
