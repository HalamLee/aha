import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createSeed, ME_ID } from '../mock'
import ProfileForm from './ProfileForm'

// QA-PROF-10: 글자 수가 한도에 닿으면 표시가 빨개져요(SPEC PROF-01 "길이 초과")
const h = vi.hoisted(() => ({ store: {} as Record<string, unknown>, ui: { toast: vi.fn(), gate: vi.fn(), confirm: vi.fn(), member: vi.fn() } }))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store, SIGNUP_KEY: 'aha:signup' }))
vi.mock('../components/Ui', () => ({ useUi: () => h.ui }))

let root: Root
let box: HTMLElement

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => {
  const db = createSeed()
  h.store = { db, state: 'member', me: db.users.find((u) => u.id === ME_ID), act: {} }
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(async () => { await settle(async () => root.unmount()); box.remove() })

it.each(['윤하늘', undefined])('프로필 등록 이름은 가입 실명(%s)으로 시작하고 구글 이름은 쓰지 않아요', async (realName) => {
  const route = { path: '/onboarding/profile', query: new URLSearchParams(), href: '/onboarding/profile' }
  h.store.me = { ...createSeed().users[0], profile: undefined, realName, googleName: '구글 이름' }
  await settle(async () => root.render(<ProfileForm route={route} mode="create" />))
  const input = box.querySelector<HTMLInputElement>('#nm')!
  expect(input.value).toBe(realName ?? '')
  expect(input.previousElementSibling?.textContent).toBe('실명으로 입력해주세요.')
  expect(box.textContent).not.toContain('구글 이름')
  expect(box.textContent).not.toContain('1분이면 끝나요')
  // 프로필을 등록하지 않은 사람도 여기서 탈퇴할 수 있어요
  expect(box.querySelector('a[href="/me/withdraw"]')?.textContent).toBe('회원 탈퇴')
})

it.each([['#nm', 5], ['#st', 50]])('%s 칸은 %i자에서 글자 수가 빨개지고 더 들어가지 않아요', async (sel, max) => {
  const route = { path: '/me/profile/edit', query: new URLSearchParams(), href: '/me/profile/edit' }
  await settle(async () => root.render(<ProfileForm route={route} mode="edit" />))
  const input = box.querySelector<HTMLInputElement>(sel)!
  const count = () => input.closest('.field')!.querySelector('.count')!
  const type = (v: string) => settle(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await type('가'.repeat(max - 1))
  expect(count().className).toBe('count')
  await type('가'.repeat(max))
  expect(count().textContent).toBe(`${max} / ${max}`)
  expect(count().className).toBe('count over')
  await type('가'.repeat(max + 1))
  expect([...input.value]).toHaveLength(max)
})
