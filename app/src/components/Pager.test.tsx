import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { Pager, usePaged } from './Pager'

// 쪽 나누기: 기본 20개, 개수를 바꾸면 1쪽으로, 목록이 줄면 마지막 쪽으로 당겨요.
let root: Root
let box: HTMLElement
const data = (n: number) => Array.from({ length: n }, (_, i) => i)
let rowsNow = data(45)
function Demo() {
  const pg = usePaged(rowsNow)
  return <><ul>{pg.items.map((n) => <li key={n}>{n}</li>)}</ul><Pager {...pg} shown={pg.items.length} /></>
}
const render = () => settle(async () => root.render(<Demo />))
const text = () => box.textContent ?? ''
const button = (label: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === label)!
const click = (el: Element) => settle(async () => { (el as HTMLElement).click() })
const pick = (value: string) => settle(async () => {
  const sel = box.querySelector('select')!
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, value)
  sel.dispatchEvent(new Event('change', { bubbles: true }))
})

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => { rowsNow = data(45); box = document.body.appendChild(document.createElement('div')); root = createRoot(box) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove() })

it('기본 20개씩 보이고 다음·이전으로 넘어가요', async () => {
  await render()
  expect(box.querySelectorAll('li')).toHaveLength(20)
  expect(text()).toContain('전체 45개 중 1–20')
  expect((button('이전') as HTMLButtonElement).disabled).toBe(true)
  await click(button('다음'))
  expect(text()).toContain('전체 45개 중 21–40')
  await click(button('다음'))
  expect(box.querySelectorAll('li')).toHaveLength(5)
  expect((button('다음') as HTMLButtonElement).disabled).toBe(true)
})

it('개수를 바꾸면 1쪽으로 돌아가요', async () => {
  await render()
  await click(button('다음'))
  await pick('10')
  expect(text()).toContain('전체 45개 중 1–10')
  expect(text()).toContain('1 / 5')
})

it('목록이 줄면 마지막 쪽으로 당겨요', async () => {
  await render()
  await click(button('다음'))
  await click(button('다음'))
  rowsNow = data(25)
  await render()
  expect(text()).toContain('2 / 2')
  expect(box.querySelectorAll('li')).toHaveLength(5)
})

it('목록이 비면 아무것도 그리지 않아요', async () => {
  rowsNow = []
  await render()
  expect(box.querySelector('.pager')).toBeNull()
})
