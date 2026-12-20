import { act as settle, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Avatar, Linkify } from '../components/bits'
import { useLeaveGuard } from '../lib/useLeaveGuard'
import { createSeed, ME_ID, type Db, type User } from '../mock'
import { displayName } from '../store/selectors'
import { Signup } from './Auth'
import { JobDetail } from './FeedDetail'
import { Jobs } from './Feeds'
import Home from './Home'
import { Members } from './Members'

const h = vi.hoisted(() => ({
  store: {} as Record<string, unknown>,
  ui: { toast: vi.fn(), gate: vi.fn(), confirm: vi.fn(), openMember: vi.fn() },
}))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store, SIGNUP_KEY: 'aha:signup' }))
vi.mock('../components/Ui', () => ({ useUi: () => h.ui }))

let root: Root
let box: HTMLElement
const show = (el: ReactElement) => settle(async () => root.render(el))
const click = (el: Element | null) => settle(async () => { (el as HTMLElement).click() })

function useAs(state: string, me: Partial<User> = {}, db: Db = createSeed()) {
  const user = { ...db.users.find((u) => u.id === ME_ID)!, ...me }
  h.store = { db, state, me: state === 'guest' ? undefined : user, act: { setScrap: vi.fn(async () => {}), loadJob: vi.fn(async () => {}) } }
  return db
}

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, IntersectionObserver: class { observe() {} disconnect() {} } })
  window.scrollTo = () => {}
  Element.prototype.scrollIntoView = () => {}
})
beforeEach(() => { box = document.body.appendChild(document.createElement('div')); root = createRoot(box); window.history.pushState(null, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.clearAllMocks() })

describe('채용', () => {
  it('프로필 미등록의 목록 책갈피는 저장하지 않고 등록 안내 창을 띄워요', async () => {
    useAs('noprofile')
    await show(createElement(Jobs))
    await click(box.querySelector('button[aria-label^="스크랩"]'))
    expect(h.ui.gate.mock.calls[0][0]).toBe('profile')
    expect((h.store.act as { setScrap: unknown }).setScrap).not.toHaveBeenCalled()
    expect(h.ui.toast).not.toHaveBeenCalled()
  })

  it('비로그인·승인 대기도 목록·상세를 보고 스크랩은 로그인·승인 안내를 받아요', async () => {
    for (const state of ['guest', 'pending']) {
      useAs(state)
      await show(createElement(Jobs, { key: state }))
      expect(box.querySelector('a[href^="/jobs/"]')).not.toBeNull()
      await click(box.querySelector('button[aria-label^="스크랩"]'))
      expect(h.ui.gate.mock.calls.at(-1)?.[0]).toBe(state === 'guest' ? 'login' : 'pending')
      expect((h.store.act as { setScrap: unknown }).setScrap).not.toHaveBeenCalled()
      const db = h.store.db as Db
      await show(createElement(JobDetail, { id: db.jobs.find((j) => !j.hidden && !j.deletedAt)!.id, key: `${state}-detail` }))
      expect(box.querySelector('h1')).not.toBeNull()
      expect(box.textContent).toContain('원문에서 지원하기')
    }
  })

  it('쪽 번호는 주소(?page=)에서 읽고, 쪽 링크에도 남겨요', async () => {
    const db = createSeed()
    db.jobs = db.jobs.map((j) => ({ ...j, deadline: '2099-12-31', recruitClosed: false })) // 첫 탭이 2쪽 이상이 되게
    useAs('approved', {}, db)
    window.history.pushState(null, '', '/jobs?page=2'); window.dispatchEvent(new PopStateEvent('popstate'))
    await show(createElement(Jobs))
    expect(box.querySelector('.pager [aria-current="page"]')!.textContent).toBe('2')
    expect(box.querySelector('.pager a[aria-label="이전"]')!.getAttribute('href')).toBe('/jobs')
    expect([...box.querySelectorAll('.pager a')].map((a) => a.getAttribute('href'))).toContain('/jobs?page=2')
  })

  it('없는 공고는 "찾을 수 없는", 숨긴 공고는 관리자에게만 "숨김 상태" 띠와 함께 열려요', async () => {
    const db = createSeed()
    db.jobs[0] = { ...db.jobs[0], hidden: true }
    useAs('approved', { isAdmin: false }, db)
    await show(createElement(JobDetail, { id: db.jobs[0].id }))
    expect(box.textContent).toContain('찾을 수 없는 공고예요')
    useAs('admin', { isAdmin: true }, db)
    await show(createElement(JobDetail, { id: db.jobs[0].id, key: 'admin' }))
    expect(box.textContent).toContain('숨김 상태')
    expect(box.querySelector('h1')!.textContent).toBe(db.jobs[0].title)
  })

  it('3,000자를 넘는 본문은 접고 [더 보기]로 펼쳐요', async () => {
    const db = createSeed()
    db.jobs[0] = { ...db.jobs[0], content: `${'가'.repeat(3000)}끝글` }
    useAs('approved', {}, db)
    await show(createElement(JobDetail, { id: db.jobs[0].id }))
    expect(box.textContent).not.toContain('끝글')
    await click([...box.querySelectorAll('button')].find((b) => b.textContent === '더 보기')!)
    expect(box.textContent).toContain('끝글')
  })
})

describe('홈', () => {
  const me = (db: Db) => ({ profile: { ...db.users.find((u) => u.id === ME_ID)!.profile!, name: '가상강사' } })

  it('인사말은 이름을 자르지 않아요', async () => {
    const db = createSeed()
    useAs('approved', me(db), db)
    await show(createElement(Home))
    expect(box.querySelector('.greet h1')!.textContent).toMatch(/^가상강사님,/)
    expect(box.querySelector('.greet')!.textContent).toContain('글쓰기')
  })

  it('프로필 등록 전 홈은 인사말 없이 글쓰기 안내만 보여요', async () => {
    useAs('noprofile')
    await show(createElement(Home))
    expect(box.querySelector('.greet h1')).toBeNull()
    expect(box.querySelector('.greet')!.textContent).toContain('프로필 등록 후 쓸 수 있어요')
  })

  it('승인 대기 홈에는 [글쓰기]가 없어요', async () => {
    useAs('pending')
    await show(createElement(Home))
    expect(box.querySelector('.greet')!.textContent).not.toContain('글쓰기')
  })
})

describe('수강생 ?focus=', () => {
  it('목록에 없는 사람이면 토스트로 알리고, 있는 사람이면 알리지 않아요', async () => {
    useAs('approved')
    await show(createElement(Members, { route: { path: '/members', query: new URLSearchParams('focus=nobody'), href: '/members?focus=nobody' } }))
    expect(h.ui.toast).toHaveBeenCalledWith('찾을 수 없는 수강생이에요')
    h.ui.toast.mockClear()
    await show(createElement(Members, { key: 'me', route: { path: '/members', query: new URLSearchParams(`focus=${ME_ID}`), href: `/members?focus=${ME_ID}` } }))
    expect(h.ui.toast).not.toHaveBeenCalled()
  })
})

it('가입 동의는 실명 없이 진행할 수 없고 잘못된 이름에 초점을 맞춰요', async () => {
  const consent = vi.fn(async () => {})
  h.store = { act: { consent } }
  sessionStorage.setItem('aha:signup', '1')
  await show(createElement(Signup, { route: { path: '/signup', query: new URLSearchParams(), href: '/signup' } }))
  await click(box.querySelector('input[name="member-type"]'))
  await click(box.querySelector('.all input'))
  const input = box.querySelector<HTMLInputElement>('#nm')!
  expect(input.value).toBe('')
  expect(input.previousElementSibling?.textContent).toBe('실명으로 입력해주세요.')
  const type = (value: string) => settle(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  for (const value of ['', '   ', '관리자', '김\u200b하윤', '가'.repeat(6)]) {
    await type(value)
    await click(box.querySelector('button'))
    expect(consent).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(input)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(box.querySelector('.field-error')).not.toBeNull()
  }
  await type('  윤하늘  ')
  await click(box.querySelector('button'))
  expect(consent).toHaveBeenCalledWith('STUDENT', '윤하늘')
})

it('프로필 전에는 가입 실명을 쓰고 옛 구글 이름은 표시하지 않아요', async () => {
  const legacy = { ...createSeed().users[0], profile: undefined, realName: undefined, googleName: '구글 이름' }
  expect(displayName(legacy)).toBe('프로필 등록 전')
  const user = { ...legacy, realName: '가상강사' }
  expect(displayName(user)).toBe('가상강사')
  await show(createElement(Avatar, { user }))
  expect(box.textContent).toBe('가')
})

it('댓글 등 일반 글의 링크에는 nofollow를 함께 붙여요', async () => {
  await show(createElement(Linkify, { text: '보기 https://example.com' }))
  expect(box.querySelector('a')!.getAttribute('rel')).toBe('noopener noreferrer nofollow')
})

it('입력 중에 다른 주소로 가면 주소를 되돌리고 먼저 물어요', async () => {
  const ask = vi.fn<(go: () => void) => void>()
  function Form() { useLeaveGuard(true, ask); return null }
  const hop = () => settle(async () => { await new Promise((r) => setTimeout(r, 20)) })
  window.history.pushState(null, '', '/onboarding/profile'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  await show(createElement(Form))
  const screen = vi.fn() // 화면 라우터처럼 주소 변경을 듣는 리스너: 막힌 이동은 받지 않아야 해요
  window.addEventListener('popstate', screen)
  window.history.pushState(null, '', '/board'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  expect((window.location.pathname + window.location.search)).toBe('/onboarding/profile')
  expect(ask).toHaveBeenCalledTimes(1)
  expect(screen).not.toHaveBeenCalled()
  window.removeEventListener('popstate', screen)
  ask.mock.calls[0][0]() // [나가기]
  await hop()
  expect((window.location.pathname + window.location.search)).toBe('/board')
  expect(ask).toHaveBeenCalledTimes(1)
})

it('등록한 수강생이 없으면 빈 격자 대신 안내를 보여요', async () => {
  const db = createSeed()
  db.users = db.users.map((u) => ({ ...u, status: 'suspended' as const }))
  useAs('member', {}, db)
  await show(createElement(Members, { route: { path: '/members', query: new URLSearchParams(), href: '/members' } }))
  expect(box.querySelector('.empty')!.textContent).toContain('아직 등록된 수강생이 없어요')
  expect(box.querySelector('.member-grid')).toBeNull()
})
