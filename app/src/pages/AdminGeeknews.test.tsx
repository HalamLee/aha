import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { UiProvider } from '../components/Ui'
import { DemoStoreProvider } from '../store/DemoStore'
import { DemoGeekNewsActions, LiveGeekNewsActions, PROD_NOTICE } from './AdminGeeknews'

// 운영은 직접 읽지 않고 안내만, 개발계는 지금 읽기·운영계로 게시하기가 서버를 불러요.
let root: Root
let box: HTMLElement
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const render = () => settle(async () => root.render(<DemoStoreProvider><UiProvider><LiveGeekNewsActions /></UiProvider></DemoStoreProvider>))
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!
const click = (el: Element) => settle(async () => { (el as HTMLElement).click() })
const flush = () => settle(async () => { await new Promise((r) => setTimeout(r, 0)) })
const text = () => document.body.textContent ?? ''

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); box = document.body.appendChild(document.createElement('div')); root = createRoot(box) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('운영에서는 서버를 부르지 않고 개발계에서 하라는 안내만 보여요', async () => {
  vi.stubEnv('VITE_APP_ENV', '') // 개발계 빌드(VITE_APP_ENV=preview)에서 돌려도 운영 상황으로 시험해요
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  await render()
  expect(button('운영계로 게시하기')).toBeUndefined()
  expect(document.querySelector('.dev-only')).toBeNull()
  await click(button('지금 읽기'))
  expect(fetchMock).not.toHaveBeenCalled()
  expect(text()).toContain(PROD_NOTICE)
  expect(document.querySelector<HTMLAnchorElement>('a[href="https://aha-sesac-dev.vercel.app/admin"]')).not.toBeNull()
})

it('개발계 지금 읽기는 수집 주소를 부르고 새 글 수를 알려 줘요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const fetchMock = vi.fn().mockImplementation(async (url: string) =>
    url.endsWith('/collect-status') ? json(200, { lastRunAt: null, availableAt: null }) : json(200, { received: 30, inserted: 3, skipped: 27, deferred: 0, failed: [] }))
  vi.stubGlobal('fetch', fetchMock)
  await render()
  await click(button('지금 읽기'))
  await flush()
  const posts = fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST')
  expect(posts).toHaveLength(1)
  expect(posts[0]![0]).toBe('/api/admin/geeknews/collect')
  expect(text()).toContain('새 글 3건을 읽었어요')
})

it('10분 안에 다시 누르면 제한 안내가 떠요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) =>
    url.endsWith('/collect-status') ? json(200, { lastRunAt: null, availableAt: null }) : json(429, { error: { code: 'too_many', message: 'x' } })))
  await render()
  await click(button('지금 읽기'))
  await flush()
  expect(text()).toContain('10분에 한 번')
})

it('마지막 읽은 시각과 다시 쓸 수 있는 시각을 보여 주고, 그 전에는 버튼이 막혀요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const last = new Date(Date.now() - 3 * 60_000).toISOString()
  const next = new Date(Date.now() + 7 * 60_000).toISOString()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { lastRunAt: last, availableAt: next })))
  await render()
  await flush()
  expect(text()).toContain('마지막 지금 읽기')
  expect(text()).toContain('부터 다시 쓸 수 있어요')
  expect(text()).toContain('7분 남음')
  expect((button('지금 읽기') as HTMLButtonElement).disabled).toBe(true)
})

it('기록이 없으면 바로 읽을 수 있다고 알려 줘요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { lastRunAt: null, availableAt: null })))
  await render()
  await flush()
  expect(text()).toContain('지금 읽을 수 있어요')
  expect((button('지금 읽기') as HTMLButtonElement).disabled).toBe(false)
})

it('운영계로 게시하기는 운영에 없는 글을 보여 주고, 고른 글만 올려요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const items = [
    { id: 'a1', title: '첫 글', url: 'https://news.hada.io/topic?id=1', publishedAt: '2026-12-20T05:00:00Z', platform: 'geeknews' },
    { id: 'b2', title: '둘째 글', url: 'https://yozm.wishket.com/magazine/detail/2', publishedAt: '2026-12-20T04:00:00Z', platform: 'yozm' },
  ]
  const fetchMock = vi.fn().mockImplementation(async (url: string) =>
    url.endsWith('/publishable') ? json(200, { items }) : json(200, { inserted: 1, skipped: 0, failed: 0 }))
  vi.stubGlobal('fetch', fetchMock)
  await render()
  await click(button('운영계로 게시하기'))
  await flush()
  expect(text()).toContain('첫 글')
  expect(text()).toContain('둘째 글')
  expect(text()).toMatch(/26\.12\.20 \d{2}:\d{2}/) // 날짜 옆에 시각도 보여요
  expect(text()).toContain('요즘IT') // 출처를 구분해 보여요
  expect(text()).toContain('GeekNews')
  const boxes = [...document.querySelectorAll<HTMLInputElement>('.publish-list input[type=checkbox]')]
  expect(boxes.every((b) => b.checked)).toBe(true)
  await click(boxes[1]!) // 둘째 글은 빼요
  await click(button('선택한 1건 게시'))
  await flush()
  const publish = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/publish/news'))!
  expect(JSON.parse(publish[1].body)).toEqual({ ids: ['a1'] })
  expect(text()).toContain('운영계에 1건을 게시했어요')
})

it('인사이트가 없는 글에는 "인사이트 없음" 표시가 붙어요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const items = [
    { id: 'a1', title: '인사이트 있는 글', url: 'https://yozm.wishket.com/magazine/detail/1', publishedAt: '2026-12-20T05:00:00Z', platform: 'yozm', hasInsight: true },
    { id: 'b2', title: '인사이트 없는 글', url: 'https://yozm.wishket.com/magazine/detail/2', publishedAt: '2026-12-20T04:00:00Z', platform: 'yozm', hasInsight: false },
  ]
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(200, { items })))
  await render()
  await click(button('운영계로 게시하기'))
  await flush()
  const rows = [...document.querySelectorAll('.publish-list li')]
  expect(rows.map((r) => r.textContent?.includes('인사이트 없음'))).toEqual([false, true])
})

const manyItems = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `n${i}`, title: `글 ${i}`, url: `https://news.hada.io/topic?id=${i}`, publishedAt: '2026-12-20T05:00:00Z', platform: i % 2 ? 'yozm' : 'geeknews' }))
const sentSizes = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/publish/news')).map(([, init]) => JSON.parse(String(init.body)).ids.length)

it('서버가 한 번에 받는 20건보다 많이 골라도 20건씩 나눠 올리고 합쳐서 알려 줘요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const items = manyItems(55)
  const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) =>
    String(url).endsWith('/publishable') ? json(200, { items }) : json(200, { inserted: JSON.parse(String(init?.body)).ids.length, skipped: 0, failed: 0 }))
  vi.stubGlobal('fetch', fetchMock)
  await render()
  await click(button('운영계로 게시하기'))
  await flush()
  await click(button('선택한 55건 게시'))
  await flush(); await flush(); await flush(); await flush()
  expect(sentSizes(fetchMock)).toEqual([20, 20, 15])
  expect(text()).toContain('운영계에 55건을 게시했어요')
})

it('둘째 묶음이 실패하면 어디까지 올렸는지 알려 줘요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const items = manyItems(55)
  let sent = 0
  const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    if (!String(url).endsWith('/publish/news')) return String(url).endsWith('/publishable') ? json(200, { items }) : json(200, { lastRunAt: null, availableAt: null })
    sent += 1
    return sent === 1 ? json(200, { inserted: JSON.parse(String(init?.body)).ids.length, skipped: 0, failed: 0 }) : json(503, { error: { code: 'db_unavailable', message: 'x' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  await render()
  await click(button('운영계로 게시하기'))
  await flush()
  await click(button('선택한 55건 게시'))
  await flush(); await flush(); await flush()
  expect(text()).toContain('20건을 게시한 뒤 멈췄어요')
})

it('운영이 받지 않은 글이 있으면 건수를 함께 알려 줘요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const items = manyItems(2)
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) =>
    String(url).endsWith('/publishable') ? json(200, { items }) : json(200, { inserted: 1, skipped: 0, failed: 1 })))
  await render()
  await click(button('운영계로 게시하기'))
  await flush()
  await click(button('선택한 2건 게시'))
  await flush(); await flush()
  expect(text()).toContain('운영계에 1건을 게시했어요')
  expect(text()).toContain('운영이 받지 않은 1건')
})

it('올릴 새 글이 없으면 그렇게 알려 줘요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) =>
    url.endsWith('/collect-status') ? json(200, { lastRunAt: null, availableAt: null }) : json(200, { items: [] })))
  await render()
  await click(button('운영계로 게시하기'))
  await flush()
  expect(text()).toContain('운영계에 올릴 새 글이 없어요')
})

it('운영에 닿지 못하면 실패 안내를 보여 줘요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(503, { error: { code: 'db_unavailable', message: 'x' } })))
  await render()
  await click(button('운영계로 게시하기'))
  await flush()
  expect(text()).toContain('불러오지 못했어요')
})

it('데모: 지금 읽기와 게시 창은 모양만 보이고 서버를 부르지 않아요', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  await settle(async () => root.render(<DemoStoreProvider><UiProvider><DemoGeekNewsActions /></UiProvider></DemoStoreProvider>))
  expect(box.querySelector('.dev-only')!.textContent).toContain('개발계 전용')
  expect(text()).toContain('데모 · 실제로 읽거나 게시하지 않아요')
  await click(button('지금 읽기'))
  expect(text()).toContain('데모라 실제로 새 글을 읽어 오지 않아요')
  await click(button('운영계로 게시하기')); await flush()
  expect(document.querySelectorAll('.publish-list li')).toHaveLength(4)
  await click(button('선택한 4건 게시')); await flush()
  expect(text()).toContain('데모라 실제로 운영계에 게시하지 않아요')
  expect(document.querySelector('.publish-list')).toBeNull() // 창이 닫혀요
  expect(fetchMock).not.toHaveBeenCalled()
})
