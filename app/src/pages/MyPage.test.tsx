import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { ADMIN_ID, createSeed } from '../mock'
import MyPage from './MyPage'

const h = vi.hoisted(() => ({ store: {} as Record<string, unknown>, logout: vi.fn() }))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store }))
vi.mock('../components/Layout', () => ({ useLogout: () => h.logout }))
vi.mock('../components/Ui', () => ({ useUi: () => ({ toast: vi.fn() }) }))
let root: Root
let box: HTMLElement
beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => {
  const db = createSeed()
  h.store = { db, me: db.users.find((u) => u.id === ADMIN_ID), state: 'admin', act: { setScrap: vi.fn(async () => {}) } }
  box = document.body.appendChild(document.createElement('div')); root = createRoot(box)
})
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.clearAllMocks() })
const show = async (path: string) => settle(async () => root.render(<MyPage path={path} />))

it('모바일 첫 화면 메뉴가 프로필·각 스크랩·내 활동의 개별 주소로 연결돼요', async () => {
  await show('/me')
  const home = box.querySelector('.my-root .my-mobile-home')!
  expect(home.querySelector('.my-summary')!.textContent).toContain('노은재')
  expect([...home.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
    '#/me/profile', '#/me/profile/edit', '#/me/withdraw', '#/me/scraps', '#/me/scraps/jobs', '#/me/scraps/news', '#/me/activity',
  ])
  await settle(async () => (home.querySelector('button') as HTMLButtonElement).click())
  expect(h.logout).toHaveBeenCalledOnce()
})

it.each([
  ['/me/scraps', '스크랩한 글'], ['/me/scraps/jobs', '스크랩한 채용 공고'],
  ['/me/scraps/news', '스크랩한 소식'], ['/me/activity', '내가 쓴 글·댓글'],
])('하위 화면 %s는 선택한 제목과 마이페이지 복귀 링크를 보여요', async (path, title) => {
  await show(path)
  expect(box.querySelector('.my-mobile-home')).toBeNull()
  expect(box.querySelector('.my-sub .my-mobile-title')!.textContent).toBe(title)
  expect(box.querySelector('.my-back')!.getAttribute('href')).toBe('#/me')
})

it('내 프로필은 별도 화면에서 전체 카드와 수정 링크를 보여요', async () => {
  await show('/me/profile')
  expect(box.querySelector('.my-profile .member-card')!.textContent).toContain('서울특별시')
  expect(box.querySelector('.my-side a')!.getAttribute('href')).toBe('#/me/profile/edit')
  expect(box.querySelector('.my-mobile-home')).toBeNull()
})

it('승인 대기 강사에게는 프로필 메뉴와 대기 안내만 제공해요', async () => {
  const db = createSeed()
  h.store = { ...h.store, db, me: db.users.find((u) => u.id === 'i02'), state: 'pending' }
  await show('/me')
  expect(box.querySelector('.my-pending')!.textContent).toContain('승인')
  expect(box.querySelectorAll('.my-menu a')).toHaveLength(2)
  expect(box.querySelector('.my-summary')!.textContent).toContain('여해솔')
})
