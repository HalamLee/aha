import { act as settle, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOGO_HOSTS } from '../lib/imageUrls'
import { createSeed, ME_ID, type Db, type Job } from '../mock'
import { JobDetail } from './FeedDetail'
import { Jobs } from './Feeds'
import Home from './Home'
import MyPage from './MyPage'

// SPEC JOB-01·04: 경력·도메인 필터, 회사명·제목 검색, 회사 로고, 도메인 태그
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
const go = (hash: string) => settle(async () => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')) })

const LOGO = `https://${LOGO_HOSTS[0]}/logo/a.png`
const job = (id: string, over: Partial<Job>): Job => ({
  id, platform: 'wanted', company: `회사${id}`, title: `공고 ${id}`, role: 'pm_po', career: 'new', location: '서울', domain: 'fintech',
  url: `https://example.com/${id}`, content: '본문', postedAt: '2026-12-01T09:00:00+09:00', collectedAt: '2026-12-01T09:00:00+09:00', hidden: false, ...over,
})

function useJobs(jobs: Job[], extra: Partial<Db> = {}) {
  const db: Db = { ...createSeed(), jobs, scraps: [], ...extra }
  h.store = { db, state: 'approved', me: db.users.find((u) => u.id === ME_ID)!, mode: 'demo', act: { setScrap: vi.fn(async () => {}), loadJob: vi.fn(async () => {}) } }
}

const CAREER_JOBS = [
  job('intern', { career: 'intern' }), job('new', { career: 'new' }), job('y1', { career: 'y1_3' }),
  job('y3', { career: 'y3_plus' }), job('check', { career: 'check' }), job('any', { career: 'any', domain: 'commerce' }),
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
const query = () => new URLSearchParams(window.location.hash.split('?')[1])

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  window.scrollTo = () => {}
})
beforeEach(() => { box = document.body.appendChild(document.createElement('div')); root = createRoot(box); window.location.hash = '#/jobs' })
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
    expect(window.location.hash).toBe('#/jobs')
    expect(titles()).toHaveLength(6)
  })

  it('주소의 모르는 값은 버려요', async () => {
    useJobs(CAREER_JOBS)
    window.location.hash = '#/jobs?career=intern,nope'
    await show(createElement(Jobs))
    expect(titles()).toEqual(['intern'])
  })
})

describe('검색', () => {
  const jobs = [
    job('a', { company: '(주)토스랩', title: '서비스 기획자' }),
    job('b', { company: '리디', title: 'Payment PM', career: 'y1_3' }),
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
    expect(window.location.hash).toBe('#/jobs')
  })

  it('필터·검색·쪽이 함께 남고, 검색을 바꾸면 1쪽이에요. 뒤로 가면 검색어가 돌아와요', async () => {
    useJobs(Array.from({ length: 25 }, (_, i) => job(`p${i}`, { title: `결제 기획 ${i}` })))
    window.location.hash = '#/jobs?career=new&q=%EA%B2%B0%EC%A0%9C&page=2'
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
    await go('#/jobs?q=%EA%B8%B0%ED%9A%8D')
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

    await go('#/jobs?career=intern&q=%ED%86%A0%EC%8A%A4')
    expect(box.textContent).toContain('검색 결과가 없어요')
    await click(button('필터 지우기'))
    expect(titles()).toEqual(['a', 'c'])
    expect(query().get('q')).toBe('토스')

    await go('#/jobs?career=intern')
    expect(box.textContent).toContain('고른 조건에 맞는 공고가 없어요')
  })
})

describe('회사 로고', () => {
  const logo = () => box.querySelector<HTMLImageElement>('.ic-logo img')

  it('목록·상세에 원본 주소로 보여 주고, 아하 주소를 보내지 않아요', async () => {
    useJobs([job('a', { company: '(주)가나', logoUrl: LOGO })])
    for (const el of [createElement(Jobs), createElement(JobDetail, { id: 'a' })]) {
      await show(el)
      expect(logo()!.getAttribute('src')).toBe(LOGO)
      expect(logo()!.getAttribute('referrerpolicy')).toBe('no-referrer')
    }
  })

  it('없거나, 허용 밖이거나, 못 불러오면 법인 표기를 뺀 첫 글자를 보여요', async () => {
    useJobs([job('a', { company: '(주)가나' }), job('b', { company: '㈜다라', logoUrl: 'https://evil.example.com/a.png' }), job('c', { company: '주식회사 마바', logoUrl: LOGO })])
    await show(createElement(Jobs))
    await settle(async () => { logo()!.dispatchEvent(new Event('error')) })
    expect(box.querySelectorAll('.ic-logo img')).toHaveLength(0)
    expect([...box.querySelectorAll('.ic-logo')].map((s) => s.textContent).sort()).toEqual(['가', '다', '마'])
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
