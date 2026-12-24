import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Tooltip } from './Tooltip'

let box: HTMLElement
let root: Root

beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
  await act(async () => root.render(<Tooltip text="굵게 (Ctrl+B)"><button aria-label="굵게">B</button></Tooltip>))
})
afterEach(async () => {
  await act(async () => root.unmount())
  box.remove()
  vi.useRealTimers()
})

const button = () => box.querySelector('button')!
const tip = () => document.querySelector('[role="tooltip"]')
const fire = async (event: Event, target: EventTarget = button()) => act(async () => { target.dispatchEvent(event) })
const pointer = (type: string, pointerType = 'mouse') => Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType })
const wait = () => act(async () => { vi.advanceTimersByTime(300) })

it('마우스를 올리면 잠시 뒤에 뜨고 벗어나면 사라져요', async () => {
  await fire(pointer('pointerover'))
  expect(tip()).toBeNull()
  await wait()
  expect(tip()?.textContent).toBe('굵게 (Ctrl+B)')
  expect(button().getAttribute('aria-describedby')).toBe(tip()?.id)
  expect(button().hasAttribute('title')).toBe(false)
  await fire(pointer('pointerout'))
  expect(tip()).toBeNull()
  expect(button().hasAttribute('aria-describedby')).toBe(false)
})

it('키보드 포커스로 뜨고 ESC는 툴팁만 닫아요', async () => {
  const outer = vi.fn()
  document.addEventListener('keydown', outer)
  await act(async () => { button().focus() })
  await wait()
  expect(tip()).not.toBeNull()
  await fire(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(tip()).toBeNull()
  expect(outer).not.toHaveBeenCalled()
  await act(async () => { button().blur() })
  document.removeEventListener('keydown', outer)
})

it('터치와 눌러서 생긴 포커스에는 뜨지 않아요', async () => {
  await fire(pointer('pointerover', 'touch'))
  await fire(pointer('pointerdown', 'touch'))
  await act(async () => { button().focus() })
  await wait()
  expect(tip()).toBeNull()
})

it('tap을 켜면 터치로 탭해도 바로 뜨고, 버튼 바깥을 누르거나 ESC로 닫혀요', async () => {
  await act(async () => root.render(<Tooltip text="안내예요" tap><button aria-label="안내">i</button></Tooltip>))
  const tap = async () => {
    for (const type of ['pointerover', 'pointerdown', 'pointerout']) await fire(pointer(type, 'touch'))
    await act(async () => { button().click() })
  }
  await tap()
  expect(tip()?.textContent).toBe('안내예요')
  expect(button().getAttribute('aria-describedby')).toBe(tip()?.id)
  await fire(pointer('pointerdown', 'touch'), document.body)
  expect(tip()).toBeNull()
  await tap()
  await fire(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(tip()).toBeNull()
})

it('tap을 켜면 마우스로 눌러도 떠 있던 안내가 닫히지 않아요', async () => {
  await act(async () => root.render(<Tooltip text="안내예요" tap><button aria-label="안내">i</button></Tooltip>))
  await fire(pointer('pointerover'))
  await wait()
  await fire(pointer('pointerdown'))
  expect(tip()).not.toBeNull()
  await act(async () => { button().click() })
  expect(tip()).not.toBeNull()
})

it('위에 자리가 없으면 아래에 띄우고 화면 왼쪽 밖으로 나가지 않아요', async () => {
  vi.spyOn(button(), 'getBoundingClientRect').mockReturnValue({ top: 10, bottom: 46, left: 0, width: 36 } as DOMRect)
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(28)
  await fire(pointer('pointerover'))
  await wait()
  const style = (tip() as HTMLElement).style
  expect([style.top, style.left]).toEqual(['52px', '8px'])
  width.mockRestore()
  height.mockRestore()
})
