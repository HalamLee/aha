import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const amp = vi.hoisted(() => {
  const sets: Array<[string, unknown]> = []
  return {
    init: vi.fn(),
    track: vi.fn(),
    setUserId: vi.fn(),
    identify: vi.fn(),
    reset: vi.fn(),
    sets,
    Identify: class { set(k: string, v: unknown) { amp.sets.push([k, v]); return this } },
  }
})
vi.mock('@amplitude/analytics-browser', () => amp)

type A = typeof import('./analytics')
const gtagCalls = () => ((window as unknown as { dataLayer?: unknown[] }).dataLayer ?? []).map(a => Array.from(a as ArrayLike<unknown>))
const scripts = () => document.querySelectorAll('script[src*="googletagmanager"]').length

async function load(env: Record<string, string> = {}): Promise<A> {
  vi.resetModules()
  vi.unstubAllEnvs()
  const base = { VITE_APP_MODE: 'live', VITE_ANALYTICS_ENABLED: 'true', VITE_GA4_ID: 'G-TEST123', VITE_AMPLITUDE_KEY: 'amp-test-key', VITE_CLARITY_ID: '', VITE_APP_ENV: 'local' }
  for (const [k, v] of Object.entries({ ...base, ...env })) vi.stubEnv(k, v)
  return import('./analytics')
}

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.clearAllMocks()
  amp.sets.length = 0
  document.head.innerHTML = ''
  delete (window as unknown as { dataLayer?: unknown }).dataLayer
  delete (window as unknown as { gtag?: unknown }).gtag
  delete (window as unknown as { clarity?: unknown }).clarity
  document.body.innerHTML = ''
})
// 테스트마다 모듈을 새로 불러와서(resetModules) 앞 테스트의 화면 감시자(visibilitychange·pagehide)가 남아 있어요. 끝날 때마다 떼어 서로 섞이지 않게 해요
const listeners: Array<[EventTarget, string, EventListenerOrEventListenerObject]> = []
beforeEach(() => {
  for (const target of [document, window]) {
    const original = target.addEventListener.bind(target)
    vi.spyOn(target, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
      listeners.push([target, type, fn])
      original(type, fn, o)
    })
  }
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const [target, type, fn] of listeners.splice(0)) target.removeEventListener(type, fn)
  vi.unstubAllEnvs(); vi.unstubAllGlobals()
})

describe('켜기 조건', () => {
  const off: Array<[string, Record<string, string>]> = [
    ['데모 모드', { VITE_APP_MODE: 'demo' }],
    ['모드 비어 있음', { VITE_APP_MODE: '' }],
    ['VITE_ANALYTICS_ENABLED가 true 아님', { VITE_ANALYTICS_ENABLED: 'false' }],
    ['GA4 키 없음', { VITE_GA4_ID: '' }],
    ['Amplitude 키 없음', { VITE_AMPLITUDE_KEY: '' }],
  ]
  for (const [name, env] of off) {
    it(`${name}이면 아무것도 보내지 않고 스크립트도 안 불러와요`, async () => {
      const a = await load(env)
      expect(a.analyticsEnabled()).toBe(false)
      a.track('post_create', { post_id: 'p1' })
      a.pageView('/board')
      a.identify({ id: 'member-0001', role: 'MEMBER', type: 'STUDENT', hasProfile: true })
      a.reset()
      await a.analyticsReady()
      expect(scripts()).toBe(0)
      expect(gtagCalls()).toEqual([])
      expect(amp.init).not.toHaveBeenCalled()
      expect(amp.track).not.toHaveBeenCalled()
      expect(amp.identify).not.toHaveBeenCalled()
      expect(amp.reset).not.toHaveBeenCalled()
    })
  }

  it.each([
    ['aha-sesac.vercel.app', true],
    ['aha-sesac-abc-halamlees-projects.vercel.app', false],
    ['aha-sesac-halamlees-projects.vercel.app', false],
    ['aha-sesac-dev.vercel.app', false],
    ['aha-prototype-zeta.vercel.app', false],
  ])('운영 키는 %s에서 수집 여부가 %s예요', async (hostname, allowed) => {
    const actualWindow = window
    vi.stubGlobal('window', {
      location: new URL(`https://${hostname}/`),
      addEventListener: actualWindow.addEventListener.bind(actualWindow),
    })
    const a = await load({ VITE_APP_ENV: 'production' })
    expect(a.analyticsEnabled()).toBe(allowed)
    a.pageView('/jobs')
    a.identify({ id: 'member-0001', role: 'MEMBER', type: 'STUDENT', hasProfile: true })
    await a.analyticsReady()
    expect(scripts()).toBe(allowed ? 1 : 0)
    expect(amp.init).toHaveBeenCalledTimes(allowed ? 1 : 0)
    expect(amp.track).toHaveBeenCalledTimes(allowed ? 1 : 0)
    expect(amp.identify).toHaveBeenCalledTimes(allowed ? 1 : 0)
    if (!allowed) expect(gtagCalls()).toEqual([])
  })

  it('개발계 URL에서는 SDK를 불러오지 않고 같은 브라우저의 일반 URL에서는 수집해요', async () => {
    window.history.replaceState(null, '', '/?analytics=off')
    let a = await load()
    a.pageView('/jobs')
    a.identify({ id: 'qa-user', role: 'MEMBER', type: 'STUDENT', hasProfile: true })
    await a.analyticsReady()
    expect(scripts()).toBe(0)
    expect(amp.init).not.toHaveBeenCalled()
    expect(gtagCalls()).toEqual([])
    window.history.replaceState(null, '', '/')
    a = await load()
    expect(a.analyticsEnabled()).toBe(true)
    localStorage.setItem('aha:analytics-disabled', '1')
    window.history.replaceState(null, '', '/?analytics=on')
    a = await load()
    expect(a.analyticsEnabled()).toBe(true)
  })

  it('셋 다 맞으면 gtag.js를 불러오고 두 도구를 설정해요(자동 page_view 끔, IP 수집 끔, 클릭·폼 자동 수집 끔)', async () => {
    const a = await load()
    expect(a.analyticsEnabled()).toBe(true)
    a.track('logout')
    await a.analyticsReady()
    expect(scripts()).toBe(1)
    expect(gtagCalls().some(c => c[0] === 'config' && c[1] === 'G-TEST123' && (c[2] as { send_page_view: boolean }).send_page_view === false)).toBe(true)
    const [key, , opts] = amp.init.mock.calls[0]
    expect(key).toBe('amp-test-key')
    expect(opts.trackingOptions.ipAddress).toBe(false)
    expect(opts.autocapture).toMatchObject({ sessions: true, pageViews: false, elementInteractions: false, formInteractions: false })
  })
})

describe('속성 허용 목록', () => {
  it('허용 목록에 없는 키(name, email, gender, body 등)는 버려요', async () => {
    const a = await load()
    a.track('post_create', {
      post_id: 'p1', post_category: 'free',
      name: '김가상', email: 'x@example.com', gender: 'f', body: '본문', title: '제목', status: '상태', photo: '/api/photos/1', sido: '서울', term: '검색어',
    })
    await a.analyticsReady()
    const props = amp.track.mock.calls[0][1]
    expect(Object.keys(props).sort()).toEqual(['app_env', 'post_category', 'post_id', 'user_state'])
    const ga = gtagCalls().find(c => c[0] === 'event')!
    expect(Object.keys(ga[2] as object).sort()).toEqual(['app_env', 'post_category', 'post_id', 'user_state'])
  })

  it('이메일 모양 값은 허용된 키에 들어 있어도 버리고, 값은 100자로 자르고, 객체는 버려요', async () => {
    const a = await load()
    const c = a.cleanEventProps({ page_path: 'a'.repeat(300), changed_fields: 'k@example.com', source: { x: 1 } as never, is_reply: true, body_length: 12, depth_pct: Number.NaN })
    expect(c.page_path).toHaveLength(100)
    expect(c).not.toHaveProperty('changed_fields')
    expect(c).not.toHaveProperty('source')
    expect(c).not.toHaveProperty('depth_pct')
    expect(c).toMatchObject({ is_reply: true, body_length: 12 })
  })

  it('GA4에는 배열 값을 쉼표로 이어 보내고 Amplitude에는 배열 그대로 보내요', async () => {
    const a = await load()
    a.track('job_filter_apply', { job_domains: ['fintech', 'bank'], domain_count: 2, job_regions: ['seoul', 'gyeonggi'], region_count: 2 })
    await a.analyticsReady()
    expect(amp.track.mock.calls[0][1]).toMatchObject({ job_domains: ['fintech', 'bank'], job_regions: ['seoul', 'gyeonggi'], region_count: 2 })
    expect(gtagCalls().find(c => c[0] === 'event')![2]).toMatchObject({ job_domains: 'fintech,bank', job_regions: 'seoul,gyeonggi', region_count: 2 })
  })

  it('이름 규칙에 안 맞거나 GA4 예약 이름이면 보내지 않아요', async () => {
    const a = await load()
    for (const n of ['Post Create', 'session_start', 'first_visit', 'ga_x', 'firebase_x', 'google_x', '']) a.track(n)
    await a.analyticsReady()
    expect(amp.track).not.toHaveBeenCalled()
    expect(gtagCalls().filter(c => c[0] === 'event')).toEqual([])
  })

  it('공통 속성(screen_id, user_state, app_env)이 붙어요', async () => {
    const actualWindow = window
    vi.stubGlobal('window', {
      location: new URL('https://aha-sesac.vercel.app/'),
      addEventListener: actualWindow.addEventListener.bind(actualWindow),
    })
    const a = await load({ VITE_APP_ENV: 'production' })
    a.pageView('/board/p14?x=1', '게시글 | 아하')
    await a.analyticsReady()
    expect(amp.track).toHaveBeenCalledWith('page_view', { screen_id: 'SCR-BOARD-02', user_state: 'guest', app_env: 'production', page_path: '/board/:id', page_title: '게시글 | 아하' })
  })
})

describe('주소 → 화면 ID', () => {
  it('IA 화면 ID로 바꿔요', async () => {
    const a = await load()
    const cases: Array<[string, string]> = [
      ['/', 'SCR-HOME-01'], ['/board?category=free&page=2', 'SCR-BOARD-01'], ['/board/new', 'SCR-BOARD-03'],
      ['/board/p9/edit', 'SCR-BOARD-04'], ['/board/p9', 'SCR-BOARD-02'], ['/members?focus=u1', 'SCR-MEM-01'],
      ['/jobs', 'SCR-JOB-01'], ['/jobs/j1', 'SCR-JOB-02'], ['/news/n1', 'SCR-NEWS-02'], ['/me/scraps/jobs', 'SCR-MY-01'],
      ['/me/profile', 'SCR-MY-01'], ['/me/profile/edit', 'SCR-MY-02'], ['/admin/jobs/j1/edit', 'SCR-ADMIN-02'], ['/admin', 'SCR-ADMIN-06'],
      ['/admin/posts', 'SCR-ADMIN-09'], ['/admin/notices', 'SCR-ADMIN-07'], ['/admin/approvals', 'SCR-ADMIN-08'],
      ['/admin/staff', 'SCR-ETC-03'], // 강사·매니저 관리 화면은 없어졌어요(가입 승인으로 합쳐짐)
      ['/no/such/page', 'SCR-ETC-03'],
    ]
    for (const [href, id] of cases) expect(a.screenIdOf(href), href).toBe(id)
  })

  it('같은 주소를 연달아 page_view로 부르면 한 번만 보내요', async () => {
    const a = await load()
    a.pageView('/jobs'); a.pageView('/jobs'); a.pageView('/news'); a.pageView('/jobs')
    await a.analyticsReady()
    expect(amp.track.mock.calls.map(c => c[1].page_path)).toEqual(['/jobs', '/news', '/jobs'])
  })
})

describe('검색어는 보내지 않아요', () => {
  it('채용공고 목록 주소의 q는 page_path·page_location에서 빼고, q만 바뀌면 page_view를 다시 보내지 않아요', async () => {
    const a = await load()
    window.history.pushState(null, '', '/jobs?career=new&q=%ED%86%A0%EC%8A%A4'); window.dispatchEvent(new PopStateEvent('popstate'))
    a.pageView('/jobs?career=new&q=%ED%86%A0%EC%8A%A4')
    a.pageView('/jobs?career=new&q=%EB%A6%AC%EB%94%94')
    a.pageView('/onboarding/profile?next=%2Fjobs%3Fq%3D%25ED%2586%25A0')
    await a.analyticsReady()
    expect(amp.track.mock.calls.map(c => c[1].page_path)).toEqual(['/jobs?career=new', '/onboarding/profile?next=%2Fjobs'])
    const sent = JSON.stringify(gtagCalls())
    expect(sent).not.toMatch(/q=|%3Dq|%ED%86%A0|%EB%A6%AC|%25ED/i)
    expect(gtagCalls().filter(c => c[0] === 'set').at(-1)?.[1]).toMatchObject({ page_location: expect.stringContaining('/onboarding/profile?next=%2Fjobs') })
    window.history.pushState(null, '', '/')
  })
})

describe('identify · reset', () => {
  const student = {
    id: 'member-0001', role: 'MEMBER' as const, type: 'STUDENT' as const, hasProfile: true, consentedAt: '2026-12-21T16:00:00.000Z',
    profile: {
      name: '김가상', status: '안녕하세요', photo: '/api/photos/1', registeredAt: 'r', updatedAt: 'u',
      goal: 'job' as const, prevJobs: ['fin_sales', 'etc'], prevJobEtc: '직접 쓴 글', prevDomains: [], wantJobs: ['pm'], wantDomains: ['fintech'],
      sido: '서울', sigungu: '영등포구', gender: 'f' as const,
    },
  }

  it('수강생: 사용자 ID는 회원 ID, 속성은 5절 값만(이름·성별·거주지·직접 입력 없음, 한국 날짜)', async () => {
    const a = await load()
    a.identify(student)
    await a.analyticsReady()
    expect(amp.setUserId).toHaveBeenCalledWith('member-0001')
    const sent = Object.fromEntries(amp.sets)
    expect(sent).toEqual({
      is_admin: false, has_profile: true, user_type: 'student', signup_date: '2026-12-22', cohort: 'sesac_ydp_fintech_pm',
      purpose: 'job', prev_job_main: 'fin_sales', target_job_main: 'pm', prev_domain_main: 'none', target_domain_main: 'fintech',
      prev_jobs: ['fin_sales', 'etc'], target_jobs: ['pm'], prev_domains: [], target_domains: ['fintech'],
    })
    expect(JSON.stringify([...amp.sets, ...gtagCalls()])).not.toMatch(/김가상|서울|영등포|직접 쓴 글|안녕하세요|photos/)
    // GA4: 배열 사용자 속성은 보내지 않아요
    const gaProps = gtagCalls().find(c => c[0] === 'set' && c[1] === 'user_properties')![2] as Record<string, unknown>
    expect(gaProps).not.toHaveProperty('prev_jobs')
    expect(gaProps.prev_job_main).toBe('fin_sales')
    expect(gtagCalls().some(c => c[0] === 'set' && (c[1] as { user_id?: string }).user_id === 'member-0001')).toBe(true)
  })

  it('매니저·강사: 수강생 항목 없이 is_admin·has_profile·user_type만 보내요', async () => {
    const a = await load()
    a.identify({ id: 'member-0002', role: 'ADMIN', type: 'MANAGER', hasProfile: true, profile: { name: '이매니저', status: '', photo: '/p', registeredAt: 'r', updatedAt: 'u' } })
    await a.analyticsReady()
    expect(Object.fromEntries(amp.sets)).toEqual({ is_admin: true, has_profile: true, user_type: 'manager' })
  })

  it('수강생 항목이 사라지면 GA4에서 비워요(수강생 → 강사)', async () => {
    const a = await load()
    a.identify(student)
    a.identify({ id: 'member-0001', role: 'MEMBER', type: 'INSTRUCTOR', hasProfile: true })
    const last = gtagCalls().filter(c => c[0] === 'set' && c[1] === 'user_properties').pop()![2] as Record<string, unknown>
    expect(last.purpose).toBeNull()
    expect(last.user_type).toBe('instructor')
  })

  it('강사·매니저 승인 대기면 user_state는 pending', async () => {
    const a = await load()
    a.identify({ id: 'member-0004', role: 'MEMBER', type: 'INSTRUCTOR', hasProfile: false, approval: 'pending' })
    a.track('gate_view', { gate_type: 'pending', trigger: 'post_write' })
    await a.analyticsReady()
    expect(amp.track.mock.calls[0][1]).toMatchObject({ user_state: 'pending', gate_type: 'pending', trigger: 'post_write' })
  })

  it('가입·카드·글 이벤트의 새 속성(user_type, card_kind, as_admin)은 통과하고 이름은 버려요', async () => {
    const a = await load()
    expect(a.cleanEventProps({ user_type: 'student', card_kind: 'staff', as_admin: true, requested_type: 'manager', name: '홍길동', email: 'a@example.com' }))
      .toEqual({ user_type: 'student', card_kind: 'staff', as_admin: true, requested_type: 'manager' })
  })

  it('프로필이 없으면 user_state는 no_profile, 등록하면 member', async () => {
    const a = await load()
    a.identify({ id: 'member-0003', role: 'MEMBER', type: 'STUDENT', hasProfile: false })
    a.track('profile_start')
    await a.analyticsReady()
    expect(amp.track.mock.calls[0][1].user_state).toBe('no_profile')
  })

  it('reset() 뒤에는 사용자 ID가 없고 두 도구가 초기화돼요', async () => {
    const a = await load()
    a.identify(student)
    expect(a.currentUserId()).toBe('member-0001')
    a.reset()
    await a.analyticsReady()
    expect(a.currentUserId()).toBeNull()
    expect(amp.reset).toHaveBeenCalledTimes(1)
    expect(gtagCalls().some(c => c[0] === 'set' && (c[1] as { user_id?: unknown }).user_id === null)).toBe(true)
    a.track('logout')
    await a.analyticsReady()
    expect(amp.track.mock.calls.pop()![1].user_state).toBe('guest')
  })
})

describe('화면별 머문 시간(screen_dwell)', () => {
  const dwell = () => amp.track.mock.calls.filter(c => c[0] === 'screen_dwell').map(c => c[1] as Record<string, unknown>)
  const setVisibility = (v: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
  afterEach(() => { vi.useRealTimers(); setVisibility('visible') })

  it('화면을 옮길 때 떠난 화면에서 보낸 초를 보내요', async () => {
    const a = await load()
    a.pageView('/board')
    vi.setSystemTime(Date.now() + 5_400)
    a.pageView('/jobs')
    await a.analyticsReady()
    expect(dwell()).toEqual([expect.objectContaining({ page_path: '/board', duration_sec: 5, screen_id: 'SCR-BOARD-01' })])
  })

  it('글·공고·소식 상세는 어떤 것인지 번호를 함께 보내요(제목은 안 보내요)', async () => {
    const a = await load()
    a.pageView('/jobs/j7')
    vi.setSystemTime(Date.now() + 3_000)
    a.pageView('/news/n3')
    vi.setSystemTime(Date.now() + 2_000)
    a.pageView('/board/p14')
    vi.setSystemTime(Date.now() + 1_000)
    a.pageView('/')
    await a.analyticsReady()
    expect(dwell().map(d => [d.content_type, d.content_id, d.duration_sec])).toEqual([['job', 'j7', 3], ['news', 'n3', 2], ['post', undefined, 1]])
  })

  it('탭이 숨겨진 시간은 빼고, 숨겨질 때 그때까지를 보내요', async () => {
    const a = await load()
    a.pageView('/board')
    vi.setSystemTime(Date.now() + 4_000)
    setVisibility('hidden')
    vi.setSystemTime(Date.now() + 60_000) // 다른 탭에 가 있던 시간
    setVisibility('visible')
    vi.setSystemTime(Date.now() + 2_000)
    a.pageView('/jobs')
    await a.analyticsReady()
    expect(dwell().map(d => d.duration_sec)).toEqual([4, 2])
  })

  it('1초 미만과 같은 주소 반복 호출은 보내지 않고, 한 번에 30분까지만 세요', async () => {
    const a = await load()
    a.pageView('/board')
    vi.setSystemTime(Date.now() + 400)
    a.pageView('/board')
    a.pageView('/jobs')
    vi.setSystemTime(Date.now() + 5 * 3_600_000)
    a.pageView('/news')
    await a.analyticsReady()
    expect(dwell().map(d => d.duration_sec)).toEqual([1800])
  })

  it('꺼져 있으면 아무것도 보내지 않아요', async () => {
    const a = await load({ VITE_ANALYTICS_ENABLED: 'false' })
    a.pageView('/board')
    vi.setSystemTime(Date.now() + 5_000)
    a.pageView('/jobs')
    await a.analyticsReady()
    expect(amp.track).not.toHaveBeenCalled()
  })
})

describe('Clarity(화면 녹화·히트맵)', () => {
  const clarityScripts = () => document.querySelectorAll('script[src*="clarity.ms"]')
  const clarityCalls = () => Array.from(((window as unknown as { clarity?: { q?: ArrayLike<unknown>[] } }).clarity?.q ?? [])).map(a => Array.from(a))
  const withRoot = () => { document.body.innerHTML = '<div id="root"></div>' }

  it('프로젝트 ID가 없으면 스크립트를 불러오지 않아요(GA4·Amplitude는 그대로)', async () => {
    withRoot()
    const a = await load()
    a.track('logout')
    expect(scripts()).toBe(1)
    expect(clarityScripts().length).toBe(0)
  })

  it('ID가 있으면 clarity.ms 태그를 한 번 불러오고, 화면은 가리지 않아요', async () => {
    withRoot()
    const a = await load({ VITE_CLARITY_ID: 'abc123xyz9' })
    a.track('logout')
    a.track('logout')
    expect(clarityScripts().length).toBe(1)
    expect(clarityScripts()[0]!.getAttribute('src')).toBe('https://www.clarity.ms/tag/abc123xyz9')
    expect(document.getElementById('root')!.hasAttribute('data-clarity-mask')).toBe(false)
  })

  it('모양이 이상한 ID는 주소에 넣지 않아요', async () => {
    withRoot()
    const a = await load({ VITE_CLARITY_ID: 'x"><script>alert(1)</script>' })
    a.track('logout')
    expect(clarityScripts().length).toBe(0)
  })

  it('분석이 꺼진 곳(데모·다른 주소)에서는 ID가 있어도 켜지지 않아요', async () => {
    const off = await load({ VITE_APP_MODE: 'demo', VITE_CLARITY_ID: 'abc123xyz9' })
    off.track('logout')
    off.identify({ id: 'member-0001', role: 'MEMBER', type: 'STUDENT', hasProfile: true })
    expect(clarityScripts().length).toBe(0)
    expect((window as unknown as { clarity?: unknown }).clarity).toBeUndefined()
    const prod = await load({ VITE_APP_ENV: 'production', VITE_CLARITY_ID: 'abc123xyz9' }) // jsdom 주소는 localhost라 정식 주소가 아니에요
    prod.track('logout')
    expect(clarityScripts().length).toBe(0)
  })

  it('로그인하면 내부 회원 ID로만 식별해요(이름·이메일은 안 보내요)', async () => {
    withRoot()
    const a = await load({ VITE_CLARITY_ID: 'abc123xyz9' })
    a.identify({ id: 'member-0001', role: 'MEMBER', type: 'STUDENT', hasProfile: true })
    expect(clarityCalls()).toEqual([['identify', 'member-0001']])
  })
})

describe('익명 게시판(AHA-76)', () => {
  it.each(['anon', 'ask'])('%s 글 이벤트에는 글 번호를 보내지 않아요', async (post_category) => {
    const { cleanEventProps } = await import('./analytics')
    expect(cleanEventProps({ post_id: 'p1', target_id: 'p1', post_category })).toEqual({ post_category })
  })

  it('다른 카테고리의 글 번호는 그대로 보내요', async () => {
    const { cleanEventProps } = await import('./analytics')
    expect(cleanEventProps({ post_id: 'p1', post_category: 'free' })).toEqual({ post_id: 'p1', post_category: 'free' })
  })
})
