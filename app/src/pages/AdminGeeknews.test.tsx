import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { UiProvider } from '../components/Ui'
import { DemoStoreProvider } from '../store/DemoStore'
import { LiveGeekNewsActions, PROD_NOTICE } from './AdminGeeknews'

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
  await click(button('지금 읽기'))
  expect(fetchMock).not.toHaveBeenCalled()
  expect(text()).toContain(PROD_NOTICE)
  expect(document.querySelector<HTMLAnchorElement>('a[href="https://aha-sesac-dev.vercel.app/admin"]')).not.toBeNull()
})

it('개발계 지금 읽기는 수집 주소를 부르고 새 글 수를 알려 줘요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const fetchMock = vi.fn().mockResolvedValue(json(200, { received: 30, inserted: 3, skipped: 27 }))
  vi.stubGlobal('fetch', fetchMock)
  await render()
  await click(button('지금 읽기'))
  await flush()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls[0]![0]).toBe('/api/admin/geeknews/collect')
  expect(fetchMock.mock.calls[0]![1].method).toBe('POST')
  expect(text()).toContain('새 글 3건을 읽었어요')
})

it('10분 안에 다시 누르면 제한 안내가 떠요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(429, { error: { code: 'too_many', message: 'x' } })))
  await render()
  await click(button('지금 읽기'))
  await flush()
  expect(text()).toContain('10분에 한 번')
})

it('운영계로 게시하기는 운영에 없는 글을 보여 주고, 고른 글만 올려요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const items = [
    { id: 'a1', title: '첫 글', url: 'https://news.hada.io/topic?id=1', publishedAt: '2026-12-20T05:00:00Z' },
    { id: 'b2', title: '둘째 글', url: 'https://news.hada.io/topic?id=2', publishedAt: '2026-12-20T04:00:00Z' },
  ]
  const fetchMock = vi.fn().mockImplementation(async (url: string) =>
    url.endsWith('/publishable') ? json(200, { items }) : json(200, { inserted: 1, skipped: 0 }))
  vi.stubGlobal('fetch', fetchMock)
  await render()
  await click(button('운영계로 게시하기'))
  await flush()
  expect(text()).toContain('첫 글')
  expect(text()).toContain('둘째 글')
  const boxes = [...document.querySelectorAll<HTMLInputElement>('.publish-list input[type=checkbox]')]
  expect(boxes.every((b) => b.checked)).toBe(true)
  await click(boxes[1]!) // 둘째 글은 빼요
  await click(button('선택한 1건 게시'))
  await flush()
  const publish = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/publish'))!
  expect(JSON.parse(publish[1].body)).toEqual({ ids: ['a1'] })
  expect(text()).toContain('운영계에 1건을 게시했어요')
})

it('올릴 새 글이 없으면 그렇게 알려 줘요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { items: [] })))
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
