import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UiProvider } from '../components/Ui'
import { DemoStoreProvider } from '../store/DemoStore'
import { useStore } from '../store/AppStore'
import * as A from '../store/actions'
import { createSeed, type Db, type Job } from '../mock'
import { JobForm } from './AdminForms'
import { JobArticle } from './FeedDetail'

// SPEC JOB-05·ADMIN-01: 본문이 그림뿐인 공고는 파일을 저장하지 않고 원본 이미지 주소로 본문에 보여 줘요.
vi.mock('../lib/analytics', async (orig) => ({ ...(await orig<typeof import('../lib/analytics')>()), track: vi.fn() }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const A1 = 'https://pds.saramin.co.kr/recruit/a.png'
const B1 = 'https://i.ibb.co/x/b.png'

let root: Root
let box: HTMLDivElement
let db: Db | undefined

function Peek({ children }: { children: ReactNode }) {
  db = useStore().db
  return <>{children}</>
}

async function render(el: ReactNode) {
  await act(async () => {
    root.render(<DemoStoreProvider><UiProvider><Peek>{el}</Peek></UiProvider></DemoStoreProvider>)
  })
}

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

const submit = () => click([...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === '등록'))
const images = () => [...box.querySelectorAll<HTMLImageElement>('.doc-body img')]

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

const imageJob = (over: Partial<Job> = {}): Job => ({ ...createSeed().jobs[0]!, content: '', imageUrls: [A1, B1], hidden: false, ...over })

describe('상세 본문의 이미지', () => {
  it('순서대로 lazy·no-referrer·alt로 보여 주고, 본문 없음 안내는 없어요', async () => {
    await render(<JobArticle job={imageJob()} />)
    expect(images().map((i) => i.getAttribute('src'))).toEqual([A1, B1])
    for (const img of images()) {
      expect(img.getAttribute('loading')).toBe('lazy')
      expect(img.getAttribute('referrerpolicy')).toBe('no-referrer')
      expect(img.getAttribute('class')).toBe('doc-image')
      expect(img.alt).toContain(createSeed().jobs[0]!.company)
    }
    expect(images()[1]!.alt).toContain('2/2')
    expect(box.querySelector('.doc-body')!.textContent).toBe('')
  })

  it('불러오지 못한 그림 자리에는 원문에서 확인하라는 안내를 보여 줘요', async () => {
    await render(<JobArticle job={imageJob()} />)
    await act(async () => { images()[0]!.dispatchEvent(new Event('error')) })
    expect(images().map((i) => i.getAttribute('src'))).toEqual([B1])
    expect(box.querySelector('.doc-body')!.textContent).toContain('원문에서 확인하세요')
  })

  it('글 본문이 있으면 글 아래에 그림을 둬요', async () => {
    await render(<JobArticle job={imageJob({ content: '주요 업무 안내', imageUrls: [A1] })} />)
    expect(box.querySelector('.doc-body')!.textContent).toBe('주요 업무 안내')
    expect(images()).toHaveLength(1)
  })

  it('허용하지 않은 주소는 요청하지 않고, 남는 게 없으면 본문 없음 안내를 보여 줘요', async () => {
    await render(<JobArticle job={imageJob({ imageUrls: ['https://images.example.com/a.png', 'http://i.ibb.co/a.png'] })} />)
    expect(images()).toHaveLength(0)
    expect(box.querySelector('.doc-body')!.textContent).toContain('원문에서 확인하세요')
  })
})

describe('데모 저장', () => {
  it('고칠 때 imageUrls를 빼면 그대로, []면 지워요', () => {
    const input: A.JobInput = { ...imageJob(), imageUrls: [A1] }
    const created = A.saveJob({ ...createSeed(), jobs: [] }, input)
    const j = created.jobs[0]!
    expect(j.imageUrls).toEqual([A1])
    const { imageUrls: _i, ...rest } = input
    expect(A.saveJob(created, rest, j.id).jobs[0]!.imageUrls).toEqual([A1])
    expect(A.saveJob(created, { ...rest, imageUrls: [] }, j.id).jobs[0]!.imageUrls).toEqual([])
    expect(A.saveJob({ ...createSeed(), jobs: [] }, rest).jobs[0]!.imageUrls).toEqual([])
  })
})

describe('관리자 폼', () => {
  async function fill() {
    await render(<JobForm />)
    await click(box.querySelector('#jf-platform button'))
    await type('#jf-company', '가상회사')
    await type('#jf-title', '그림 공고')
    await type('#jf-url', 'https://example.com/jobs/image')
    const domain = box.querySelector<HTMLSelectElement>('#jf-domain')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(domain, 'fintech')
      domain.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await click(box.querySelector('.deadline-row input[type="checkbox"]'))
  }

  it('이미지 주소가 있으면 글 본문 없이 등록돼요(한 줄에 하나, 빈 줄은 버려요)', async () => {
    await fill()
    await type('#jf-images', `  ${A1}\n\n${B1}\n`)
    expect(images()).toHaveLength(2) // 미리보기
    await submit()
    expect(db!.jobs[0]).toMatchObject({ title: '그림 공고', content: '', imageUrls: [A1, B1] })
  })

  it('허용하지 않은 주소나 11개는 몇 번째인지 알리고 저장하지 않아요', async () => {
    await fill()
    const before = db!.jobs.length
    await type('#jf-images', `${A1}\nhttps://images.example.com/a.png`)
    await submit()
    expect(box.textContent).toContain('2번째 주소는 넣을 수 없어요')
    await type('#jf-images', Array.from({ length: 11 }, (_, i) => `${A1}?n=${i}`).join('\n'))
    await submit()
    expect(box.textContent).toContain('이미지 주소는 10개까지예요')
    expect(db!.jobs).toHaveLength(before)
  })

  it('본문도 이미지 주소도 없으면 지금처럼 본문을 채우라고 해요', async () => {
    await fill()
    const before = db!.jobs.length
    await submit()
    expect(db!.jobs).toHaveLength(before)
  })
})
