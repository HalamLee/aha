import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from './analytics'
import { useAnalyticsPager } from './useAnalyticsIdentity'

vi.mock('./analytics', async (orig) => ({ ...(await orig<typeof import('./analytics')>()), track: vi.fn() }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let box: HTMLDivElement
const calls = () => vi.mocked(track).mock.calls

function Pager() {
  useAnalyticsPager()
  return (
    <div>
      <nav className="pager">
        <a id="p3" href="/board?page=3">3</a>
        <a id="p1" href="/board">1</a>
      </nav>
      <a id="out" href="/board?page=5">밖</a>
    </div>
  )
}
const click = (id: string) => act(() => { box.querySelector<HTMLElement>(`#${id}`)!.addEventListener('click', (e) => e.preventDefault(), { once: true }); box.querySelector<HTMLElement>(`#${id}`)!.click() })

beforeEach(async () => {
  vi.mocked(track).mockClear()
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
  await act(async () => root.render(<Pager />))
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
  window.history.replaceState(null, '', '/')
})

describe('useAnalyticsPager', () => {
  it('목록 화면에서 .pager 링크를 누르면 page 값과 함께 보내요', () => {
    window.history.replaceState(null, '', '/board')
    click('p3')
    expect(calls()).toEqual([['list_page_change', { list_type: 'board', page: 3 }]])
  })

  it('쪽 번호가 없으면 1쪽이에요', () => {
    window.history.replaceState(null, '', '/jobs')
    click('p1')
    expect(calls()).toEqual([['list_page_change', { list_type: 'job', page: 1 }]])
  })

  it('.pager 밖 링크는 무시해요', () => {
    window.history.replaceState(null, '', '/board')
    click('out')
    expect(calls()).toHaveLength(0)
  })

  it('목록 화면이 아니면 무시해요', () => {
    window.history.replaceState(null, '', '/board/p1')
    click('p3')
    expect(calls()).toHaveLength(0)
  })
})
