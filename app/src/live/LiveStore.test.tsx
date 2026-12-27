import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'
import { UiProvider } from '../components/Ui'
import { track } from '../lib/analytics'
import { LiveStoreProvider } from './LiveStore'

// QA-ADMIN-19·ERR-02: 작성 중에 로그인이 끝나면 로그인 화면으로, 연결이 끊기면 SPEC 3절 문구로
vi.mock('../store/AppStore', async () => ({ useStore: (await import('../store/context')).useStore, SIGNUP_KEY: 'aha:signup' }))
// 분석 이벤트 확인용: track만 가로채고 나머지는 그대로 써요
vi.mock('../lib/analytics', async (orig) => ({ ...(await orig<typeof import('../lib/analytics')>()), track: vi.fn() }))
// 편집기 대신 누르면 본문이 채워지는 버튼
vi.mock('../components/RichEditor', () => ({
  default: ({ onChange }: { onChange: (html: string, n: number, text: boolean) => void }) =>
    <button type="button" id="bd" onClick={() => onChange('<p>본문</p>', 2, true)}>본문 채우기</button>,
}))

/** 서버의 지금 상태. signedIn을 끄면 다른 곳에서 로그아웃한 것과 같아요 */
let server: { signedIn: boolean; role: 'MEMBER' | 'ADMIN'; write: 'ok' | 'offline' | 'not_found'; slow?: number }
let root: Root
let box: HTMLElement
const at = '2026-12-01T00:00:00.000Z'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const fail = (status: number, code: string) => json(status, { error: { code } })
async function fakeFetch(path: string): Promise<Response> {
  if (path === '/api/bootstrap') {
    // slow: 실제 서버처럼 다시 받기가 늦게 오는 경우(ms)
    if (server.slow) await new Promise((r) => setTimeout(r, server.slow))
    const me = server.signedIn
      ? {
        id: 'u1', realName: '가상', role: server.role, type: 'STUDENT', approval: 'approved', status: 'active', consentedAt: at, tone: 1, hasProfile: true,
        profile: { name: '가상', status: '', photo: '', registeredAt: at, updatedAt: at, goal: 'edu', prevJobs: ['none'], prevDomains: [], wantJobs: ['service_planning'], wantDomains: [], gender: 'f', sido: '서울', sigungu: '강남구' },
        notifRead: [],
      }
      : null
    return json(200, { me, db: { users: [], posts: [], comments: [], hearts: {}, scraps: [], jobs: [], news: [], sources: [] } })
  }
  if (server.write === 'offline') throw new TypeError('offline')
  if (server.write === 'not_found') return fail(404, 'not_found')
  // 서버 규칙: 로그인이 끝나면 401, 관리자 주소는 404(needAdmin)
  if (!server.signedIn) return path.startsWith('/api/admin/') ? fail(404, 'not_found') : fail(401, 'signed_out')
  return fail(500, 'server_error')
}

const hop = () => settle(async () => { await new Promise((r) => setTimeout(r, 30)) })
const $ = <T extends Element>(sel: string) => box.querySelector<T>(sel)!
const click = async (el: Element) => { await settle(async () => (el as HTMLElement).click()) }
const button = (label: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === label)!
async function type(sel: string, value: string) {
  const el = $<HTMLInputElement>(sel)
  await settle(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}
async function open(href: string) {
  window.history.pushState(null, '', href); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  await settle(async () => root.render(<LiveStoreProvider><UiProvider><App /></UiProvider></LiveStoreProvider>))
  await hop()
}
async function writePost() {
  await open('/board/new')
  await click($('input[name="cat"]'))
  await type('#tt', '쓰던 제목')
  await click($('#bd'))
}

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); window.scrollTo = () => {} })
beforeEach(() => {
  server = { signedIn: true, role: 'MEMBER', write: 'ok' }
  vi.stubGlobal('fetch', fakeFetch)
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); sessionStorage.clear(); vi.unstubAllGlobals() })

it('새 글을 쓰던 중 로그인이 끝난 채 [등록]하면 묻지 않고 로그인 화면(next 유지)으로 가요', async () => {
  await writePost()
  server.signedIn = false
  await click(button('등록'))
  await hop()
  expect((window.location.pathname + window.location.search)).toBe('/login?next=%2Fboard%2Fnew')
  expect(box.querySelector('[role="alertdialog"]')).toBeNull()
  expect(box.textContent).toContain('로그인이 끝났어요')
  expect($('#main').textContent).toContain('Google')
})

it('쓰던 중에 다시 받은 정보가 로그아웃이어도 빈 화면이 되지 않고 로그인 화면으로 가요', async () => {
  await writePost()
  server.signedIn = false
  await settle(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await hop()
  expect((window.location.pathname + window.location.search)).toBe('/login?next=%2Fboard%2Fnew')
  expect($('#main').textContent).toContain('Google')
})

it('다시 받기가 늦게 와도 [등록] 뒤 글쓰기로 되돌아가지 않고 로그인 화면에 머물러요', async () => {
  await writePost()
  server.signedIn = false
  server.slow = 80 // 실제 서버처럼 다시 받기가 늦으면, 로그인 화면이 남은 옛 세션을 보고 원래 주소로 돌려보내던 문제
  const seen: string[] = []
  const rec = () => seen.push((window.location.pathname + window.location.search))
  window.addEventListener('popstate', rec)
  await click(button('등록'))
  for (let i = 0; i < 6; i++) await hop()
  window.removeEventListener('popstate', rec)
  expect(seen).not.toContain('/board/new')
  expect((window.location.pathname + window.location.search)).toBe('/login?next=%2Fboard%2Fnew')
  expect(box.querySelector('[role="alertdialog"]')).toBeNull()
  expect($('#main').textContent).toContain('Google')
})

it('관리자 새 공고를 쓰던 중 로그인이 끝나면 404가 아니라 로그인 화면으로 가요', async () => {
  server.role = 'ADMIN'
  await open('/admin/jobs/new')
  await click($('#jf-platform button'))
  await type('#jf-company', '가상회사')
  await type('#jf-title', '가상 공고')
  await type('#jf-url', 'https://example.com/jobs/1')
  await type('#jf-domain', $<HTMLSelectElement>('#jf-domain').options[1]!.value)
  await click($('.deadline-row input[type="checkbox"]'))
  await type('#jf-content', '본문')
  server.signedIn = false
  await click(button('등록'))
  await hop()
  expect((window.location.pathname + window.location.search)).toBe('/login?next=%2Fadmin%2Fjobs%2Fnew')
})

it('로그인한 채 받은 404는 그대로 "지워졌거나 없는 글"이에요', async () => {
  await writePost()
  server.write = 'not_found'
  await click(button('등록'))
  await hop()
  expect((window.location.pathname + window.location.search)).toBe('/board/new')
  expect(box.textContent).toContain('지워졌거나 없는 글이에요')
})

it('연결이 끊기면 SPEC 문구로 알리고 입력을 그대로 둬요', async () => {
  await writePost()
  server.write = 'offline'
  await click(button('등록'))
  await hop()
  expect(box.querySelector('.toast.error')!.textContent).toBe('연결이 불안정해요. 잠시 후 다시 시도해 주세요.')
  expect($<HTMLInputElement>('#tt').value).toBe('쓰던 제목')
})

it('개발계 URL에서 로그인 실패 후에도 analytics=off를 유지한다', async () => {
  server.signedIn = false
  await open('/?analytics=off&error=access_denied')
  expect(window.location.pathname).toBe('/login')
  expect(window.location.search).toContain('analytics=off')
  expect((window.location.pathname + window.location.search)).toContain('error=access_denied')
  window.history.replaceState(null, '', '/')
})

it.each([
  ['빈 응답', 204, null],
  ['news 누락', 200, {}],
  ['다른 소식', 200, { news: { id: 'n2', content: '다른 본문' } }],
] as const)('소식 상세가 %s이면 목록의 제목과 원문 링크를 유지한다', async (_, status, payload) => {
  const item = { id: 'n1', platform: 'email', outlet: '기획 노트', category: 'pm', title: '결제 흐름', url: 'https://example.com/story', publishedAt: at, collectedAt: at, hidden: false }
  const detail = vi.fn(() => status === 204 ? new Response(null, { status }) : json(status, payload))
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/news/n1') return detail()
    const response = await fakeFetch(path)
    if (path !== '/api/bootstrap') return response
    const body = await response.json()
    body.db.news = [item]
    return json(200, body)
  })
  await open('/news/n1')
  expect(detail).toHaveBeenCalled()
  expect(box.textContent).toContain(item.title)
  expect(box.querySelector(`a[href="${item.url}"]`)).not.toBeNull()
  expect(box.textContent).not.toContain('다른 본문')
})

it('소식 수정 주소를 바로 열면 상세의 콜아웃과 원문을 채우고 목록을 다시 받아도 유지해요', async () => {
  server.role = 'ADMIN'
  const item = { id: 'n1', platform: 'email', outlet: '기획 노트', category: 'pm', title: '결제 흐름', url: 'https://example.com/story', publishedAt: at, collectedAt: at, hidden: false }
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/news/n1') return json(200, { news: { ...item, insight: '요약\n- 질문', content: '원문' } })
    const response = await fakeFetch(path)
    if (path !== '/api/bootstrap') return response
    const body = await response.json()
    body.db.news = [item]
    return json(200, body)
  })
  await open('/admin/news/n1/edit')
  expect($<HTMLTextAreaElement>('#nf-insight').value).toBe('요약\n- 질문')
  expect($<HTMLTextAreaElement>('#nf-content').value).toBe('원문')
  await settle(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await hop()
  window.history.pushState(null, '', '/news/n1'); window.dispatchEvent(new PopStateEvent('popstate'))
  await hop()
  expect($('.news-insight li').textContent).toBe('질문')
  expect($('.doc-body').textContent).toBe('원문')
})

it('이미지 공고 수정 주소를 바로 열면 상세의 원문 본문을 받은 뒤 채워요(빈 본문으로 덮어쓰지 않아요)', async () => {
  server.role = 'ADMIN'
  const item = { id: 'j1', platform: 'saramin', company: '가상', title: '가상 공고', role: 'service_planning', career: 'check', location: '', domain: 'fintech', url: 'https://example.com/jobs/1', links: [], imageUrls: ['https://i.ibb.co/a.png'], recruitClosed: false, postedAt: at, collectedAt: at, hidden: false }
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/jobs/j1') return json(200, { job: { ...item, content: '원문' } })
    const response = await fakeFetch(path)
    if (path !== '/api/bootstrap') return response
    const body = await response.json()
    body.db.jobs = [item]
    return json(200, body)
  })
  await open('/admin/jobs/j1/edit')
  expect($<HTMLTextAreaElement>('#jf-content').value).toBe('원문')
  expect($<HTMLTextAreaElement>('#jf-images').value).toBe('https://i.ibb.co/a.png')
})

it('구글에서 /login으로 돌아온 로그인한 사람은 로그인 화면에 남지 않아요', async () => {
  await open('/login')
  for (let i = 0; i < 4; i++) await hop()
  expect(window.location.pathname).not.toBe('/login')
  expect($('#main').textContent).not.toContain('구글 계정으로 시작해요')
})

it('탈퇴가 서버에서 끝나면 withdraw_complete를 회원 구분과 함께 한 번 보내요', async () => {
  vi.mocked(track).mockClear()
  vi.stubGlobal('fetch', async (path: string, init?: { method?: string }) => {
    if (path === '/api/me' && init?.method === 'DELETE') { server.signedIn = false; return json(200, {}) }
    return fakeFetch(path)
  })
  await open('/me/withdraw')
  await click(button('회원 탈퇴'))
  await click(button('탈퇴하기'))
  await hop()
  const sent = vi.mocked(track).mock.calls.filter(([name]) => name === 'withdraw_complete')
  expect(sent).toEqual([['withdraw_complete', { user_type: 'student' }]])
  expect(window.location.pathname).toBe('/')
})
