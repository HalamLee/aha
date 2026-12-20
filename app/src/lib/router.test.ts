import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => { window.history.replaceState(null, '', '/'); document.body.innerHTML = '' })

const load = async (url: string) => { vi.resetModules(); window.history.replaceState(null, '', url); return import('./router') }
const here = () => window.location.pathname + window.location.search + window.location.hash

describe('경로 주소', () => {
  it('예전에 공유한 #/ 주소를 새 주소로 바꿔요', async () => {
    const r = await load('/#/board/p14?c=c1')
    expect(here()).toBe('/board/p14?c=c1')
    expect(r.currentHref()).toBe('/board/p14?c=c1')
  })

  it('예전 주소의 analytics=off는 이동해도 남고 화면 주소에는 안 섞여요', async () => {
    const r = await load('/?analytics=off#/jobs?tab=closed')
    expect(here()).toBe('/jobs?tab=closed&analytics=off')
    r.navigate('/news')
    expect(here()).toBe('/news?analytics=off')
    expect(r.currentHref()).toBe('/news')
  })

  it('화면 안 링크는 새로 불러오지 않고 옮기고, 새 탭·바깥·파일 링크는 그대로 둬요', async () => {
    await load('/')
    const click = (attrs: string) => {
      document.body.innerHTML = `<a ${attrs}>x</a>`
      // jsdom이 실제 이동을 시도하지 않게, 라우터 뒤에서 결과를 보고 막아요
      let handled = false
      window.addEventListener('click', (ev) => { handled = ev.defaultPrevented; ev.preventDefault() }, { once: true })
      document.querySelector('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      return handled
    }
    expect(click('href="/jobs/j1"')).toBe(true)
    expect(here()).toBe('/jobs/j1')
    for (const attrs of ['href="/terms" target="_blank"', 'href="https://example.com/x"', 'href="/og-image.png"', 'href="#main"']) expect(click(attrs), attrs).toBe(false)
  })
})
