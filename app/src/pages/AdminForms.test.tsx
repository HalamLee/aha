import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { UiProvider } from '../components/Ui'
import { DemoStoreProvider } from '../store/DemoStore'
import { useStore } from '../store/AppStore'
import type { Db } from '../mock'
import { JobForm, NewsForm } from './AdminForms'
import { NewsArticle, NewsDetail } from './FeedDetail'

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

describe('JobForm 새 채용공고', () => {
  it('빈 칸으로 [등록]하면 필수 칸 아래 "필수 항목이에요"가 떠요', async () => {
    await render(<JobForm />)
    await click(buttonOf('등록'))
    const errors = [...box.querySelectorAll('.field-error')].map((p) => p.textContent)
    expect(errors).toContain('필수 항목이에요')
    expect(errors.filter((t) => t === '필수 항목이에요').length).toBeGreaterThanOrEqual(5)
    expect(document.activeElement?.closest('#jf-platform')).not.toBeNull()
  })

  it('지역은 서울이 기본이고, 경기 공고를 고치면 지금 지역이 채워져 있고 저장해도 남아요', async () => {
    const region = () => box.querySelector<HTMLSelectElement>('#jf-region')!
    await render(<JobForm />)
    expect([...region().options].map((o) => [o.value, o.textContent])).toEqual([['seoul', '서울'], ['gyeonggi', '경기(판교)']])
    expect(region().value).toBe('seoul')
    const target = db!.jobs.find((j) => j.region === 'gyeonggi')!
    await render(<JobForm key="edit" id={target.id} />)
    expect(region().value).toBe('gyeonggi')
    await type('#jf-title', '제목만 고친 공고')
    await click(buttonOf('저장'))
    expect(db!.jobs.find((j) => j.id === target.id)).toMatchObject({ title: '제목만 고친 공고', region: 'gyeonggi' })
    await render(<JobForm key="again" id={target.id} />)
    await act(async () => { region().value = 'seoul'; region().dispatchEvent(new Event('change', { bubbles: true })) })
    await click(buttonOf('저장'))
    expect(db!.jobs.find((j) => j.id === target.id)!.region).toBe('seoul')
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
    expect(urlField.querySelector('a')?.getAttribute('href')).toBe(`/jobs/${existing.id}`)
    expect(urlField.querySelector('a')?.textContent).toBe('그 공고 열기')

    // 링크를 고치면 안내가 사라져요
    await type('#jf-url', 'https://example.com/jobs/new-one')
    expect(urlField.querySelector('.field-error')).toBeNull()
  })
})

describe('소식 인사이트 콜아웃', () => {
  it('등록 폼에서 검증·미리보기 후 상세에 표시하고 수정 폼에서 비우면 사라져요', async () => {
    await render(<NewsForm />)
    const field = box.querySelector('#nf-insight')!.closest('.field')!
    expect(field.querySelector('.count')?.textContent).toBe('0 / 1,500')
    await click(buttonOf('이메일 뉴스레터'))
    await click(buttonOf('핀테크'))
    await type('#nf-outlet', '결제 노트')
    await type('#nf-title', '결제 단계 줄이기')
    await type('#nf-url', 'https://example.com/insight')
    await type('#nf-content', '[배경]\n기존 본문')
    for (const value of ['가'.repeat(1501), '기획\u202e관점']) {
      await type('#nf-insight', value)
      await click(buttonOf('등록'))
      expect(document.activeElement?.id).toBe('nf-insight')
      expect(field.querySelector('.field-error')).not.toBeNull()
    }
    const insight = '요약 <b>그대로</b>\n\n- 첫 화면\n- 다음 화면'
    await type('#nf-insight', insight)
    expect(box.querySelector('.adm-preview .news-insight')?.textContent).toContain('요약 <b>그대로</b>')
    await click(buttonOf('등록'))
    const item = db!.news[0]!
    expect(item.insight).toBe(insight)
    await render(<NewsDetail id={item.id} />)
    const callout = box.querySelector('.news-insight')!
    expect(callout.previousElementSibling?.className).toBe('doc-head')
    expect(callout.nextElementSibling?.querySelector('h2')?.textContent).toBe('배경')
    expect(callout.querySelector('b')).toBeNull()
    expect([...callout.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['첫 화면', '다음 화면'])
    await render(<NewsForm id={item.id} />)
    expect(box.querySelector<HTMLTextAreaElement>('#nf-insight')!.value).toBe(insight)
    await type('#nf-insight', '  ')
    await click(buttonOf('저장'))
    await render(<NewsDetail id={item.id} />)
    expect(box.querySelector('.news-insight')).toBeNull()
    expect(box.querySelector('.doc-body')?.textContent).toContain('기존 본문')
  })
})


it('긱뉴스는 인사이트 아래에 편집 본문을 보여 주고 빈 본문은 숨겨요', async () => {
  await render(<NewsForm />)
  const n = { ...db!.news[0]!, platform: 'geeknews' as const, summary: '복제하지 않는 원문 요약', content: '[주요 내용]\n읽기 좋게 정리한 설명\n\n- 출처를 확인해 보세요', insight: '기획자 의견\n- 사용자 권한을 먼저 확인해 보세요' }
  await render(<NewsArticle n={n} preview />)
  expect(box.querySelector('.news-insight')?.textContent).toContain('사용자 권한을 먼저 확인해 보세요')
  const body = box.querySelector('.doc-body')!
  expect(body.querySelector('h2')?.textContent).toBe('주요 내용')
  expect(body.textContent).toContain('읽기 좋게 정리한 설명')
  expect(body.querySelector('li')?.textContent).toBe('출처를 확인해 보세요')
  expect(body.previousElementSibling?.className).toBe('news-insight')
  expect(box.querySelector('.doc-lead')).toBeNull()
  await render(<NewsArticle n={{ ...n, insight: '  ', content: '  ' }} preview />)
  expect(box.querySelector('.news-insight')).toBeNull()
  expect(box.querySelector('.doc-body')).toBeNull()
})
