import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { UiProvider } from '../components/Ui'
import { DemoStoreProvider } from '../store/DemoStore'
import { useStore } from '../store/AppStore'
import type { Db } from '../mock'
import { JobForm } from './AdminForms'

// QA-ADMIN-04·QA-BOARD-07: 같은 원문 링크면 저장하지 않고 입력을 그대로 둬요. 필수 칸 문구는 "필수 항목이에요"
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let box: HTMLDivElement
let db: Db | undefined

/** 저장소의 지금 데이터를 밖에서 볼 수 있게 꺼내 둬요 */
function Peek({ children }: { children: ReactNode }) {
  db = useStore().db
  return <>{children}</>
}

async function render(el: ReactNode) {
  await act(async () => {
    root.render(<DemoStoreProvider><UiProvider><Peek>{el}</Peek></UiProvider></DemoStoreProvider>)
  })
}

/** React가 다루는 입력 칸에 글자를 넣어요 */
async function type(selector: string, value: string) {
  const el = box.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(el: Element | null | undefined) {
  await act(async () => { (el as HTMLElement).click() })
}

const buttonOf = (text: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === text)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  box = document.createElement('div')
  document.body.appendChild(box)
  root = createRoot(box)
})

afterEach(async () => {
  await act(async () => root.unmount())
  box.remove()
})

describe('JobForm 새 채용 공고', () => {
  it('빈 칸으로 [등록]하면 필수 칸 아래 "필수 항목이에요"가 떠요', async () => {
    await render(<JobForm />)
    await click(buttonOf('등록'))
    const errors = [...box.querySelectorAll('.field-error')].map((p) => p.textContent)
    expect(errors).toContain('필수 항목이에요')
    expect(errors.filter((t) => t === '필수 항목이에요').length).toBeGreaterThanOrEqual(5)
    expect(document.activeElement?.closest('#jf-platform')).not.toBeNull()
  })

  it('이미 있는 공고와 같은 원문 링크(꼬리표만 다름)면 저장하지 않고 입력을 두고 [그 공고 열기]를 보여 줘요', async () => {
    await render(<JobForm />)
    const existing = db!.jobs[0]!
    const before = db!.jobs.length
    await click(buttonOf('원티드'))
    await type('#jf-company', '가상회사')
    await type('#jf-title', '가상 공고 제목')
    await type('#jf-url', `${existing.url.replace('https://example.com', 'http://EXAMPLE.com')}/?utm_source=test`)
    const domain = box.querySelector<HTMLSelectElement>('#jf-domain')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(domain, domain.options[1]!.value)
      domain.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await click(box.querySelector('.deadline-row input[type=checkbox]'))
    await type('#jf-content', '가상 본문')
    await click(buttonOf('등록'))

    expect(db!.jobs.length).toBe(before) // 저장하지 않았어요
    expect(box.querySelector<HTMLInputElement>('#jf-company')!.value).toBe('가상회사') // 입력이 그대로예요
    const urlField = box.querySelector('#jf-url')!.closest('.field')!
    expect(urlField.querySelector('.field-error')?.textContent).toContain('이미 등록된 링크예요')
    expect(urlField.querySelector('a')?.getAttribute('href')).toBe(`#/jobs/${existing.id}`)
    expect(urlField.querySelector('a')?.textContent).toBe('그 공고 열기')

    // 링크를 고치면 안내가 사라져요
    await type('#jf-url', 'https://example.com/jobs/new-one')
    expect(urlField.querySelector('.field-error')).toBeNull()
  })
})
