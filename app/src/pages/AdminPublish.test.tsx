import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { UiProvider } from '../components/Ui'
import { PublishBar, PublishButton, PublishCell, PublishCheck, PublishHeadStatus, usePublish } from './AdminPublish'

// 개발계(live) 표의 "운영 게시": 게시 여부 표시, 한 건 게시, 선택 일괄 게시. 운영에서는 아무것도 그리지 않고, 데모는 모양만 보여요.
const store = vi.hoisted(() => ({ mode: 'live' }))
vi.mock('../store/AppStore', () => ({ useStore: () => store }))

let root: Root
let box: HTMLElement
const IDS = ['a', 'b']
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
function Table({ ids }: { ids: string[] }) {
  const pub = usePublish('job', ids)
  return (
    <>
      <PublishBar pub={pub} />
      <table><thead><tr><PublishHeadStatus pub={pub} /></tr></thead><tbody>{ids.map((id) => <tr key={id} data-id={id}><PublishCheck pub={pub} id={id} /><PublishCell pub={pub} id={id} /><td><PublishButton pub={pub} id={id} /></td></tr>)}</tbody></table>
    </>
  )
}
const render = (ids = IDS) => settle(async () => root.render(<UiProvider><Table ids={ids} /></UiProvider>))
const flush = () => settle(async () => { await new Promise((r) => setTimeout(r, 0)) })
const click = (el: Element) => settle(async () => { (el as HTMLElement).click() })
const row = (id: string) => box.querySelector(`tr[data-id="${id}"]`)!
const text = () => document.body.textContent ?? ''
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!
const calls = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`)

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => { store.mode = 'live'; localStorage.clear(); sessionStorage.clear(); box = document.body.appendChild(document.createElement('div')); root = createRoot(box) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('개발계: 운영에 있는 글은 게시됨, 없는 글은 아직 안 올림으로 보이고 한 건을 게시해요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  let published = ['a']
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (String(url).endsWith('/publish/status')) return json(200, { published })
    published = ['a', 'b']
    return json(200, { inserted: 1, skipped: 0, failed: 0 })
  })
  vi.stubGlobal('fetch', fetchMock)
  await render(); await flush()
  expect(row('a').textContent).toContain('게시됨')
  expect(row('b').textContent).toContain('아직 안 올림')
  expect(box.querySelector('.dev-only')).toBeNull() // "개발계 전용" 표시는 데모에만 붙어요
  expect((row('a').querySelector('input') as HTMLInputElement).disabled).toBe(true)
  expect([...row('a').querySelectorAll('button')].every((b) => (b as HTMLButtonElement).disabled)).toBe(true)
  await click(row('b').querySelector('button')!); await flush()
  expect(calls(fetchMock)).toContain('POST /api/admin/publish/job')
  expect(JSON.parse(String(fetchMock.mock.calls.find(([u]) => String(u).endsWith('/publish/job'))![1]!.body))).toEqual({ ids: ['b'] })
  expect(text()).toContain('운영계에 1건을 게시했어요')
  expect(row('b').textContent).toContain('게시됨')
})

it('개발계: 고른 글을 한 번에 게시해요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => (String(url).endsWith('/publish/status') ? json(200, { published: [] }) : json(200, { inserted: 2, skipped: 0, failed: 0 })))
  vi.stubGlobal('fetch', fetchMock)
  await render(); await flush()
  expect((button('선택한 0건') as HTMLButtonElement).disabled).toBe(true)
  await click(row('a').querySelector('input')!)
  await click(row('b').querySelector('input')!)
  await click(button('선택한 2건')); await flush()
  expect(JSON.parse(String(fetchMock.mock.calls.find(([u]) => String(u).endsWith('/publish/job'))![1]!.body))).toEqual({ ids: ['a', 'b'] })
})

it('운영에 닿지 않으면 확인 불가로 보여요', async () => {
  vi.stubEnv('VITE_APP_ENV', 'preview')
  vi.stubGlobal('fetch', vi.fn(async () => json(503, { error: { code: 'db_unavailable', message: 'x' } })))
  await render(); await flush()
  expect(row('a').textContent).toContain('확인 불가')
})

it('운영(개발계가 아님)에서는 아무것도 그리지 않고 서버도 부르지 않아요', async () => {
  vi.stubEnv('VITE_APP_ENV', '')
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  await render(); await flush()
  expect(fetchMock).not.toHaveBeenCalled()
  expect(box.querySelector('input,button,.status,th,.dev-only')).toBeNull()
})

it('데모: 개발계와 같은 모양에 "개발계 전용" 표시가 붙고, 눌러도 서버를 부르지 않고 안내만 떠요', async () => {
  store.mode = 'demo'
  vi.stubEnv('VITE_APP_ENV', '')
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  await render(['a', 'c']); await flush()
  expect(box.querySelector('.publish-bar .dev-only')!.textContent).toContain('개발계 전용')
  expect(box.querySelector('th .dev-only')!.textContent).toContain('개발계 전용')
  // 가짜 게시 여부는 id로 정해져요('c'는 게시됨, 'a'는 아직)
  expect(row('a').textContent).toContain('아직 안 올림')
  expect(row('c').textContent).toContain('게시됨')
  await click(row('a').querySelector('input')!)
  await click(button('선택한 1건')); await flush()
  expect(text()).toContain('데모라 실제로 운영계에 게시하지 않아요')
  expect((button('선택한 0건') as HTMLButtonElement).disabled).toBe(true) // 선택이 비워져요
  await click(row('a').querySelector('button')!); await flush()
  expect(row('a').textContent).toContain('아직 안 올림')
  expect(fetchMock).not.toHaveBeenCalled()
})
