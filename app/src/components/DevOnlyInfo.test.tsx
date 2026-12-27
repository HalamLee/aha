import { act as settle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { DevOnlyInfo } from './DevOnlyInfo'

let root: Root
let box: HTMLElement
beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => { box = document.body.appendChild(document.createElement('div')); root = createRoot(box) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove() })

it('알약 "개발계 전용"이 보이고, (i)를 누르면 기능 설명과 데모 안내가 떠요', async () => {
  await settle(async () => root.render(<DevOnlyInfo what="고른 글을 올리는 기능이에요." />))
  expect(box.querySelector('.dev-only-flag')!.textContent).toBe('개발계 전용')
  expect(document.querySelector('[role=tooltip]')).toBeNull()
  await settle(async () => { box.querySelector<HTMLButtonElement>('button[aria-label="개발계 전용 기능 설명"]')!.click() })
  const tip = document.querySelector('[role=tooltip]')!.textContent
  expect(tip).toContain('고른 글을 올리는 기능이에요.')
  expect(tip).toContain('실제로는 동작하지 않아요')
})
