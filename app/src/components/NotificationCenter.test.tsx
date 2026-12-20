import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hintEntry, track } from '../lib/analytics'
import type { Notif } from '../lib/notifications'
import { StoreCtx } from '../store/context'
import type { Store } from '../store/types'
import { NotificationCenter } from './NotificationCenter'

vi.mock('../lib/analytics', () => ({ track: vi.fn(), hintEntry: vi.fn() }))
const notifs = vi.hoisted((): Notif[] => [
  { id: 'n1', kind: 'comment', at: '2026-12-20T00:00:00.000Z', who: '가', lead: ' 댓글', snippet: '내용', context: '글', to: '/board/p1' },
  { id: 'n2', kind: 'deadline', at: '2026-12-20T00:00:00.000Z', who: '회사', lead: ' 마감', snippet: '공고', context: '안내', to: '/jobs/j1', deadline: '2026-12-21', days: 1 },
  { id: 'n3', kind: 'comment', at: '2026-12-19T00:00:00.000Z', who: '나', lead: ' 댓글', snippet: '내용', context: '글', to: '/board/p2' },
])
vi.mock('../lib/notifications', async (orig) => ({ ...(await orig<typeof import('../lib/notifications')>()), computeNotifications: () => notifs }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let box: HTMLDivElement
const markRead = vi.fn()
const calls = () => vi.mocked(track).mock.calls

function store(read: string[] = ['n3']): Store {
  return { db: {}, me: { id: 'u1' }, state: 'member', notifRead: new Set(read), act: { markRead } } as unknown as Store
}
async function render(read?: string[]) {
  await act(async () => root.render(<StoreCtx.Provider value={store(read)}><NotificationCenter path="/" /></StoreCtx.Provider>))
}
const bell = () => box.querySelector<HTMLButtonElement>('.notif-btn')!
const panel = () => document.body.querySelector('.notif-panel')!
const click = (el: Element) => act(async () => { (el as HTMLElement).click() })
const tab = (label: string) => [...panel().querySelectorAll('[role=tab]')].find((b) => b.textContent!.startsWith(label))!

beforeEach(() => {
  vi.mocked(track).mockClear()
  vi.mocked(hintEntry).mockClear()
  markRead.mockClear()
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.unstubAllGlobals()
})

describe('알림센터 분석 이벤트', () => {
  it('종을 열 때 notification_open(안 읽은 개수)을 한 번 보내고, 닫을 때는 보내지 않아요', async () => {
    await render()
    await click(bell())
    expect(calls()).toEqual([['notification_open', { unread_count: 2, has_unread: true }]])
    await click(bell())
    expect(calls()).toHaveLength(1)
  })

  it('다른 필터로 바꿀 때만 notification_filter를 보내요', async () => {
    await render()
    await click(bell())
    calls().length = 0
    await click(tab('전체'))
    expect(calls()).toHaveLength(0)
    await click(tab('마감'))
    expect(calls()).toEqual([['notification_filter', { list_filter: 'deadline' }]])
  })

  it('[모두 읽음]은 notification_read_all(누르기 전 개수)을 보내고 읽음 처리해요', async () => {
    await render()
    await click(bell())
    calls().length = 0
    await click(panel().querySelector('.notif-readall')!)
    expect(calls()).toEqual([['notification_read_all', { unread_count: 2 }]])
    expect(markRead).toHaveBeenCalledWith(['n1', 'n2', 'n3'])
  })

  it('마감 알림을 누르면 notification_click에 종류·단계를 담고, 알림 내용은 담지 않아요', async () => {
    await render()
    await click(bell())
    calls().length = 0
    await click(panel().querySelector('a[href="/jobs/j1"]')!)
    expect(calls()).toEqual([['notification_click', { notif_type: 'deadline', was_unread: true, list_filter: 'all', deadline_stage: 'd1' }]])
    expect(hintEntry).toHaveBeenCalledWith('notification')
  })

  it('댓글 알림 클릭은 deadline_stage 없이 읽은 알림 여부를 보내요', async () => {
    await render()
    await click(bell())
    calls().length = 0
    await click(panel().querySelector('a[href="/board/p2"]')!)
    expect(calls()).toEqual([['notification_click', { notif_type: 'comment', was_unread: false, list_filter: 'all' }]])
  })
})
