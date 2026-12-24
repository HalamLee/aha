import { act as settle, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRoute } from '../lib/router'
import { createSeed, ME_ID, type Db, type Job, type News as NewsItem } from '../mock'
import { Jobs, News } from './Feeds'

// SPEC JOB-01·NEWS-01: 카드 보기 / 표 보기 전환, 표 보기의 한 페이지 개수
const h = vi.hoisted(() => ({
  store: {} as Record<string, unknown>,
  ui: { toast: vi.fn(), gate: vi.fn(), confirm: vi.fn(), openMember: vi.fn() },
}))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store, SIGNUP_KEY: 'aha:signup' }))
vi.mock('../components/Ui', () => ({ useUi: () => h.ui }))
vi.mock('../lib/analytics', async (orig) => ({ ...(await orig<typeof import('../lib/analytics')>()), track: vi.fn() }))

let root: Root
let box: HTMLElement
let narrow = false
const setScrap = vi.fn(async () => {})
const NewsPage = () => createElement(News, { route: useRoute() })
const show = async (page: 'jobs' | 'news', hash = `/${page}`) => {
  window.history.pushState(null, '', hash); window.dispatchEvent(new PopStateEvent('popstate'))
  await settle(async () => root.render(createElement(page === 'jobs' ? Jobs : NewsPage)))
}
const remount = async (page: 'jobs' | 'news') => {
  await settle(async () => root.unmount())
  root = createRoot(box)
  await show(page)
}
const click = (el: Element | null | undefined) => settle(async () => { (el as HTMLElement).click() })
const viewButton = (name: '카드 보기' | '표 보기') => box.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)
const sizeButton = () => box.querySelector<HTMLButtonElement>('button[aria-label="한 페이지에 볼 개수"]')
const pick = async (value: string) => {
  await click(sizeButton())
  await click([...box.querySelectorAll('[role="option"]')].find((o) => o.textContent === `${value}개씩`))
}
const rows = () => [...box.querySelectorAll('tbody tr')].filter((tr) => tr.querySelector('td'))
const cards = () => box.querySelectorAll('.info-card')
const heads = () => [...box.querySelectorAll('thead th')].map((th) => th.textContent)
const query = () => new URLSearchParams(window.location.search.slice(1))

const job = (i: number, over: Partial<Job> = {}): Job => ({
  id: `j${i}`, platform: 'wanted', company: `회사${i}`, title: `공고 ${i}`, role: 'pm_po', career: 'new', location: '서울', domain: 'fintech', deadline: '2099-12-31',
  url: `https://example.com/${i}`, content: '본문', postedAt: '2026-12-01T09:00:00+09:00', collectedAt: '2026-12-01T09:00:00+09:00', hidden: false, ...over,
})
const JOBS = Array.from({ length: 25 }, (_, i) => job(i))
const newsItem = (i: number): NewsItem => ({ ...createSeed().news[0]!, id: `n${i}`, category: i % 2 ? 'pm' : 'fintech', title: `소식 ${i}`, outlet: '매체', hidden: false, deletedAt: undefined })
const NEWS = Array.from({ length: 30 }, (_, i) => newsItem(i))

function useData(extra: Partial<Db> = {}) {
  const db: Db = { ...createSeed(), jobs: JOBS, news: NEWS, scraps: [], ...extra }
  h.store = { db, state: 'approved', me: db.users.find((u) => u.id === ME_ID)!, mode: 'demo', act: { setScrap } }
}

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  window.scrollTo = () => {}
})
beforeEach(() => {
  localStorage.clear()
  narrow = false
  window.matchMedia = ((q: string) => ({ matches: narrow && q === '(max-width: 767px)', addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
  useData()
})
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.clearAllMocks() })

describe('채용공고 표 보기', () => {
  it('기본은 카드 10개이고 개수 선택은 없어요. 표로 바꾸면 1쪽부터 20개를 보여 주고 기억해요', async () => {
    await show('jobs', '/jobs?page=2')
    expect(viewButton('카드 보기')!.getAttribute('aria-pressed')).toBe('true')
    expect(cards()).toHaveLength(10)
    expect(sizeButton()).toBeNull()
    await click(viewButton('표 보기'))
    expect(viewButton('표 보기')!.getAttribute('aria-pressed')).toBe('true')
    expect(query().get('page')).toBeNull()
    expect(heads()).toEqual(['회사', '공고 제목', '직무', '경력', '도메인', '근무지', '마감', '스크랩'])
    expect(rows()).toHaveLength(20)
    expect(cards()).toHaveLength(0)
    expect(sizeButton()!.textContent).toBe('20개씩')
    await click(sizeButton())
    expect([...box.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual(['10개씩', '20개씩', '50개씩', '100개씩'])
    await click(sizeButton())
    await remount('jobs')
    expect(rows()).toHaveLength(20)
  })

  it('쪽 수는 고른 개수로 계산하고, 개수를 바꾸면 1쪽으로 가며 기억해요', async () => {
    await show('jobs')
    await click(viewButton('표 보기'))
    await show('jobs', '/jobs?page=2')
    expect(rows()).toHaveLength(5)
    expect(box.querySelectorAll('.pager a:not([aria-label])')).toHaveLength(2)
    await pick('10')
    expect(query().get('page')).toBeNull()
    expect(rows()).toHaveLength(10)
    expect(box.querySelectorAll('.pager a:not([aria-label])')).toHaveLength(3)
    await pick('50')
    expect(rows()).toHaveLength(25)
    expect(box.querySelector('.pager')).toBeNull()
    await remount('jobs')
    expect(sizeButton()!.textContent).toBe('50개씩')
    await click(viewButton('카드 보기'))
    expect(cards()).toHaveLength(10)
  })

  it('행을 누르면 상세로 가고, 스크랩 버튼은 상세로 가지 않아요. 검색과 함께 동작해요', async () => {
    useData({ jobs: [job(1, { domain: 'etc', location: '' }), job(2, { title: '결제 기획', recruitClosed: true })] })
    localStorage.setItem('aha:view:jobs', 'table')
    await show('jobs')
    await click(rows()[0]!.querySelector('button[aria-label="스크랩"]'))
    expect(setScrap).toHaveBeenCalledWith('job', 'j1', true)
    expect((window.location.pathname + window.location.search)).toBe('/jobs')
    await click(rows()[0]!.querySelector('td'))
    expect((window.location.pathname + window.location.search)).toBe('/jobs/j1')
    await show('jobs', '/jobs?tab=closed&q=%EA%B2%B0%EC%A0%9C')
    expect(rows()).toHaveLength(1)
    expect(rows()[0]!.querySelector('a')!.getAttribute('href')).toBe('/jobs/j2')
  })

  it('767px 이하에서는 전환 버튼 없이 카드만 보여요', async () => {
    narrow = true
    localStorage.setItem('aha:view:jobs', 'table')
    await show('jobs')
    expect(viewButton('표 보기')).toBeNull()
    expect(sizeButton()).toBeNull()
    expect(box.querySelector('table')).toBeNull()
    expect(cards()).toHaveLength(10)
  })
})

describe('소식 표 보기', () => {
  it('채용공고와 따로 기억하고, 분류 탭·쪽·개수가 함께 동작해요', async () => {
    localStorage.setItem('aha:view:jobs', 'table')
    localStorage.setItem('aha:size:jobs', '100')
    await show('news')
    expect(cards()).toHaveLength(10)
    await click(viewButton('표 보기'))
    expect(heads()).toEqual(['분류', '제목', '매체', '발행일', '스크랩'])
    expect(rows()).toHaveLength(20)
    await show('news', '/news?category=pm&page=2')
    await pick('10')
    expect(query().get('category')).toBe('pm')
    expect(query().get('page')).toBeNull()
    expect(rows()).toHaveLength(10)
    expect(box.querySelector('.pager a[aria-label="다음"]')!.getAttribute('href')).toBe('/news?category=pm&page=2')
    expect(localStorage.getItem('aha:view:jobs')).toBe('table')
    expect(localStorage.getItem('aha:size:jobs')).toBe('100')
  })

  it('행을 누르면 상세로 가고, 스크랩은 그대로 눌려요', async () => {
    localStorage.setItem('aha:view:news', 'table')
    await show('news')
    await click(rows()[0]!.querySelector('button[aria-label="스크랩"]'))
    expect(setScrap).toHaveBeenCalledOnce()
    expect((window.location.pathname + window.location.search)).toBe('/news')
    const href = rows()[0]!.querySelector('a')!.getAttribute('href')!
    await click(rows()[0]!.querySelector('td'))
    expect((window.location.pathname + window.location.search)).toBe(href)
  })
})
