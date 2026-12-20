import { act as settle, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSeed, ME_ID, type Db } from '../mock'
import Home from './Home'

// SPEC HOME-01: 넓은 화면의 홈 카드는 높이에 들어가는 만큼(최소 5개), 세로로 쌓이는 폭은 5개
const h = vi.hoisted(() => ({ store: {} as Record<string, unknown> }))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store, SIGNUP_KEY: 'aha:signup' }))
vi.mock('../components/Ui', () => ({ useUi: () => ({ toast: vi.fn(), gate: vi.fn() }) }))

let root: Root
let box: HTMLElement
let listHeight = 0
let stacked = false
let resize: () => void = () => {}
const rows = () => [...box.querySelectorAll('.home-card .hl')].map((ul) => ul.children.length)

/** 게시판·채용·소식 각각 n개 */
function useCounts(n: number) {
  const seed = createSeed()
  const many = <T extends { id: string }>(x: T, over: Partial<T> = {}) => Array.from({ length: n }, (_, i) => ({ ...x, ...over, id: `${x.id}-${i}` }))
  const db: Db = {
    ...seed,
    posts: many(seed.posts[0]!, { pinned: false, deletedAt: undefined }),
    jobs: many(seed.jobs[0]!, { hidden: false, deadline: undefined, recruitClosed: false }),
    news: many(seed.news[0]!, { hidden: false }),
  }
  h.store = { db, state: 'approved', me: db.users.find((u) => u.id === ME_ID)! }
}
const show = () => settle(async () => root.render(createElement(Home)))

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => {
  stacked = false
  listHeight = 64 * 9 + 40
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.tagName === 'LI' ? 64 : 0 })
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => listHeight)
  const style = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => Object.assign(style(el), { overflowY: stacked ? 'visible' : 'hidden' }))
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: () => void) { const all = resize; resize = () => { all(); cb() } }
    observe() {}
    disconnect() {}
  })
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); resize = () => {}; vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('홈 카드 행 수', () => {
  it('세 카드 모두 높이에 온전히 들어가는 만큼 보여 주고, 크기가 바뀌면 다시 계산해요', async () => {
    useCounts(20)
    await show()
    expect(rows()).toEqual([9, 9, 9])
    listHeight = 64 * 12
    await settle(async () => resize())
    expect(rows()).toEqual([12, 12, 12])
  })

  it('낮아도 5개는 보여 주고, 세로로 쌓이는 폭은 5개예요', async () => {
    useCounts(20)
    listHeight = 100
    await show()
    expect(rows()).toEqual([5, 5, 5])
    listHeight = 64 * 12
    stacked = true
    await settle(async () => resize())
    expect(rows()).toEqual([5, 5, 5])
  })

  it('데이터가 모자라면 있는 만큼만 보여 줘요', async () => {
    useCounts(3)
    await show()
    expect(rows()).toEqual([3, 3, 3])
  })
})
