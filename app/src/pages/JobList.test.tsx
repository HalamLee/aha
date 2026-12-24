import { act as settle, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSeed, ME_ID, type Db, type Job } from '../mock'
import { JobDetail } from './FeedDetail'
import { Jobs } from './Feeds'
import Home from './Home'
import MyPage from './MyPage'
import { track } from '../lib/analytics'

// SPEC JOB-01·04: 마감일 있는 공고/상시 채용/마감된 공고 탭, 경력·도메인·지역 필터, 회사명·제목 검색, 회사 칸, 도메인 태그
const h = vi.hoisted(() => ({
  store: {} as Record<string, unknown>,
  ui: { toast: vi.fn(), gate: vi.fn(), confirm: vi.fn(), openMember: vi.fn() },
}))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store, SIGNUP_KEY: 'aha:signup' }))
vi.mock('../components/Ui', () => ({ useUi: () => h.ui }))
vi.mock('../lib/analytics', async (orig) => ({ ...(await orig<typeof import('../lib/analytics')>()), track: vi.fn() }))

let root: Root
let box: HTMLElement
const show = (el: ReactElement) => settle(async () => root.render(el))
const click = (el: Element | null | undefined) => settle(async () => { (el as HTMLElement).click() })
const go = (hash: string) => settle(async () => { window.history.pushState(null, '', hash); window.dispatchEvent(new PopStateEvent('popstate')) })

const job = (id: string, over: Partial<Job>): Job => ({
  id, platform: 'wanted', company: `회사${id}`, title: `공고 ${id}`, role: 'pm_po', career: 'new', location: '서울', domain: 'fintech', deadline: '2099-12-31',
  url: `https://example.com/${id}`, content: '본문', postedAt: '2026-12-01T09:00:00+09:00', collectedAt: '2026-12-01T09:00:00+09:00', hidden: false, ...over,
})

function useJobs(jobs: Job[], extra: Partial<Db> = {}) {
  const db: Db = { ...createSeed(), jobs, scraps: [], ...extra }
  h.store = { db, state: 'approved', me: db.users.find((u) => u.id === ME_ID)!, mode: 'demo', act: { setScrap: vi.fn(async () => {}), loadJob: vi.fn(async () => {}) } }
}

const CAREER_JOBS = [
  job('intern', { career: 'intern' }), job('new', { career: 'new' }), job('y1', { career: '1~3년' }),
  job('y3', { career: '6년↑' }), job('check', { career: 'check' }), job('any', { career: 'any', domain: 'commerce' }),
]
const titles = () => [...box.querySelectorAll('.info-card .ic-title a')].map((a) => a.getAttribute('href')!.split('/').pop()).sort()
const input = () => box.querySelector<HTMLInputElement>('.search input')!
async function type(value: string) {
  await settle(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const button = (text: string) => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const openFilter = (label: string) => click([...box.querySelectorAll('.dfilter-btn')].find((b) => b.textContent!.startsWith(label)))
const option = (label: string) => [...box.querySelectorAll('.dfilter-panel label')].find((l) => l.querySelector('.dfilter-name')!.textContent === label)!.querySelector('input')!
const query = () => new URLSearchParams(window.location.search.slice(1))

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  window.scrollTo = () => {}
})
beforeEach(() => { box = document.body.appendChild(document.createElement('div')); root = createRoot(box); window.history.pushState(null, '', '/jobs'); window.dispatchEvent(new PopStateEvent('popstate')) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.clearAllMocks() })

describe('경력 필터', () => {
  it('인턴·신입·경력·경력무관으로 묶어 보여 주고 개수를 세요', async () => {
    useJobs(CAREER_JOBS)
    await show(createElement(Jobs))
    await openFilter('경력')
    expect([...box.querySelectorAll('.dfilter-panel label')].map((l) => l.textContent)).toEqual(['인턴1', '신입1', '경력3', '경력무관1'])
  })

  it('여러 개를 고르면 주소에 남고 합쳐서 보여요. 도메인 필터와는 함께 걸려요', async () => {
    useJobs(CAREER_JOBS)
    await show(createElement(Jobs))
    await openFilter('경력')
    await click(option('경력'))
    expect(query().get('career')).toBe('exp')
    expect(titles()).toEqual(['check', 'y1', 'y3'])
    await click(option('경력무관'))
    expect(query().get('career')).toBe('exp,any')
    expect(titles()).toEqual(['any', 'check', 'y1', 'y3'])
    await openFilter('도메인')
    await click(option('커머스'))
    expect(titles()).toEqual(['any'])
    expect(query().get('career')).toBe('exp,any')
    expect(query().get('domain')).toBe('commerce')
    await click(button('모두 지우기'))
    expect((window.location.pathname + window.location.search)).toBe('/jobs')
    expect(titles()).toHaveLength(6)
  })

  it('신입~N년 공고는 신입과 경력 어느 쪽을 골라도 한 번만 보여요', async () => {
    useJobs([...CAREER_JOBS, job('junior', { career: '신입~3년' })])
    await show(createElement(Jobs))
    await openFilter('경력')
    expect([...box.querySelectorAll('.dfilter-panel label')].map((l) => l.textContent)).toEqual(['인턴1', '신입2', '경력4', '경력무관1'])
    await click(option('신입'))
    expect(titles()).toEqual(['junior', 'new'])
    await click(option('경력'))
    expect(titles()).toEqual(['check', 'junior', 'new', 'y1', 'y3'])
  })

  it('주소의 모르는 값은 버려요', async () => {
    useJobs(CAREER_JOBS)
    window.history.pushState(null, '', '/jobs?career=intern,nope'); window.dispatchEvent(new PopStateEvent('popstate'))
    await show(createElement(Jobs))
    expect(titles()).toEqual(['intern'])
  })
})

describe('지역 필터', () => {
  const jobs = [job('s1', {}), job('s2', { region: 'seoul', career: 'intern' }), job('g1', { region: 'gyeonggi' }), job('g2', { region: 'gyeonggi', domain: 'commerce' })]
  const chips = () => [...box.querySelectorAll('.dfilter-chip')].map((c) => c.textContent)

  it('도메인·경력 옆에 있고, 서울·경기(판교)의 공고 수를 세요. 처음에는 전체가 보여요', async () => {
    useJobs(jobs)
    await show(createElement(Jobs))
    expect([...box.querySelectorAll('.dfilter-btn')].map((b) => b.textContent)).toEqual(['도메인', '경력', '지역'])
    expect(titles()).toEqual(['g1', 'g2', 's1', 's2'])
    await openFilter('지역')
    // s1처럼 지역 값이 없는 예전 데모 공고는 서울로 세요
    expect([...box.querySelectorAll('.dfilter-panel label')].map((l) => l.textContent)).toEqual(['서울2', '경기(판교)2'])
  })

  it('여러 개를 고르면 주소와 칩에 남고, 다른 필터와 함께 걸려요. 바꿀 때마다 통계를 한 번 보내요', async () => {
    useJobs(jobs)
    const sent = () => vi.mocked(track).mock.calls.filter(([name]) => name === 'job_filter_apply').map(([, props]) => props)
    await show(createElement(Jobs))
    await openFilter('지역')
    await click(option('경기(판교)'))
    expect(query().get('region')).toBe('gyeonggi')
    expect(titles()).toEqual(['g1', 'g2'])
    expect(chips()).toEqual(['경기(판교)'])
    expect(box.querySelector('.tabs [aria-current="page"]')!.textContent).toBe('마감일 있는 공고2')
    await click(option('서울'))
    expect(query().get('region')).toBe('gyeonggi,seoul')
    expect(titles()).toHaveLength(4)
    await click(box.querySelector('[aria-label="서울 필터 빼기"]'))
    await openFilter('도메인')
    await click(option('커머스'))
    expect(titles()).toEqual(['g2'])
    await click(button('모두 지우기'))
    expect(sent()).toEqual([
      { job_domains: [], domain_count: 0, job_regions: ['gyeonggi'], region_count: 1, result_count: 2, action: 'select' },
      { job_domains: [], domain_count: 0, job_regions: ['gyeonggi', 'seoul'], region_count: 2, result_count: 4, action: 'select' },
      { job_domains: [], domain_count: 0, job_regions: ['gyeonggi'], region_count: 1, result_count: 2, action: 'remove' },
      { job_domains: ['commerce'], domain_count: 1, job_regions: ['gyeonggi'], region_count: 1, result_count: 1, action: 'select' },
      { job_domains: [], domain_count: 0, job_regions: [], region_count: 0, result_count: 4, action: 'clear_all' },
    ])
    expect(window.location.pathname + window.location.search).toBe('/jobs')
    expect(titles()).toHaveLength(4)
  })

  it('경력만 바꾸거나 지우면 통계를 보내지 않아요', async () => {
    useJobs(jobs)
    await show(createElement(Jobs))
    await openFilter('경력')
    await click(option('인턴'))
    await click(button('모두 지우기'))
    expect(track).not.toHaveBeenCalledWith('job_filter_apply', expect.anything())
  })

  it('주소로 바로 열면 걸려 있고, 모르는 값은 버려요. 탭을 바꿔도 남아요', async () => {
    useJobs(jobs)
    window.history.pushState(null, '', '/jobs?region=gyeonggi,busan'); window.dispatchEvent(new PopStateEvent('popstate'))
    await show(createElement(Jobs))
    expect(titles()).toEqual(['g1', 'g2'])
    expect(box.querySelectorAll('.tabs a')[1]!.getAttribute('href')).toBe('/jobs?tab=always&region=gyeonggi')
  })
})

describe('수집 지역 안내', () => {
  it('제목 옆 안내 버튼을 누르면 툴팁이 뜨고 ESC로 닫혀요', async () => {
    useJobs([])
    await show(createElement(Jobs))
    const info = box.querySelector<HTMLButtonElement>('[aria-label="수집 지역 안내"]')!
    const tip = () => document.querySelector('[role="tooltip"]')
    expect(tip()).toBeNull()
    await click(info)
    expect(tip()!.textContent).toBe('현재 서울 전 지역과 경기 일부 지역(판교)의 채용공고를 수집하고 있어요. 더 필요한 지역이 있다면 건의 게시글로 남겨 주세요.')
    expect(info.getAttribute('aria-describedby')).toBe(tip()!.id)
    await settle(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(tip()).toBeNull()
  })
})

describe('검색', () => {
  const jobs = [
    job('a', { company: '(주)토스랩', title: '서비스 기획자' }),
    job('b', { company: '리디', title: 'Payment PM', career: '1~3년' }),
    job('c', { company: '당근', title: '토스페이 연동 기획' }),
  ]

  it('두 글자부터 회사명·제목에서 대소문자 구분 없이 찾고 주소에 남겨요', async () => {
    useJobs(jobs)
    await show(createElement(Jobs))
    await type('토')
    expect(titles()).toHaveLength(3)
    expect(box.textContent).toContain('두 글자 이상 입력해 주세요')
    await type('토스')
    expect(titles()).toEqual(['a', 'c'])
    expect(query().get('q')).toBe('토스')
    await type('payment')
    expect(titles()).toEqual(['b'])
    await type('')
    expect((window.location.pathname + window.location.search)).toBe('/jobs')
  })

  it('필터·검색·쪽이 함께 남고, 검색을 바꾸면 1쪽이에요. 뒤로 가면 검색어가 돌아와요', async () => {
    useJobs(Array.from({ length: 25 }, (_, i) => job(`p${i}`, { title: `결제 기획 ${i}` })))
    window.history.pushState(null, '', '/jobs?career=new&q=%EA%B2%B0%EC%A0%9C&page=2'); window.dispatchEvent(new PopStateEvent('popstate'))
    await show(createElement(Jobs))
    expect(input().value).toBe('결제')
    expect(box.querySelector('.pager [aria-current="page"]')!.textContent).toBe('2')
    const next = box.querySelector('.pager a[aria-label="다음"]')!.getAttribute('href')!
    expect(new URLSearchParams(next.split('?')[1]).toString()).toBe(new URLSearchParams({ career: 'new', q: '결제', page: '3' }).toString())
    const length = window.history.length
    await type('결제 기획')
    expect(query().get('page')).toBeNull()
    expect(query().get('career')).toBe('new')
    expect(window.history.length).toBe(length) // 입력은 뒤로 가기 기록을 늘리지 않아요
    await go('/jobs?q=%EA%B8%B0%ED%9A%8D')
    expect(input().value).toBe('기획')
  })

  it('결과가 없으면 안내와 [검색 지우기]가 있어요. 필터가 걸려 있으면 [필터 지우기]도', async () => {
    useJobs(jobs)
    await show(createElement(Jobs))
    await type('없는회사')
    expect(box.textContent).toContain('검색 결과가 없어요')
    expect(button('필터 지우기')).toBeUndefined()
    await click(button('검색 지우기'))
    expect(input().value).toBe('')
    expect(titles()).toHaveLength(3)

    await go('/jobs?career=intern&q=%ED%86%A0%EC%8A%A4')
    expect(box.textContent).toContain('검색 결과가 없어요')
    await click(button('필터 지우기'))
    expect(titles()).toEqual(['a', 'c'])
    expect(query().get('q')).toBe('토스')

    await go('/jobs?career=intern')
    expect(box.textContent).toContain('고른 조건에 맞는 공고가 없어요')
  })
})

describe('마감일 있는 공고 / 상시 채용 / 마감된 공고 탭', () => {
  const jobs = [
    job('d1', {}), job('d2', { career: 'intern' }),
    job('a1', { deadline: undefined, title: '결제 기획' }), job('a2', { deadline: undefined, career: 'intern' }), job('a3', { deadline: undefined }),
    job('flag', { deadline: undefined, recruitClosed: true }), // 마감일 없이 마감 처리한 공고
    job('soon', { deadline: '2099-01-01', recruitClosed: true, career: 'intern' }),
  ]
  const tabs = () => [...box.querySelectorAll<HTMLAnchorElement>('.tabs a')]
  const tabTexts = () => tabs().map((a) => a.textContent)
  const current = () => box.querySelector('.tabs [aria-current="page"]')!.textContent

  it('진행 중 공고는 마감일에 따라 두 탭에, 마감된 공고는 마감 탭에만 있어요', async () => {
    useJobs(jobs, { lastCollectAt: '2026-12-19T07:00:00+09:00' })
    await show(createElement(Jobs))
    expect(tabTexts()).toEqual(['마감일 있는 공고2', '상시 채용3', '마감된 공고2'])
    expect(current()).toBe('마감일 있는 공고2')
    expect(titles()).toEqual(['d1', 'd2'])
    await go(tabs()[1]!.getAttribute('href')!)
    expect((window.location.pathname + window.location.search)).toBe('/jobs?tab=always')
    expect(titles()).toEqual(['a1', 'a2', 'a3'])
    await go(tabs()[2]!.getAttribute('href')!)
    expect((window.location.pathname + window.location.search)).toBe('/jobs?tab=closed')
    expect(titles()).toEqual(['flag', 'soon'])
    expect(box.textContent).not.toContain('마감 뒤 30일')
    expect(box.querySelector('.list-foot')!.textContent).toContain('마지막 갱신')
    expect(box.querySelector('.closed-head')).toBeNull()
  })

  it('마감 탭은 최근 마감 먼저이고, 마감 30일이 지난 공고는 빠져요', async () => {
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)
    useJobs([job('old', { deadline: day(10) }), job('gone', { deadline: day(40) }), job('recent', { deadline: day(3) })])
    window.history.pushState(null, '', '/jobs?tab=closed'); window.dispatchEvent(new PopStateEvent('popstate'))
    await show(createElement(Jobs))
    expect([...box.querySelectorAll('.info-card .ic-title a')].map((a) => a.getAttribute('href'))).toEqual(['/jobs/recent', '/jobs/old'])
    expect(tabTexts()[2]).toBe('마감된 공고2')
  })

  it('탭을 바꾸면 필터·검색은 남고 1쪽이에요. 건수는 필터·검색을 적용해요', async () => {
    useJobs(jobs)
    await show(createElement(Jobs))
    await go('/jobs?career=intern&page=2')
    expect(tabTexts()).toEqual(['마감일 있는 공고1', '상시 채용1', '마감된 공고1'])
    expect(tabs().map((a) => a.getAttribute('href'))).toEqual(['/jobs?career=intern', '/jobs?tab=always&career=intern', '/jobs?tab=closed&career=intern'])
    await go('/jobs?tab=always&q=%EA%B2%B0%EC%A0%9C')
    expect(tabTexts()).toEqual(['마감일 있는 공고0', '상시 채용1', '마감된 공고0'])
    expect(titles()).toEqual(['a1'])
    await type('')
    expect((window.location.pathname + window.location.search)).toBe('/jobs?tab=always')
    await openFilter('경력')
    expect([...box.querySelectorAll('.dfilter-panel label')].map((l) => l.textContent)).toEqual(['인턴1', '신입2', '경력0', '경력무관0'])
    await click(option('인턴'))
    expect((window.location.pathname + window.location.search)).toBe('/jobs?tab=always&career=intern')
    await click(button('모두 지우기'))
    expect((window.location.pathname + window.location.search)).toBe('/jobs?tab=always')
  })

  it.each(['always', 'closed'])('쪽 번호 링크가 %s 탭을 유지해요', async (tab) => {
    useJobs(Array.from({ length: 12 }, (_, i) => job(`p${i}`, { deadline: undefined, recruitClosed: tab === 'closed' })))
    window.history.pushState(null, '', `/jobs?tab=${tab}`); window.dispatchEvent(new PopStateEvent('popstate'))
    await show(createElement(Jobs))
    expect(box.querySelector('.pager a[aria-label="다음"]')!.getAttribute('href')).toBe(`/jobs?tab=${tab}&page=2`)
  })

  it.each([
    ['/jobs', job('a', { deadline: undefined }), '마감일 있는 공고가 아직 없어요'],
    ['/jobs?tab=always', job('d', {}), '상시 채용공고가 아직 없어요'],
    ['/jobs?tab=closed', job('d', {}), '마감된 공고가 아직 없어요'],
  ])('%s 탭이 비면 빈 상태를 안내해요', async (hash, only, message) => {
    useJobs([only])
    window.history.pushState(null, '', hash); window.dispatchEvent(new PopStateEvent('popstate'))
    await show(createElement(Jobs))
    expect(box.textContent).toContain(message)
    expect(box.textContent).not.toContain('고른 조건에 맞는')
  })

  it('표 보기도 탭별로 나뉘고 구분 줄이 없어요. 상시 탭의 마감 열은 모두 "상시"예요', async () => {
    useJobs(jobs)
    localStorage.setItem('aha:view:jobs', 'table')
    window.history.pushState(null, '', '/jobs?tab=always'); window.dispatchEvent(new PopStateEvent('popstate'))
    await show(createElement(Jobs))
    const dday = () => [...box.querySelectorAll('tbody .dday')].map((d) => d.textContent)
    expect(dday()).toEqual(['상시', '상시', '상시'])
    await go('/jobs?tab=closed')
    expect(dday()).toEqual(['마감', '마감'])
    expect(box.querySelector('tr.group')).toBeNull()
    localStorage.clear()
  })
})

describe('정렬', () => {
  // AHA-23: 사용자 화면에 최신 업로드순 정렬을 추가해요. 기본은 마감 임박순(JOB-01)이에요
  const jobs = [
    job('a', { deadline: '2099-06-01', postedAt: '2026-12-01T09:00:00+09:00' }),
    job('b', { deadline: '2099-12-01', postedAt: '2026-12-20T09:00:00+09:00' }),
    job('c', { deadline: '2026-12-25', postedAt: '2026-12-10T09:00:00+09:00' }),
  ]
  const ordered = () => [...box.querySelectorAll('.info-card .ic-title a')].map((a) => a.getAttribute('href')!.split('/').pop())
  const sortButton = () => box.querySelector<HTMLButtonElement>('button[aria-label="정렬"]')!

  it('기본은 마감 임박순이고, 고르면 최신 업로드순으로 바뀌고 주소에 남아요', async () => {
    useJobs(jobs)
    await show(createElement(Jobs))
    expect(sortButton().textContent).toBe('마감 임박순')
    expect(ordered()).toEqual(['c', 'a', 'b'])
    await settle(async () => { sortButton().click() })
    await settle(async () => { [...box.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === '최신 업로드순')!.click() })
    expect(query().get('sort')).toBe('latest')
    expect(sortButton().textContent).toBe('최신 업로드순')
    expect(ordered()).toEqual(['b', 'c', 'a'])
    await go('/jobs')
    expect(sortButton().textContent).toBe('마감 임박순')
    expect(ordered()).toEqual(['c', 'a', 'b'])
  })
})

describe('회사 칸', () => {
  it('목록·상세에 로고나 첫 글자 칸이 없고 회사명만 보여요', async () => {
    useJobs([job('a', { company: '(주)가나' })])
    for (const el of [createElement(Jobs), createElement(JobDetail, { id: 'a' })]) {
      await show(el)
      expect(box.querySelector('.ic-logo, .info-card img, .doc-kicker img')).toBeNull()
      expect(box.textContent).toContain('(주)가나')
    }
  })
})

describe('도메인 태그', () => {
  const tags = () => [...box.querySelectorAll('.tag-domain')].map((t) => t.textContent)
  const jobs = [job('a', { domain: 'finance' }), job('b', { domain: 'etc' }), job('c', { domain: '' }), job('d', { domain: 'edutech' })]
  const scraps: Db['scraps'] = jobs.map((j) => ({ userId: ME_ID, type: 'job', targetId: j.id, at: '2026-12-10T09:00:00+09:00' }))

  it.each([
    ['목록', () => createElement(Jobs)],
    ['홈', () => createElement(Home)],
    ['마이페이지 스크랩', () => createElement(MyPage, { path: '/me/scraps/jobs' })],
  ])('%s: 필터와 같은 한글 이름으로 보여 주고, 기타·빈 값은 안 보여요', async (_name, el) => {
    useJobs(jobs, { scraps })
    await show(el())
    expect(tags().sort()).toEqual(['금융', '에듀테크'])
  })
})

describe('메뉴 이름', () => {
  it('목록 화면 제목은 "채용공고"예요', async () => {
    useJobs([])
    await show(createElement(Jobs))
    expect(box.querySelector('h1')!.textContent).toBe('채용공고')
  })
})
