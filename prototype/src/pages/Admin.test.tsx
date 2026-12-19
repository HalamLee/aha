import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { UiProvider } from '../components/Ui'
import { JOB_PLATFORMS, jobPlatformName } from '../mock'
import { useStore } from '../store/context'
import { DemoStoreProvider } from '../store/DemoStore'
import type { Store } from '../store/types'
import Admin from './Admin'

// QA-ADMIN-07(수집 현황은 게시 중 건수) · QA-ADMIN-16(프로필 미등록 회원의 구분은 못 바꿔요)
let root: Root
let box: HTMLElement
let store: Store

function Spy() { store = useStore(); return null }
const open = (path: string) => settle(async () => root.render(<DemoStoreProvider><UiProvider><Spy /><Admin path={path} /></UiProvider></DemoStoreProvider>))

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); box = document.body.appendChild(document.createElement('div')); root = createRoot(box) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove() })

it('공고를 숨기면 그 플랫폼의 게시 중 건수가 1 줄어요', async () => {
  await open('/admin')
  const job = store.db.jobs.find((j) => !j.deletedAt && !j.hidden && JOB_PLATFORMS.some(([c]) => c === j.platform && c !== 'etc'))!
  const table = () => box.querySelector('.plat-block table')!
  const count = () => Number.parseInt([...table().querySelectorAll<HTMLTableRowElement>('tbody tr')].find((r) => r.cells[0]!.textContent === jobPlatformName(job.platform))!.cells[1]!.textContent!, 10)
  expect(table().querySelector('thead')!.textContent).toContain('게시 중')
  const before = count()
  await settle(async () => { await store.act.setJobHidden(job.id, true) })
  expect(count()).toBe(before - 1)
})

it('프로필 미등록 회원은 구분 고르기가 꺼져 있고, 데모 저장소도 바꾸지 않아요', async () => {
  await open('/admin/users')
  // 동의만 하고 프로필은 없는 수강생(데모 "프로필 미등록")
  await settle(async () => store.demo!.setDemo('noprofile'))
  const bare = store.me!
  const registered = store.db.users.find((u) => u.consentedAt && u.profile && u.id !== bare.id)!
  const select = (name: string) => box.querySelector<HTMLSelectElement>(`select[aria-label="${name} 회원 구분"]`)!
  expect(select(registered.profile!.name).disabled).toBe(false)
  expect(select(bare.googleName).disabled).toBe(true)
  await settle(async () => { await store.act.updateUser(bare.id, { type: 'INSTRUCTOR' }) })
  expect(store.db.users.find((u) => u.id === bare.id)!.type).toBe('STUDENT')
})
