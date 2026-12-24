import { act as settle, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import Dropdown from './Dropdown'

// 단일 선택 드롭다운(소식 뉴스레터 필터·채용공고 정렬): 기존 채용 필터 버튼과 같은 모양, 키보드로도 쓸 수 있어요
let root: Root
let box: HTMLElement
const onChange = vi.fn()
const OPTIONS: [string, string][] = [['', '전체'], ['a', '가 매체'], ['b', '나 매체']]

const mount = (value = '') => settle(async () => root.render(createElement(Dropdown, { label: '뉴스레터·매체', value, options: OPTIONS, onChange })))
const trigger = () => box.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]')!
const list = () => box.querySelector('[role="listbox"]')
const opts = () => [...box.querySelectorAll<HTMLButtonElement>('[role="option"]')]
const click = (el: Element) => settle(async () => { (el as HTMLElement).click() })
const key = (el: Element, k: string) => settle(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })) })

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => { box = document.body.appendChild(document.createElement('div')); root = createRoot(box) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove(); vi.clearAllMocks() })

describe('Dropdown', () => {
  it('닫힌 상태에서는 고른 항목의 이름을 버튼에 보여 주고 목록은 없다', async () => {
    await mount('a')
    expect(trigger().textContent).toBe('가 매체')
    expect(trigger().getAttribute('aria-label')).toBe('뉴스레터·매체')
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(list()).toBeNull()
  })

  it('기본(첫 항목)이 아닌 값을 고르면 버튼이 선택됨 모양(on)이 된다', async () => {
    await mount('')
    expect(trigger().className).not.toContain('on')
    await mount('b')
    expect(trigger().className).toContain('on')
  })

  it('누르면 목록이 열리고 고른 항목만 aria-selected다', async () => {
    await mount('a')
    await click(trigger())
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(opts().map((o) => o.textContent)).toEqual(['전체', '가 매체', '나 매체'])
    expect(opts().map((o) => o.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
    expect(document.activeElement).toBe(opts()[1])
  })

  it('항목을 누르면 값을 알리고 닫히며 버튼으로 포커스가 돌아온다', async () => {
    await mount('')
    await click(trigger())
    await click(opts()[2]!)
    expect(onChange).toHaveBeenCalledWith('b')
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('이미 고른 항목을 다시 누르면 닫기만 하고 알리지 않는다', async () => {
    await mount('a')
    await click(trigger())
    await click(opts()[1]!)
    expect(onChange).not.toHaveBeenCalled()
    expect(list()).toBeNull()
  })

  it('Esc와 바깥 클릭으로 닫힌다', async () => {
    await mount('')
    await click(trigger())
    await key(opts()[0]!, 'Escape')
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(trigger())
    await click(trigger())
    await settle(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(list()).toBeNull()
  })

  it('버튼에서 ↓로 열고, ↑↓로 옮기고, Home·End로 처음·끝으로 간다', async () => {
    await mount('')
    await key(trigger(), 'ArrowDown')
    expect(list()).not.toBeNull()
    expect(document.activeElement).toBe(opts()[0])
    await key(opts()[0]!, 'ArrowDown')
    expect(document.activeElement).toBe(opts()[1])
    await key(opts()[1]!, 'End')
    expect(document.activeElement).toBe(opts()[2])
    await key(opts()[2]!, 'ArrowDown')
    expect(document.activeElement).toBe(opts()[2])
    await key(opts()[2]!, 'Home')
    expect(document.activeElement).toBe(opts()[0])
    await key(opts()[0]!, 'ArrowUp')
    expect(document.activeElement).toBe(opts()[0])
  })

  it('모르는 값이면 첫 항목 이름을 보여 준다', async () => {
    await mount('zzz')
    expect(trigger().textContent).toBe('전체')
  })
})
