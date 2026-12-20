import { act, createRef, type RefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from './analytics'
import { useReadDepth, useSearchTrack } from './useEngagement'

vi.mock('./analytics', () => ({ track: vi.fn() }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let box: HTMLDivElement
const calls = () => vi.mocked(track).mock.calls

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(track).mockClear()
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useSearchTrack', () => {
  function Search({ term, count = 3 }: { term: string; count?: number }) {
    useSearchTrack('board', term, count)
    return null
  }
  const show = (term: string, count?: number) => act(() => root.render(<Search term={term} count={count} />))
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

  it('두 글자 미만은 보내지 않아요', async () => {
    show('가')
    await wait(2000)
    expect(calls()).toHaveLength(0)
  })

  it('입력이 멈춘 뒤 한 번만 보내고, 글자마다 보내지 않아요', async () => {
    show('면접')
    await wait(500)
    show('면접 질문')
    await wait(500)
    expect(calls()).toHaveLength(0)
    await wait(400)
    expect(calls()).toHaveLength(1)
    expect(calls()[0]).toEqual(['search', { search_target: 'board', term_length: 5, result_count: 3 }])
  })

  it('같은 검색어는 다시 보내지 않아요', async () => {
    show('면접')
    await wait(1000)
    show('면접', 7)
    await wait(1000)
    expect(calls()).toHaveLength(1)
  })

  it('검색어 자체는 속성에 없어요(길이와 결과 수만)', async () => {
    show('비밀검색어')
    await wait(1000)
    const props = calls()[0]![1] as Record<string, unknown>
    expect(Object.keys(props).sort()).toEqual(['result_count', 'search_target', 'term_length'])
    expect(JSON.stringify(props)).not.toContain('비밀검색어')
  })
})

describe('useReadDepth', () => {
  let rect: { top: number; height: number }

  function Detail({ ready, id = 'j1', refOut }: { ready: boolean; id?: string; refOut: RefObject<HTMLDivElement | null> }) {
    useReadDepth(refOut, 'job', id, ready)
    return <div ref={refOut}><div className="doc-body" /></div>
  }
  const show = (ready: boolean, id?: string) => {
    const ref = createRef<HTMLDivElement>()
    act(() => root.render(<Detail ready={ready} id={id} refOut={ref} />))
  }
  const scrollTo = (top: number) => { rect.top = top; act(() => { window.dispatchEvent(new Event('scroll')) }) }
  const depths = () => calls().map(([, p]) => (p as { depth_pct: number }).depth_pct)

  beforeEach(() => {
    rect = { top: 1000, height: 1000 }
    vi.stubGlobal('innerHeight', 800)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('doc-body') ? ({ top: rect.top, height: rect.height } as DOMRect) : ({ top: 0, height: 0 } as DOMRect)
    })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('50, 100 순서로 각 한 번만 보내요', () => {
    show(true)
    expect(calls()).toHaveLength(0)
    scrollTo(300) // (800-300)/1000 = 0.5
    scrollTo(250)
    expect(depths()).toEqual([50])
    scrollTo(-200) // 1.0
    scrollTo(-400)
    expect(depths()).toEqual([50, 100])
    expect(calls()[0]![1]).toMatchObject({ content_type: 'job', content_id: 'j1', is_expanded: true })
  })

  it('ready=false면 보내지 않아요', () => {
    show(false)
    scrollTo(-500)
    expect(calls()).toHaveLength(0)
  })
})
