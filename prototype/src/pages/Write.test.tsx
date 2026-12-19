import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createSeed, ME_ID } from '../mock'
import Write from './Write'

// SPEC 3절 "작성 중 나가기": 글쓰기에서 쓰던 중 메뉴·뒤로 가기로 주소가 바뀌면 먼저 물어요(useLeaveGuard)
const h = vi.hoisted(() => ({
  store: {} as Record<string, unknown>,
  ui: { toast: vi.fn(), gate: vi.fn(), confirm: vi.fn(), member: vi.fn() },
}))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store, SIGNUP_KEY: 'aha:signup' }))
vi.mock('../components/Ui', () => ({ useUi: () => h.ui }))
// 편집기는 이 테스트와 상관없어서 빈 칸으로 둬요
vi.mock('../components/RichEditor', () => ({ default: () => null }))

let root: Root
let box: HTMLElement
const hop = () => settle(async () => { await new Promise((r) => setTimeout(r, 20)) })

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => {
  const db = createSeed()
  h.store = { db, state: 'member', me: db.users.find((u) => u.id === ME_ID), act: { createPost: vi.fn(), updatePost: vi.fn() } }
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.clearAllMocks() })

it('제목을 쓰다가 다른 주소로 가면 주소를 되돌리고 나가기 확인을 띄워요', async () => {
  window.location.hash = '#/board/new'
  await hop()
  const route = { path: '/board/new', query: new URLSearchParams(), href: '/board/new' }
  await settle(async () => root.render(<Write route={route} />))
  const title = box.querySelector<HTMLInputElement>('#tt')!
  await settle(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, '쓰던 제목')
    title.dispatchEvent(new Event('input', { bubbles: true }))
  })
  window.location.hash = '#/jobs'
  await hop()
  expect(window.location.hash).toBe('#/board/new')
  expect(h.ui.confirm).toHaveBeenCalledTimes(1)
  expect(h.ui.confirm.mock.calls[0]![0]).toMatchObject({ title: '작성 중인 내용이 사라져요. 나갈까요?', ok: '나가기' })
})

it('아무것도 쓰지 않았으면 묻지 않고 나가요', async () => {
  window.location.hash = '#/board/new'
  await hop()
  const route = { path: '/board/new', query: new URLSearchParams(), href: '/board/new' }
  await settle(async () => root.render(<Write route={route} />))
  window.location.hash = '#/jobs'
  await hop()
  expect(window.location.hash).toBe('#/jobs')
  expect(h.ui.confirm).not.toHaveBeenCalled()
})
