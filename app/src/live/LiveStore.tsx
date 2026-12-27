import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon, LogoMark } from '../components/Icon'
import { identify, track, type AnalyticsMe } from '../lib/analytics'
import { currentHref, navigate, replace } from '../lib/router'
import { useAnalyticsIdentity } from '../lib/useAnalyticsIdentity'
import type { Db, User } from '../mock'
import * as A from '../store/actions'
import { SIGNUP_KEY, StoreCtx } from '../store/context'
import { stateOf, typeOf } from '../store/selectors'
import type { Actions, Store } from '../store/types'
import { api, ApiError, setApiUser } from './api'
import { NEXT_KEY, takeNext } from './next'
import { adapt, heartList, newsBody, profileInput, toJob, toNews, toPost } from './adapter'
import type {
  BootstrapResponse, JobResponse, LiveProfile, NewsResponse, PostResponse, SignInError, ViewResponse, HeartResponse,
} from './contract'

// 실제 모드 저장소(LIVE-PLAN 5.1·5.3절). VITE_APP_MODE=live로 빌드할 때만 쓰여요(데모 빌드에는 들어가지 않아요).
// - 처음에 GET /api/bootstrap을 받아 adapter로 Db를 만들어 들고 있어요. 그 전에는 로딩 화면, 실패하면 "연결하지 못했어요".
// - 화면은 act.*를 기다리지 않고(void) 부르는 곳이 많아서, 실패하면 이 저장소가 되돌리고 토스트로 알려요.
// - 좋아요·스크랩·조회수·알림 읽음은 먼저 화면을 바꾸고(낙관적), 나머지도 화면을 먼저 바꾼 뒤 서버 성공 후 bootstrap을 다시 받아 맞춰요.
// - 창이 다시 보일 때와 보이는 동안 60초마다 bootstrap을 다시 받아요(새 글·알림).

/** 가입 동의 때 서버에 남기는 약관 버전(약관 시행일) */
const TERMS_VERSION = '2026-12-21'
const REFRESH_MS = 60_000
const SIGN_IN_ERRORS: SignInError[] = ['access_denied', 'suspended', 'email_not_verified', 'server_error']
/** 가입 동의 전에도 머물 수 있는 화면 */
const BEFORE_CONSENT_PATHS = ['/signup', '/terms', '/privacy']

interface LiveState {
  db: Db
  /** 세션의 회원 ID(동의 전 포함) */
  sessionId: string | null
  needsConsent: boolean
}

/** 로그인에 실패하면 서버가 '/?error=코드'로 보내요. 화면 주소(해시)의 로그인 화면으로 옮겨 안내해요 */
function moveSignInError() {
  const code = new URLSearchParams(window.location.search).get('error')
  if (code === null) return
  const error = SIGN_IN_ERRORS.find((c) => c === code) ?? 'server_error'
  const next = sessionStorage.getItem(NEXT_KEY) ?? '/'
  const query = new URLSearchParams({ error, next })
  if (new URLSearchParams(window.location.search).get('analytics') === 'off') query.set('analytics', 'off')
  window.history.replaceState(null, '', `/login?${query}`)
}

const pathOf = (href: string) => href.split('?')[0] || '/'

/** 구글 로그인 버튼을 누르고 구글로 나간 표시. 돌아와서 이미 가입한 사람이면 login 이벤트를 한 번 보내요(탭을 닫으면 사라져요) */
const LOGIN_FLAG = 'aha:login-click'

/** 이용 통계 식별에 필요한 만큼만 뽑은 내 정보(이름·이메일은 들어 있지 않아요) */
function analyticsMeOf(u: User | undefined): AnalyticsMe | null {
  if (!u) return null
  return {
    id: u.id, role: u.role, type: u.type ?? null, hasProfile: !!u.profile, approval: u.approval,
    profile: u.profile as unknown as LiveProfile | undefined, consentedAt: u.consentedAt ?? null,
  }
}

/** 오류 안내가 뜰 때의 error_type(ANALYTICS 4.1) */
function errorTypeOf(code: string): 'network' | 'server' | 'not_found' | 'forbidden' | null {
  switch (code) {
    case 'network': case 'timeout': return 'network'
    case 'forbidden': return 'forbidden'
    case 'not_found': case 'deleted': return 'not_found'
    case 'server_error': return 'server'
    default: return null
  }
}

interface RunOpt<T> {
  /** 서버를 부르기 전에 화면을 먼저 바꾸는 순수 함수(실패하면 되돌려요) */
  local?: (db: Db, me: string) => Db
  /** 서버가 성공했을 때 응답으로 화면을 맞춰요 */
  done?: (r: T) => void
  /** 성공 뒤 bootstrap 다시 받기: 'background'(기본) · 'wait'(다 받은 뒤 끝남) · 'none' */
  reload?: 'background' | 'wait' | 'none'
}

export function LiveStoreProvider({ children }: { children: ReactNode }) {
  useState(moveSignInError) // 첫 그리기 전에 한 번(라우터가 주소를 읽기 전에)
  const [live, setLive] = useState<LiveState | null>(null)
  const liveRef = useRef<LiveState | null>(null)
  const [status, setStatus] = useState<Store['status']>('loading')
  const [notifRead, setNotifRead] = useState<Set<string>>(() => new Set())
  const readRef = useRef(notifRead)
  const loginPending = useRef(false)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number>(undefined)
  const seq = useRef(0)
  /** 상세에서 받은 원문 본문과 소식 콜아웃. bootstrap에는 본문이 없어서 다시 받아도 지워지지 않게 따로 들고 있어요 */
  const contents = useRef({ job: new Map<string, string>(), news: new Map<string, ReturnType<typeof newsBody>>() })

  // 화면 갱신은 모두 이 두 함수로만 해요(최신 값을 ref에서 바로 읽을 수 있게).
  const commit = useCallback((next: LiveState) => { liveRef.current = next; setLive(next) }, [])
  const editDb = useCallback((fn: (db: Db) => Db) => {
    const l = liveRef.current
    if (l) commit({ ...l, db: fn(l.db) })
  }, [commit])
  const setRead = useCallback((next: Set<string>) => { readRef.current = next; setNotifRead(next) }, [])

  const show = useCallback((msg: string) => {
    window.clearTimeout(toastTimer.current)
    setToast(msg)
    toastTimer.current = window.setTimeout(() => setToast(null), 4000)
  }, [])

  /** bootstrap 다시 받기. 늦게 온 앞 요청의 결과는 버려요 */
  const load = useCallback(async () => {
    const n = ++seq.current
    const res = await api<BootstrapResponse>('GET', '/api/bootstrap')
    if (n !== seq.current) return
    const a = adapt(res)
    const { job, news } = contents.current
    const db: Db = {
      ...a.db,
      jobs: a.db.jobs.map((j) => (job.has(j.id) ? { ...j, content: job.get(j.id)! } : j)),
      news: a.db.news.map((x) => (news.has(x.id) ? { ...x, ...news.get(x.id) } : x)),
    }
    const sameUser = liveRef.current?.sessionId === a.sessionId
    setApiUser(a.sessionId)
    commit({ db, sessionId: a.sessionId, needsConsent: a.needsConsent })
    // 구글에서 돌아온 직후: 이미 가입한 사람이면 login 1번(처음 온 사람은 가입 동의 뒤 sign_up이 대신해요)
    if (sessionStorage.getItem(LOGIN_FLAG)) {
      sessionStorage.removeItem(LOGIN_FLAG)
      const meNow = analyticsMeOf(a.me)
      if (meNow && !a.needsConsent) { identify(meNow); loginPending.current = true } // 화면이 그려진 뒤(아래 효과)에 보내요: 그래야 screen_id가 붙어요
    }
    // 아직 서버에 닿지 않은 읽음 표시가 있을 수 있어 같은 사람이면 합쳐요
    setRead(new Set([...a.notifRead, ...(sameUser ? readRef.current : [])]))
    setStatus('ready')
  }, [commit, setRead])

  const reloadQuietly = useCallback(() => { load().catch(() => { /* 다음 갱신 때 다시 해요 */ }) }, [load])

  const retry = useCallback(() => {
    setStatus('loading')
    load().catch(() => setStatus('error'))
  }, [load])

  // 처음 불러오기
  useEffect(() => { retry() }, [retry])

  // 새 글·댓글·알림: 창이 다시 보일 때 + 보이는 동안 60초마다
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') reloadQuietly() }
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') reloadQuietly() }, REFRESH_MS)
    return () => { document.removeEventListener('visibilitychange', onVisible); window.clearInterval(timer) }
  }, [reloadQuietly])

  // 구글 로그인은 했지만 가입 동의 전이면 가입 동의 화면으로(동의 전에는 화면에서 로그인 전으로 보여요, 데모와 같음)
  const needsConsent = !!live?.needsConsent
  const sessionId = live?.sessionId ?? null
  useEffect(() => {
    if (!live) return
    if (!needsConsent) { sessionStorage.removeItem(SIGNUP_KEY); return }
    sessionStorage.setItem(SIGNUP_KEY, '1')
    if (!BEFORE_CONSENT_PATHS.includes(pathOf(currentHref()))) replace(`/signup?next=${encodeURIComponent(takeNext())}`)
  }, [needsConsent, sessionId]) // eslint-disable-line react-hooks/exhaustive-deps

  /** 실패를 사람이 알아듣는 말로. what은 "저장하지"처럼 "못했어요" 앞에 오는 말 */
  const handleError = useCallback((e: unknown, what: string) => {
    const code = e instanceof ApiError ? e.code : 'server_error'
    const here = currentHref()
    const errorType = errorTypeOf(code)
    if (errorType) track('error_view', { error_type: errorType })
    switch (code) {
      case 'signed_out':
        show('로그인이 끝났어요. 다시 로그인해 주세요')
        // 다시 받기를 기다리지 않고 화면의 로그인도 바로 끝내요. 남겨 두면 로그인 화면이 옛 세션을 보고 원래 주소로 돌려보내요
        if (liveRef.current?.sessionId) commit({ ...liveRef.current, sessionId: null })
        if (pathOf(here) !== '/login') replace(`/login?next=${encodeURIComponent(here)}`)
        return
      case 'account_changed': return show('다른 창에서 계정이 바뀌어서 화면을 새로 불러왔어요')
      case 'suspended': show('이용이 정지된 계정이에요. 관리자에게 문의해 주세요'); replace('/'); return
      case 'needs_consent': return // 다시 받은 bootstrap을 보고 가입 동의 화면으로 가요
      case 'needs_approval': return show('관리자 승인을 기다리고 있어요. 승인되면 쓸 수 있어요')
      case 'needs_profile':
        show('프로필을 등록하면 쓸 수 있어요')
        navigate(`/onboarding/profile?next=${encodeURIComponent(here)}`)
        return
      case 'forbidden': return show('권한이 없어서 하지 못했어요')
      case 'not_found': case 'deleted': return show('지워졌거나 없는 글이에요')
      case 'parent_deleted': return show('지워진 댓글에는 답글을 달 수 없어요')
      case 'deleted_target': return show('지워진 댓글이라 반영하지 못했어요')
      case 'duplicate_url': return // 관리자 폼이 링크 칸 아래에 "이미 등록된 링크예요" + [그 공고 열기]로 알려요
      case 'type_locked': return show('회원 구분은 관리자만 바꿀 수 있어요')
      case 'conflict': return show('지금은 할 수 없는 변경이에요')
      case 'too_many': return show('짧은 시간에 너무 많이 보냈어요. 잠시 후 다시 해 주세요')
      case 'too_long': return show('내용이 너무 길어요. 줄여서 다시 해 주세요')
      case 'bad_request': return show(`${what} 못했어요. 입력한 내용을 확인해 주세요`)
      case 'network': case 'timeout': return show('연결이 불안정해요. 잠시 후 다시 시도해 주세요.')
      default: return show(`${what} 못했어요. 잠시 후 다시 해 주세요`)
    }
  }, [commit, show])

  /**
   * 서버 쓰기 하나. 화면을 먼저 바꾸고(local) → 서버 → 성공하면 응답 반영·다시 받기, 실패하면 되돌리고 토스트.
   * 돌려주는 Promise는 실패하면 거절되지만, 기다리지 않는(void) 화면 호출이 "처리 안 된 오류"를 남기지 않게 해 둬요.
   */
  const run = useCallback(<T,>(what: string, call: () => Promise<T>, opt: RunOpt<T> = {}): Promise<T> => {
    const p = (async () => {
      const before = liveRef.current?.db
      const meId = liveRef.current?.sessionId
      let after: Db | undefined
      if (opt.local && before && meId) {
        after = opt.local(before, meId)
        editDb(() => after!)
      }
      try {
        const r = await call()
        opt.done?.(r)
        if (opt.reload === 'wait') await load()
        else if (opt.reload !== 'none') reloadQuietly()
        return r
      } catch (e) {
        // 그사이 다른 변경이 없으면 바로 되돌리고, 어쨌든 서버 기준으로 다시 받아요
        if (after && before && liveRef.current?.db === after) editDb(() => before)
        // 관리자 주소는 로그인이 끝나도 404로 답해요(서버 needAdmin). 404면 다시 받아 보고, 로그인이 끝났으면 401처럼 알려요
        const notFound = !!meId && e instanceof ApiError && e.code === 'not_found'
        if (notFound) await load().catch(() => { /* 아래에서 원래 오류로 알려요 */ })
        else reloadQuietly()
        handleError(notFound && !liveRef.current?.sessionId ? new ApiError('signed_out', 401) : e, what)
        throw e
      }
    })()
    p.catch(() => { /* 토스트로 이미 알렸어요 */ })
    return p
  }, [editDb, handleError, load, reloadQuietly])

  const act = useMemo<Actions>(() => {
    const meId = () => liveRef.current?.sessionId ?? undefined
    const post = (id: string) => liveRef.current?.db.posts.find((x) => x.id === id)
    const none = { reload: 'none' as const }
    return {
      signIn: async (next) => {
        sessionStorage.setItem(NEXT_KEY, next)
        sessionStorage.setItem(LOGIN_FLAG, '1')
        try {
          const { url } = await run('로그인을 시작하지', () => api<{ url: string }>('POST', '/api/auth/sign-in/social', { provider: 'google', analytics: new URLSearchParams(window.location.search).get('analytics') === 'off' ? 'off' : undefined }), none)
          window.location.assign(url)
        } catch (e) { sessionStorage.removeItem(LOGIN_FLAG); throw e }
      },
      signOut: async () => {
        await run('로그아웃하지', () => api('POST', '/api/auth/sign-out'), { reload: 'wait' })
        track('logout') // 서버가 끝난 뒤. 사용자 ID 비우기(reset)는 내 정보가 사라질 때 훅이 해요
        setRead(new Set())
      },
      withdraw: async () => {
        const type = typeOf(liveRef.current?.db.users.find((u) => u.id === meId()))
        await run('탈퇴하지', () => api('DELETE', '/api/me'), { reload: 'wait' })
        track('withdraw_complete', type ? { user_type: type.toLowerCase() } : undefined) // 서버가 끝난 뒤. 내 정보가 사라지면 훅이 reset해요
        setRead(new Set())
        replace('/')
      },
      consent: async (type, name) => {
        await run('동의를 저장하지', () => api('POST', '/api/me/consent', { termsVersion: TERMS_VERSION, type, name }), { reload: 'wait' })
        // 화면이 새로 그려지기 전이라 사용자 ID부터 설정하고 sign_up을 보내요(그래야 가입이 이 사람 기록에 붙어요)
        const l = liveRef.current
        const meNow = analyticsMeOf(l?.db.users.find((u) => u.id === l.sessionId))
        if (meNow) identify(meNow)
        track('sign_up', { method: 'google', user_type: type.toLowerCase() })
      },
      chooseType: async (type) => { await run('회원 구분을 저장하지', () => api('POST', '/api/me/type', { type }), { reload: 'wait' }) },
      saveProfile: async (p) => {
        const me = liveRef.current?.db.users.find((u) => u.id === meId())
        const student = typeOf(me) === 'STUDENT'
        await run('프로필을 저장하지', () => api('PUT', '/api/me/profile', profileInput(p, student)), { local: (d, id) => A.saveProfile(d, id, p) })
      },
      createPost: async ({ asAdmin, pinned, ...i }) => {
        const body = { ...i, ...(asAdmin ? { asAdmin: true, ...(pinned !== undefined ? { pinned } : {}) } : {}) }
        const r = await run('글을 올리지', () => api<PostResponse>('POST', '/api/posts', body), {
          // 새 글 화면으로 바로 가도 글이 있게 응답을 먼저 넣어요
          done: (res) => editDb((d) => ({ ...d, posts: [...d.posts.filter((x) => x.id !== res.post.id), toPost(res.post, meId())] })),
        })
        return r.post.id
      },
      updatePost: async (id, i) => {
        await run('글을 저장하지', () => api('PUT', `/api/posts/${id}`, i), { local: (d) => A.updatePost(d, id, i) })
      },
      deletePost: async (id, by) => { await run('글을 지우지', () => api('DELETE', `/api/posts/${id}`), { local: (d) => A.deletePost(d, id, by) }) },
      setPinned: async (id, on) => {
        // 고정만 바꾸는 주소라 '(수정됨)'이 붙지 않아요
        await run('고정을 바꾸지', () => api<PostResponse>('PATCH', `/api/posts/${id}/pin`, { pinned: on }), { local: (d) => A.setPinned(d, id, on) })
      },
      viewPost: (id) => {
        const me = meId()
        const p = post(id)
        if (!me || !p || p.authorId === me || p.viewedBy.includes(me)) return
        editDb((d) => A.viewPost(d, id, me))
        // 조회수는 사람이 누른 게 아니라서 실패해도 알리지 않고 되돌리기만 해요
        api<ViewResponse>('POST', `/api/posts/${id}/view`).then(
          (r) => editDb((d) => ({ ...d, posts: d.posts.map((x) => (x.id === id ? { ...x, views: r.views } : x)) })),
          () => editDb((d) => ({ ...d, posts: d.posts.map((x) => (x.id === id ? { ...x, views: Math.max(0, x.views - 1), viewedBy: x.viewedBy.filter((u) => u !== me) } : x)) })),
        )
      },
      addComment: async (postId, body, parentId, asAdmin) => {
        const input = { body, ...(parentId ? { parentId } : {}), ...(asAdmin ? { asAdmin: true } : {}) }
        await run('댓글을 올리지', () => api('POST', `/api/posts/${postId}/comments`, input), { local: (d, me) => A.addComment(d, postId, me, body, parentId, !!asAdmin) })
      },
      editComment: async (id, body) => { await run('댓글을 저장하지', () => api('PUT', `/api/comments/${id}`, { body }), { local: (d) => A.editComment(d, id, body) }) },
      deleteComment: async (id, by) => { await run('댓글을 지우지', () => api('DELETE', `/api/comments/${id}`), { local: (d) => A.deleteComment(d, id, by) }) },
      setHeart: async (key, on) => {
        const [targetType, targetId] = key.split(':') as ['post' | 'comment', string]
        await run('좋아요를 반영하지', () => api<HeartResponse>('PUT', '/api/hearts', { targetType, targetId, on }), {
          local: (d, me) => ((d.hearts[key] ?? []).includes(me) === on ? d : A.toggleHeart(d, key, me)),
          done: (r) => editDb((d) => ({ ...d, hearts: { ...d.hearts, [key]: heartList({ count: r.count, mine: r.on }, meId()) } })),
          reload: 'none',
        })
      },
      setScrap: async (type, id, on) => {
        await run('스크랩을 반영하지', () => api('PUT', '/api/scraps', { targetType: type, targetId: id, on }), {
          local: (d, me) => (d.scraps.some((x) => x.userId === me && x.type === type && x.targetId === id) === on ? d : A.toggleScrap(d, me, type, id)[0]),
          reload: 'none',
        })
      },
      loadJob: async (id) => {
        if (contents.current.job.has(id)) return true
        try {
          const { job } = await api<JobResponse>('GET', `/api/jobs/${id}`)
          contents.current.job.set(id, job.content ?? '')
          editDb((d) => ({ ...d, jobs: d.jobs.map((j) => (j.id === id ? toJob(job) : j)) }))
          return true
        } catch { return false /* 본문 없이 원문 링크만 보여요 */ }
      },
      loadNews: async (id) => {
        if (contents.current.news.has(id)) return true
        try {
          const response = await api<NewsResponse | undefined>('GET', `/api/news/${id}`)
          const news = response?.news
          if (!news || news.id !== id) return false
          contents.current.news.set(id, newsBody(news))
          editDb((d) => ({ ...d, news: d.news.map((n) => (n.id === id ? toNews(news) : n)) }))
          return true
        } catch { return false }
      },
      saveJob: async (i, id) => {
        const call = () => (id ? api<JobResponse>('PUT', `/api/admin/jobs/${id}`, i) : api<JobResponse>('POST', '/api/admin/jobs', i))
        await run('공고를 저장하지', call, { local: (d) => A.saveJob(d, i, id), done: (r) => contents.current.job.set(r.job.id, i.content) })
      },
      deleteJob: async (id) => { await run('공고를 지우지', () => api('DELETE', `/api/admin/jobs/${id}`), { local: (d) => A.deleteJob(d, id) }) },
      setJobHidden: async (id, hidden) => { await run('공고를 바꾸지', () => api('PUT', `/api/admin/jobs/${id}/hidden`, { hidden }), { local: (d) => A.setJobHidden(d, id, hidden) }) },
      saveNews: async (i, id) => {
        const call = () => (id ? api<NewsResponse>('PUT', `/api/admin/news/${id}`, i) : api<NewsResponse>('POST', '/api/admin/news', i))
        await run('소식을 저장하지', call, { local: (d) => A.saveNews(d, i, id), done: (r) => contents.current.news.set(r.news.id, newsBody(r.news)) })
      },
      deleteNews: async (id) => { await run('소식을 지우지', () => api('DELETE', `/api/admin/news/${id}`), { local: (d) => A.deleteNews(d, id) }) },
      setNewsHidden: async (id, hidden) => { await run('소식을 바꾸지', () => api('PUT', `/api/admin/news/${id}/hidden`, { hidden }), { local: (d) => A.setNewsHidden(d, id, hidden) }) },
      updateUser: async (id, c) => {
        await run('회원 정보를 바꾸지', () => api('PUT', `/api/admin/users/${id}`, c), {
          local: (d) => {
            let db = d
            if (c.status) db = A.setUserStatus(db, id, c.status)
            if (c.type) db = A.setUserType(db, id, c.type)
            if (c.role) db = A.setUserRole(db, id, c.role)
            return db
          },
        })
      },
      deleteUser: async (id) => {
        await run('회원 계정을 탈퇴 처리하지', () => api('DELETE', `/api/admin/users/${id}`), {
          local: (d) => ({ ...d, users: d.users.filter((u) => u.id !== id), posts: d.posts.map((p) => p.authorId === id ? { ...p, authorId: '' } : p), comments: d.comments.map((c) => c.authorId === id ? { ...c, authorId: '' } : c), hearts: Object.fromEntries(Object.entries(d.hearts).map(([key, ids]) => [key, ids.filter((userId) => userId !== id)]).filter(([, ids]) => ids.length)), scraps: d.scraps.filter((s) => s.userId !== id) }),
        })
      },
      decideApproval: async (id, decision) => {
        await run('가입 승인을 처리하지', () => api('POST', `/api/admin/approvals/${encodeURIComponent(id)}`, { decision }), {
          local: (d) => A.decideApproval(d, id, decision),
        })
      },
      markRead: (keys) => {
        const fresh = keys.filter((k) => !readRef.current.has(k))
        if (!fresh.length) return
        setRead(new Set([...readRef.current, ...fresh]))
        // 한 번에 200개까지라 나눠 보내요. 실패하면 조용히 되돌려요(다음에 다시 읽으면 돼요)
        for (let i = 0; i < fresh.length; i += 200) {
          const part = fresh.slice(i, i + 200)
          api('POST', '/api/notifications/read', { keys: part }).catch(() => {
            const next = new Set(readRef.current)
            part.forEach((k) => next.delete(k))
            setRead(next)
          })
        }
      },
    }
  }, [editDb, load, run, setRead])

  // 구글에서 돌아와 처음 그려진 직후 login 1번(App의 첫 page_view 뒤에 실행돼요)
  useEffect(() => {
    if (!live || !loginPending.current) return
    loginPending.current = false
    track('login', { method: 'google' })
  }, [live])

  // 이용 통계 식별: 내 정보가 생기거나 바뀌면 identify, 로그아웃(또는 가입 동의 전)이면 reset(LIVE-PLAN 5.5절)
  const self = live && live.sessionId && !live.needsConsent ? live.db.users.find((u) => u.id === live.sessionId) : undefined
  useAnalyticsIdentity(useMemo(() => analyticsMeOf(self), [self]))

  const value = useMemo<Store | null>(() => {
    if (!live) return null
    const me = live.sessionId && !live.needsConsent ? live.db.users.find((u) => u.id === live.sessionId) : undefined
    return { db: live.db, me, state: stateOf(me), mode: 'live', status, act, notifRead, demo: null }
  }, [live, status, act, notifRead])

  if (!value) return status === 'error' ? <LiveError onRetry={retry} /> : <LiveLoading />
  return (
    <StoreCtx.Provider value={value}>
      {children}
      {toast && (
        <div className="toast-dock" style={{ bottom: 88 }}>
          <div className="toast error" role="alert"><Icon name="alert" size="sm" />{toast}</div>
        </div>
      )}
    </StoreCtx.Provider>
  )
}

// ── 처음 불러오는 동안 · 연결하지 못했을 때 ─────────────────

const gateStyle = { minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center' } as const

function LiveLoading() {
  return (
    <div style={gateStyle} role="status" aria-live="polite">
      <LogoMark />
      <p className="muted">불러오는 중이에요</p>
    </div>
  )
}

function LiveError({ onRetry }: { onRetry: () => void }) {
  useEffect(() => { track('error_view', { error_type: 'network' }) }, [])
  return (
    <div style={gateStyle} role="alert">
      <LogoMark />
      <h1 style={{ fontSize: 'var(--text-xl)', margin: 0 }}>연결하지 못했어요</h1>
      <p className="muted" style={{ margin: 0 }}>인터넷 연결을 확인하고 다시 시도해 주세요. 계속 안 되면 관리자에게 알려 주세요.</p>
      <button className="btn btn-primary btn-lg" onClick={onRetry}><Icon name="refresh" size="sm" />다시 시도</button>
    </div>
  )
}
