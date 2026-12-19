import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { ADMIN_ID, createSeed, DOMAINS, JOBS, MAJORS, NEWBIE_ID, REGIONS, type Db } from '../mock'
import { DemoStoreProvider } from './DemoStore'
import { useStore } from './context'
import type { Store } from './types'

let root: Root
let box: HTMLElement
let store: Store
const KEY = 'aha-prototype:v1'
function InspectStore() { store = useStore(); return null }
const load = async (db: Db, userId = ADMIN_ID) => {
  localStorage.setItem(KEY, JSON.stringify({ db, userId, upgrades: ['admin-mode', 'user-type', 'approval', 'notif-seed'] }))
  await settle(async () => root.render(<DemoStoreProvider><InspectStore /></DemoStoreProvider>))
}

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => { box = document.body.appendChild(document.createElement('div')); root = createRoot(box); localStorage.removeItem(KEY) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); localStorage.removeItem(KEY) })

it('관리자를 포함한 모든 등록된 데모 수강생의 필수 프로필과 선택 코드가 유효해요', () => {
  const jobCodes = JOBS.map(([code]) => code)
  const domainCodes = [...DOMAINS, ...MAJORS].map(([code]) => code)
  const students = createSeed().users.filter((u) => u.type === 'STUDENT' && u.profile)
  expect(students).toHaveLength(21)
  for (const u of students) {
    const p = u.profile!
    expect(p.name, u.id).toBeTruthy()
    expect(p.photo, u.id).toBeTruthy()
    expect(['edu', 'job', 'both'], u.id).toContain(p.goal)
    expect(['f', 'm'], u.id).toContain(p.gender)
    expect(REGIONS[p.sido ?? ''] ?? [], u.id).toContain(p.sigungu)
    expect(p.prevJobs?.length, u.id).toBeGreaterThan(0)
    expect(p.wantJobs?.length, u.id).toBeGreaterThan(0)
    for (const code of [...p.prevJobs!, ...p.wantJobs!]) expect(jobCodes, u.id).toContain(code)
    for (const code of [...p.prevDomains!, ...p.wantDomains!]) expect(domainCodes, u.id).toContain(code)
  }
})

it('예전 관리자 데모의 빠진 거주지를 보완하고 직접 고친 프로필과 글은 보존해요', async () => {
  const db = createSeed()
  const admin = db.users.find((u) => u.id === ADMIN_ID)!
  const profile = { ...admin.profile!, name: '수정한 이름', status: '직접 수정한 소개', updatedAt: '2026-12-19T01:00:00Z' }
  delete profile.sido
  delete profile.sigungu
  admin.profile = profile
  db.posts[0].title = '직접 수정한 글'
  await load(db)
  const expected = createSeed().users.find((u) => u.id === ADMIN_ID)!.profile!
  expect(store.me?.profile).toEqual({ ...profile, sido: expected.sido, sigungu: expected.sigungu })
  expect(store.db.posts[0].title).toBe('직접 수정한 글')
  expect(JSON.parse(localStorage.getItem(KEY)!).db.users.find((u: { id: string }) => u.id === ADMIN_ID).profile.sido).toBe(expected.sido)
})

it('이미 입력한 거주지와 매니저·강사의 간단 프로필에는 수강생 기본값을 넣지 않아요', async () => {
  const db = createSeed()
  const admin = db.users.find((u) => u.id === ADMIN_ID)!
  admin.profile = { ...admin.profile!, sido: '경기도', sigungu: '광명시', updatedAt: '2026-12-19T01:00:00Z' }
  const staff = db.users.filter((u) => u.type === 'MANAGER' || u.type === 'INSTRUCTOR')
  await load(db)
  expect(store.me?.profile).toEqual(admin.profile)
  for (const u of staff) expect(store.db.users.find((x) => x.id === u.id)?.profile).toEqual(u.profile)
})

it.each([{}, { sido: '경기도' }, { sigungu: '광명시' }])('거주지가 불완전한 직접 작성 프로필은 값을 지어내지 않고 이어 쓰도록 보관해요: %j', async (region) => {
  const db = createSeed()
  const me = db.users.find((u) => u.id === NEWBIE_ID)!
  const { sido: _sido, sigungu: _sigungu, ...profile } = db.users.find((u) => u.id === ADMIN_ID)!.profile!
  me.type = 'STUDENT'
  me.profile = { ...profile, ...region, name: '직접 작성한 이름', status: '보존할 소개', updatedAt: '2026-12-19T01:00:00Z' }
  await load(db, NEWBIE_ID)
  expect(store.state).toBe('noprofile')
  expect(store.me?.profile).toBeUndefined()
  expect(store.me?.draft).toEqual(me.profile)
})
