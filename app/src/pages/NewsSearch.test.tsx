import { act as settle, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRoute } from '../lib/router'
import { createSeed, ME_ID, type Db, type News as NewsItem } from '../mock'
import { News } from './Feeds'

// 소식 목록: 전체 탭은 전부 최신순 · 검색 · 뉴스레터(매체) 필터 (AHA-65)
const h = vi.hoisted(() => ({
  store: {} as Record<string, unknown>,
  ui: { toast: vi.fn(), gate: vi.fn(), confirm: vi.fn(), openMember: vi.fn() },
}))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store, SIGNUP_KEY: 'aha:signup' }))
vi.mock('../components/Ui', () => ({ useUi: () => h.ui }))
vi.mock('../lib/analytics', async (orig) => ({ ...(await orig<typeof import('../lib/analytics')>()), track: vi.fn() }))

let root: Root
let box: HTMLElement
const NewsPage = () => createElement(News, { route: useRoute() })
const show = async (hash: string) => {
  window.history.pushState(null, '', hash); window.dispatchEvent(new PopStateEvent('popstate'))
  await settle(async () => root.render(createElement(NewsPage)))
}
const typeInto = (el: HTMLInputElement, value: string) => settle(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const click = (el: Element | null | undefined) => settle(async () => { (el as HTMLElement).click() })
const searchInput = () => box.querySelector<HTMLInputElement>('.search input')!
const outletButton = () => box.querySelector<HTMLButtonElement>('button[aria-label="뉴스레터·매체"]')!
const optionLabels = () => [...box.querySelectorAll('[role="option"]')].map((o) => o.textContent)
const chooseOutlet = async (name: string) => { if (!box.querySelector('[role="listbox"]')) await click(outletButton()); await click([...box.querySelectorAll('[role="option"]')].find((o) => o.textContent === name)) }
const titles = () => [...box.querySelectorAll('.info-card h3')].map((n) => n.textContent?.replace('NEW', ''))
const query = () => new URLSearchParams(window.location.search.slice(1))

const item = (i: number, over: Partial<NewsItem>): NewsItem => ({
  ...createSeed().news[0]!, id: `n${i}`, category: 'fintech', title: `일반 소식 ${i}`, outlet: '코인바이트', summary: undefined, hidden: false, deletedAt: undefined,
  publishedAt: new Date(Date.UTC(2026, 11, 20 - i)).toISOString(), collectedAt: '2026-12-01T00:00:00.000Z', ...over,
})
const NEWS = [
  item(0, { title: 'Neon 모델 비교', outlet: 'GeekNews', category: 'ai' }),
  ...Array.from({ length: 5 }, (_, i) => item(i + 1, { category: 'dev', outlet: 'GeekNews', title: `개발 글 ${i}` })),
  ...Array.from({ length: 5 }, (_, i) => item(i + 6, { category: 'ai', outlet: '요즘IT', title: `AI 글 ${i}` })),
  item(11, { title: '테더 시총', outlet: '데일리바이트' }),
]

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  window.scrollTo = () => {}
})
beforeEach(() => {
  localStorage.clear()
  window.matchMedia = (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
  const db: Db = { ...createSeed(), news: NEWS, scraps: [] }
  h.store = { db, state: 'approved', me: db.users.find((u) => u.id === ME_ID)!, mode: 'demo', act: { setScrap: vi.fn(async () => {}) } }
})
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.clearAllMocks() })

describe('소식 목록', () => {
  it('전체 탭은 개발·AI를 포함해 모든 소식을 최신순으로 보여 준다', async () => {
    await show('/news')
    expect(titles()).toHaveLength(10)
    await show('/news?page=2')
    expect(titles()).toHaveLength(2)
    await show('/news')
    expect(titles()[0]).toBe('Neon 모델 비교')
  })

  it('검색어를 두 글자 이상 넣으면 제목에서 찾고 주소에 남긴다', async () => {
    await show('/news')
    await typeInto(searchInput(), 'neon')
    expect(titles()).toEqual(['Neon 모델 비교'])
    expect(query().get('q')).toBe('neon')
  })

  it('한 글자는 걸러지지 않고 안내만 보인다', async () => {
    await show('/news')
    await typeInto(searchInput(), '테')
    expect(titles()).toHaveLength(10)
    expect(box.textContent).toContain('두 글자 이상 입력해 주세요')
  })

  it('뉴스레터(매체)를 고르면 그 매체 글만 보이고 주소에 남는다', async () => {
    await show('/news')
    await click(outletButton())
    expect(optionLabels()).toEqual(['뉴스레터·매체 전체', '데일리바이트', '요즘IT', 'GeekNews'])
    await chooseOutlet('요즘IT')
    expect(titles()).toHaveLength(5)
    expect(query().get('outlet')).toBe('요즘IT')
  })

  it('분류 탭 링크는 검색어와 매체 선택을 유지한다', async () => {
    await show('/news?q=neon&outlet=GeekNews')
    const href = box.querySelector<HTMLAnchorElement>('nav[aria-label="분류"] a:nth-child(2)')!.getAttribute('href')!
    expect(href).toContain('category=fintech')
    expect(href).toContain('q=neon')
    expect(href).toContain('outlet=GeekNews')
  })

  it('결과가 없으면 안내와 지우기 버튼을 보여 주고, 누르면 전체로 돌아온다', async () => {
    await show('/news?q=없는검색어')
    expect(box.textContent).toContain('검색 결과가 없어요')
    await click([...box.querySelectorAll('button')].find((b) => b.textContent === '검색 지우기'))
    expect(titles()).toHaveLength(10)
    expect(query().get('q')).toBeNull()
  })
})
