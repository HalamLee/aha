import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { UiProvider } from '../components/Ui'
import { LiveStoreProvider } from '../live/LiveStore'
import { ADMIN_ID, createSeed, JOB_PLATFORMS, jobPlatformName } from '../mock'
import { useStore } from '../store/context'
import { DemoStoreProvider } from '../store/DemoStore'
import type { Store } from '../store/types'
import Admin from './Admin'

// QA-ADMIN-07(수집 현황은 게시 중 건수) · QA-ADMIN-16(프로필 미등록 회원의 구분은 못 바꿔요) · QA-ADMIN-20(최근 7일 새 가입자)
let root: Root
let box: HTMLElement
let store: Store

function Spy() { store = useStore(); return null }
const open = (path: string, focus?: string) => settle(async () => root.render(<DemoStoreProvider><UiProvider><Spy /><Admin path={path} focus={focus} /></UiProvider></DemoStoreProvider>))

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

it('공고 목록에 지역 열이 있어요', async () => {
  await open('/admin/jobs')
  const table = box.querySelector('table')!
  const column = [...table.querySelectorAll('thead th')].findIndex((th) => th.textContent === '지역')
  const regionOf = (id: string) => table.querySelector(`a[href="/jobs/${id}"]`)!.closest('tr')!.cells[column]!.textContent
  expect(regionOf('j05')).toBe('경기(판교)')
  expect(regionOf('j06')).toBe('서울')
})

it('프로필 미등록 회원은 구분 고르기가 꺼져 있고, 데모 저장소도 바꾸지 않아요', async () => {
  await open('/admin/users')
  // 동의만 하고 프로필은 없는 수강생(데모 "프로필 미등록")
  await settle(async () => store.demo!.setDemo('noprofile'))
  const bare = store.me!
  const registered = store.db.users.find((u) => u.consentedAt && u.profile && u.id !== bare.id)!
  const select = (name: string) => box.querySelector<HTMLButtonElement>(`button[aria-label="${name} 회원 구분"]`)!
  expect(select(registered.profile!.name).disabled).toBe(false)
  expect(select(bare.realName!).disabled).toBe(true)
  await settle(async () => { await store.act.updateUser(bare.id, { type: 'INSTRUCTOR' }) })
  expect(store.db.users.find((u) => u.id === bare.id)!.type).toBe('STUDENT')
})

const newcomers = () => box.querySelector('.new-members')!

it('첫 화면 새 가입자는 가입 동의를 마친 최근 7일만 최신순으로 보이고, 이메일은 없어요', async () => {
  await open('/admin')
  const since = Date.now() - 7 * 86_400_000
  const expected = store.db.users.filter((u) => u.consentedAt && Date.parse(u.consentedAt) >= since)
    .sort((a, b) => Date.parse(b.consentedAt!) - Date.parse(a.consentedAt!))
  expect(expected.length).toBeGreaterThanOrEqual(3) // 데모 더미 몇 명은 언제 열어도 7일 안이에요
  const rows = [...newcomers().querySelectorAll('li')]
  expect(rows.map((li) => li.querySelector('a')!.getAttribute('href'))).toEqual(expected.map((u) => `/admin/users?focus=${u.id}`))
  expect(rows.map((li) => li.querySelector('b')!.textContent)).toEqual(expected.map((u) => u.profile?.name ?? '프로필 등록 전'))
  expect(rows[0]!.textContent).toMatch(/가입 \d{2}\.\d{2}\.\d{2} (오전|오후) \d{1,2}:\d{2}/)
  expect(newcomers().querySelector('h2')!.textContent).toContain(`${expected.length}명`)
  expect(newcomers().textContent).not.toContain('@')
})

it('프로필 전인 새 가입자는 가입 실명과 그 첫 글자를 보여 줘요', async () => {
  await open('/admin')
  await settle(async () => store.demo!.setDemo('noprofile')) // 지금 막 동의한 것으로 돼요
  const first = newcomers().querySelector('li')!
  expect(first.querySelector('b')!.textContent).toBe('김하윤')
  expect(first.querySelector('.avatar')!.textContent).toBe('김')
})

it('가입 승인에는 프로필을 만들기 전에도 강사가 입력한 이름이 보여요', async () => {
  await open('/admin/approvals')
  await settle(async () => store.demo!.loginAsNewcomer())
  await settle(async () => store.act.consent('INSTRUCTOR', '윤하늘'))
  expect(store.me?.profile).toBeUndefined()
  expect(box.querySelector('.approval-list')!.textContent).toContain('윤하늘')
})

it('최근 7일 가입자가 없으면 0명과 안내 문구가 보여요', async () => {
  localStorage.clear()
  await open('/admin')
  const later = Date.now() + 30 * 86_400_000
  const now = vi.spyOn(Date, 'now').mockReturnValue(later)
  await open('/admin') // 30일 뒤에 다시 그려요
  expect(newcomers().textContent).toContain('0명')
  expect(newcomers().textContent).toContain('최근 7일 동안 새로 가입한 사람이 없어요')
  expect(newcomers().querySelector('li')).toBeNull()
  now.mockRestore()
})

it('회원 관리로 넘어오면 그 사람 줄이 강조되고, 거기서 정지할 수 있어요', async () => {
  await open('/admin/users', 'u20')
  const lit = box.querySelectorAll('tr.is-focus')
  expect(lit).toHaveLength(1)
  expect(lit[0]!.id).toBe('user-u20')
  expect([...lit[0]!.querySelectorAll('button')].map((b) => b.textContent)).toContain('정지')
})


it.each([['/admin/jobs', 'jobs', '채용공고', '10'], ['/admin/news', 'news', '소식', '9']])('관리 목록 %s이 비어 있으면 등록 안내를 보여요', async (path, list, label, columns) => {
  const db = createSeed()
  if (list === 'jobs') db.jobs = []
  else db.news = []
  localStorage.setItem('aha-prototype:v1', JSON.stringify({ db, userId: ADMIN_ID, upgrades: ['admin-mode', 'user-type', 'approval', 'notif-seed'] }))
  await open(path)
  const cell = box.querySelector('tbody .empty-inline-cell')!
  expect(cell.getAttribute('colspan')).toBe(columns)
  expect(cell.textContent).toContain(`아직 등록한 ${label}`)
})

/** 원티드에 게시 중 1건 + 숨김 1건 */
function oneShownOneHidden() {
  const db = createSeed()
  const base = db.jobs.find((j) => j.platform === 'wanted' && !j.deletedAt)!
  db.jobs = [{ ...base, id: 'shown', hidden: false }, { ...base, id: 'hid', hidden: true }]
  return db
}
const wantedCount = () => [...box.querySelectorAll<HTMLTableRowElement>('.plat-block tbody tr')].find((r) => r.cells[0]!.textContent === jobPlatformName('wanted'))!.cells[1]!.textContent
const jobsLink = () => box.querySelector('a[href="/admin/jobs"] span')!.textContent

it('데모: 플랫폼 표의 게시 중 건수는 숨긴 글을 빼고, 아래 줄의 게시 중·숨김과 맞아요', async () => {
  localStorage.setItem('aha-prototype:v1', JSON.stringify({ db: oneShownOneHidden(), userId: ADMIN_ID, upgrades: ['admin-mode', 'user-type', 'approval', 'notif-seed'] }))
  await open('/admin')
  expect(wantedCount()).toBe('1건')
  expect(jobsLink()).toBe('게시 중 1 · 숨김 1')
})

it('실제 모드: 서버가 관리자에게 주는 숨긴 글도 게시 중 건수에서 빠져요', async () => {
  const { jobs } = oneShownOneHidden()
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ me: null, db: { users: [], posts: [], comments: [], hearts: {}, scraps: [], jobs, news: [], sources: [] } })))
  await settle(async () => root.render(<LiveStoreProvider><UiProvider><Admin path="/admin" /></UiProvider></LiveStoreProvider>))
  await settle(async () => { await new Promise((r) => setTimeout(r, 30)) })
  expect(wantedCount()).toBe('1건')
  expect(jobsLink()).toBe('게시 중 1 · 숨김 1')
  vi.unstubAllGlobals()
})

// 채용공고·소식 관리 목록: 제목과 행을 누르면 원문이 아니라 우리 서비스의 상세 화면으로 가요
it.each([['/admin/jobs', '/jobs/'], ['/admin/news', '/news/']])('%s 목록: 제목은 우리 상세 링크이고, 행의 빈 곳을 눌러도 상세로 가요', async (path, prefix) => {
  await open(path)
  const row = box.querySelector<HTMLTableRowElement>('tbody tr.row-click')!
  const link = row.querySelector<HTMLAnchorElement>('td.t a')!
  expect(link.getAttribute('href')).toMatch(new RegExp(`^${prefix}[^/]+$`))
  expect(link.getAttribute('href')).not.toMatch(/^https?:/)
  // 행 안의 버튼(숨김 등)을 눌러도 이동하지 않아요
  const before = window.location.pathname
  await settle(async () => { row.querySelector<HTMLButtonElement>('button')?.click() })
  expect(window.location.pathname).toBe(before)
  // 빈 칸(플랫폼 칸)을 누르면 상세로 가요
  await settle(async () => { row.cells[row.cells.length - 3]!.click() })
  expect(window.location.pathname).toBe(link.getAttribute('href'))
})

// AHA-23: 채용공고 관리 목록도 수강생 화면과 같은 정렬(최신 업로드순 기본, 마감 임박순)을 골라 볼 수 있어요
it('관리자 채용공고 목록: 최신 업로드순이 기본이고, 마감 임박순으로 바꿀 수 있어요', async () => {
  const db = createSeed()
  const base = db.jobs.find((j) => !j.deletedAt)!
  db.jobs = [
    { ...base, id: 'old', company: '오래된', collectedAt: '2026-12-01T09:00:00+09:00', deadline: '2099-06-01', recruitClosed: false },
    { ...base, id: 'new', company: '최신', collectedAt: '2026-12-20T09:00:00+09:00', deadline: '2099-12-01', recruitClosed: false },
    { ...base, id: 'soon', company: '임박', collectedAt: '2026-12-10T09:00:00+09:00', deadline: '2099-01-01', recruitClosed: false },
  ]
  localStorage.setItem('aha-prototype:v1', JSON.stringify({ db, userId: ADMIN_ID, upgrades: ['admin-mode', 'user-type', 'approval', 'notif-seed'] }))
  await open('/admin/jobs')
  const companies = () => [...box.querySelectorAll<HTMLTableRowElement>('tbody tr.row-click')].map((r) => r.cells[1]!.textContent) // 첫 칸은 운영 게시 선택 칸이에요
  expect(companies()).toEqual(['최신', '임박', '오래된'])
  const sortButton = () => box.querySelector<HTMLButtonElement>('button[aria-label="정렬"]')!
  expect(sortButton().textContent).toBe('최신 업로드순')
  await settle(async () => { sortButton().click() })
  await settle(async () => { [...box.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === '마감 임박순')!.click() })
  expect(sortButton().textContent).toBe('마감 임박순')
  expect(companies()).toEqual(['임박', '오래된', '최신'])
})

it('소식 관리에서 인사이트가 없는 자동 수집 글에만 "인사이트 없음" 표시가 붙어요', async () => {
  const db = createSeed()
  const base = db.news[0]!
  const auto = (id: string, platform: 'geeknews' | 'yozm', insight?: string) => ({ ...base, id, platform, title: `자동 ${id}`, hidden: false, deletedAt: undefined, insight })
  db.news = [auto('y-none', 'yozm'), auto('y-done', 'yozm', '인사이트'), auto('g-blank', 'geeknews', '  '), { ...base, id: 'web-none', platform: 'web', title: '직접 쓴 글', insight: undefined, deletedAt: undefined }]
  localStorage.setItem('aha-prototype:v1', JSON.stringify({ db, userId: ADMIN_ID, upgrades: ['admin-mode', 'user-type', 'approval', 'notif-seed'] }))
  await open('/admin/news')
  const marked = (id: string) => box.querySelector(`a[href="/news/${id}"]`)!.closest('tr')!.textContent!.includes('인사이트 없음')
  expect(['y-none', 'y-done', 'g-blank', 'web-none'].map(marked)).toEqual([true, false, true, false])
})

// 개발계 전용 기능(지금 읽기·운영 게시): 데모는 모양만, 운영에는 없어요
it('데모: 관리자 화면에 개발계 전용 기능이 보이고, 눌러도 서버를 부르거나 데이터를 바꾸지 않아요', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const flags = () => box.querySelectorAll('.dev-only').length
  const press = (label: string) => settle(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === label && !b.disabled)!.click() })
  await open('/admin')
  const before = store.db
  expect(flags()).toBe(1)
  expect(box.querySelector('.collect-bar')!.textContent).toContain('개발계에서만')
  await press('지금 읽기')
  for (const path of ['/admin/jobs', '/admin/news']) {
    await open(path)
    expect(flags()).toBe(2) // 선택 게시 막대 · "운영 게시" 열 머리
    await press('운영에 게시')
  }
  expect(store.db).toBe(before)
  expect(fetchMock).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

it.each(['/admin', '/admin/jobs', '/admin/news'])('운영(실제 모드): %s에 개발계 전용 표시와 운영 게시 기능이 없어요', async (path) => {
  vi.stubEnv('VITE_APP_ENV', '')
  const { jobs, news } = createSeed()
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ me: null, db: { users: [], posts: [], comments: [], hearts: {}, scraps: [], jobs, news, sources: [] } })))
  await settle(async () => root.render(<LiveStoreProvider><UiProvider><Admin path={path} /></UiProvider></LiveStoreProvider>))
  await settle(async () => { await new Promise((r) => setTimeout(r, 30)) })
  expect(box.querySelector('table tbody tr')).not.toBeNull()
  expect(box.querySelector('.dev-only, .publish-bar, input[type=checkbox]')).toBeNull()
  expect([...box.querySelectorAll('th, button')].map((el) => el.textContent)).not.toContain('운영 게시')
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
