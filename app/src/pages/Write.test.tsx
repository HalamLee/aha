import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createSeed, ME_ID } from '../mock'
import Write from './Write'

// SPEC 3절 "작성 중 나가기": 글쓰기에서 쓰던 중 메뉴·뒤로 가기로 주소가 바뀌면 먼저 물어요(useLeaveGuard)
const h = vi.hoisted(() => ({
  store: {} as Record<string, unknown>,
  body: { html: '<p>본문</p>', length: 2 },
  ui: { toast: vi.fn(), gate: vi.fn(), confirm: vi.fn(), member: vi.fn() },
}))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store, SIGNUP_KEY: 'aha:signup' }))
vi.mock('../components/Ui', () => ({ useUi: () => h.ui }))
// 편집기 대신 누르면 본문이 채워지는 버튼
vi.mock('../components/RichEditor', () => ({
  default: ({ onChange }: { onChange: (html: string, n: number, text: boolean) => void }) =>
    <button type="button" id="bd" onClick={() => onChange(h.body.html, h.body.length, true)}>본문 채우기</button>,
}))

let root: Root
let box: HTMLElement
const hop = () => settle(async () => { await new Promise((r) => setTimeout(r, 20)) })

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => {
  h.body = { html: '<p>본문</p>', length: 2 }
  const db = createSeed()
  h.store = { db, state: 'member', me: db.users.find((u) => u.id === ME_ID), act: { createPost: vi.fn(), updatePost: vi.fn() } }
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.clearAllMocks() })

it('제목을 쓰다가 다른 주소로 가면 주소를 되돌리고 나가기 확인을 띄워요', async () => {
  window.history.pushState(null, '', '/board/new'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  const route = { path: '/board/new', query: new URLSearchParams(), href: '/board/new' }
  await settle(async () => root.render(<Write route={route} />))
  const title = box.querySelector<HTMLInputElement>('#tt')!
  await settle(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, '쓰던 제목')
    title.dispatchEvent(new Event('input', { bubbles: true }))
  })
  window.history.pushState(null, '', '/jobs'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  expect((window.location.pathname + window.location.search)).toBe('/board/new')
  expect(h.ui.confirm).toHaveBeenCalledTimes(1)
  expect(h.ui.confirm.mock.calls[0]![0]).toMatchObject({ title: '작성 중인 내용이 사라져요. 나갈까요?', ok: '나가기' })
})

it('아무것도 쓰지 않았으면 묻지 않고 나가요', async () => {
  window.history.pushState(null, '', '/board/new'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  const route = { path: '/board/new', query: new URLSearchParams(), href: '/board/new' }
  await settle(async () => root.render(<Write route={route} />))
  window.history.pushState(null, '', '/jobs'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  expect((window.location.pathname + window.location.search)).toBe('/jobs')
  expect(h.ui.confirm).not.toHaveBeenCalled()
})

it('주소로 카테고리만 골라진 빈 글쓰기(관리자 문의)는 묻지 않고 나가요', async () => {
  window.history.pushState(null, '', '/board/new?category=ask'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  const route = { path: '/board/new', query: new URLSearchParams('category=ask'), href: '/board/new?category=ask' }
  await settle(async () => root.render(<Write route={route} />))
  window.history.pushState(null, '', '/jobs'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  expect((window.location.pathname + window.location.search)).toBe('/jobs')
  expect(h.ui.confirm).not.toHaveBeenCalled()
})

it('등록 요청 중에는 [등록]이 잠겨서 한 번만 보내요', async () => {
  let done!: (id: string) => void
  const createPost = vi.fn(() => new Promise<string>((r) => { done = r }))
  Object.assign(h.store.act as object, { createPost })
  window.history.pushState(null, '', '/board/new?category=free'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  const route = { path: '/board/new', query: new URLSearchParams('category=free'), href: '/board/new?category=free' }
  await settle(async () => root.render(<Write route={route} />))
  const title = box.querySelector<HTMLInputElement>('#tt')!
  await settle(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, '모임 해요')
    title.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle(async () => box.querySelector<HTMLButtonElement>('#bd')!.click())
  const send = [...box.querySelectorAll('button')].find((b) => b.textContent === '등록')!
  await settle(async () => send.click())
  expect(send.disabled).toBe(true)
  await settle(async () => send.click())
  expect(createPost).toHaveBeenCalledTimes(1)
  await settle(async () => done('p-new'))
})

it.each([false, true])('색 구간이 많아 저장 HTML이 길면 안내하고, 합칠 수 있으면 저장해요(압축 가능: %s)', async (compressible) => {
  const createPost = vi.fn(() => Promise.resolve('p-new'))
  Object.assign(h.store.act as object, { createPost })
  h.body = compressible
    ? { html: '<p>' + '<span class="rte-c-red"><span class="rte-h-yellow">가</span></span>나'.repeat(900) + '</p>', length: 1800 }
    : { html: '<p>' + '<span class="rte-c-red rte-h-yellow">가</span>나'.repeat(1400) + '</p>', length: 2800 }
  expect(h.body.html.length).toBeGreaterThan(60000)
  window.history.pushState(null, '', '/board/new?category=free'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  await settle(async () => root.render(<Write route={{ path: '/board/new', query: new URLSearchParams('category=free'), href: '/board/new' }} />))
  const title = box.querySelector<HTMLInputElement>('#tt')!
  await settle(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, '색깔 글')
    title.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle(async () => box.querySelector<HTMLButtonElement>('#bd')!.click())
  const send = [...box.querySelectorAll('button')].find((b) => b.textContent === '등록')!
  await settle(async () => send.click())
  if (compressible) {
    expect(createPost).toHaveBeenCalledWith(expect.objectContaining({ body: '<p>' + '<span class="rte-c-red rte-h-yellow">가</span>나'.repeat(900) + '</p>' }))
  } else {
    expect(createPost).not.toHaveBeenCalled()
    expect(h.ui.toast).toHaveBeenCalledWith(expect.stringContaining('서식'))
    expect(window.location.pathname).toBe('/board/new')
  }
})

it('크기를 지정한 표 10개가 HTML 상한을 넘으면 표 크기를 줄이라고 알려요', async () => {
  const createPost = vi.fn(() => Promise.resolve('p-new'))
  Object.assign(h.store.act as object, { createPost })
  const sizedTable = '<table><tbody>' + ('<tr>' + '<td style="width: 120px; height: 60px"><p>가</p></td>'.repeat(6) + '</tr>').repeat(10) + '</tbody></table>'
  h.body = { html: sizedTable.repeat(20), length: 1200 }
  expect(h.body.html.length).toBeGreaterThan(60000)
  window.history.pushState(null, '', '/board/new?category=free'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  await settle(async () => root.render(<Write route={{ path: '/board/new', query: new URLSearchParams('category=free'), href: '/board/new' }} />))
  const title = box.querySelector<HTMLInputElement>('#tt')!
  await settle(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, '표가 많은 글')
    title.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle(async () => box.querySelector<HTMLButtonElement>('#bd')!.click())
  const send = [...box.querySelectorAll('button')].find((b) => b.textContent === '등록')!
  await settle(async () => send.click())
  expect(createPost).not.toHaveBeenCalled()
  expect(h.ui.toast).toHaveBeenCalledWith(expect.stringContaining('표 크기'))
  expect(window.location.pathname).toBe('/board/new')
})
