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

// SPEC SRC-02·JOB-05·ADMIN-01: 같은 공고가 여러 플랫폼에 올라오면 공고는 하나, 원문 링크만 여러 개예요.
const track = vi.hoisted(() => vi.fn())
vi.mock('../lib/analytics', async (orig) => ({ ...(await orig<typeof import('../lib/analytics')>()), track }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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

async function pick(selector: string, value: string) {
  const el = box.querySelector<HTMLSelectElement>(selector)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

async function click(el: Element | null | undefined) {
  await act(async () => { (el as HTMLElement).click() })
}

const buttonOf = (text: string) => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const linkTexts = () => [...box.querySelectorAll('.doc-actions a')].map((a) => a.textContent)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  track.mockClear()
  box = document.createElement('div')
  document.body.appendChild(box)
  root = createRoot(box)
})

afterEach(async () => {
  await act(async () => root.unmount())
  box.remove()
})

const base = (): Job => ({ ...createSeed().jobs[0]!, platform: 'wanted', url: 'https://www.wanted.co.kr/wd/1', links: [], postedOn: undefined, hidden: false })

describe('데모 저장: 추가 원문 링크', () => {
  const SARAMIN = 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=5'

  it('어떤 공고의 대표·추가 링크와 겹치면 그 공고와 칸(url 또는 links.N)을 알려요', () => {
    const jobs = [{ id: 'a', url: 'https://example.com/a', links: [{ platform: 'saramin' as const, url: SARAMIN }] }]
    expect(A.jobDuplicateOf(jobs, { url: `${SARAMIN}&utm_source=x` })).toEqual({ id: 'a', field: 'url' })
    expect(A.jobDuplicateOf(jobs, { url: 'https://example.com/b', links: [{ platform: 'company', url: 'https://example.com/c' }, { platform: 'etc', url: 'http://EXAMPLE.com/a/' }] }))
      .toEqual({ id: 'a', field: 'links.1' })
    expect(A.jobDuplicateOf(jobs, { url: SARAMIN }, 'a')).toBeUndefined()
    expect(A.jobDuplicateOf([{ id: 'old', url: 'https://example.com/a' }], { url: 'https://example.com/z' })).toBeUndefined()
  })

  it('저장하면 links·게시일이 남고, 고칠 때 links를 빼면 그대로, []면 지워요', () => {
    const input: A.JobInput = { ...base(), links: [{ platform: 'saramin', url: SARAMIN }], postedOn: '2026-12-15' }
    const created = A.saveJob({ ...createSeed(), jobs: [] }, input)
    const j = created.jobs[0]!
    expect(j).toMatchObject({ links: [{ platform: 'saramin', url: SARAMIN }], postedOn: '2026-12-15' })
    const { links: _l, postedOn: _p, ...rest } = input
    const kept = A.saveJob(created, rest, j.id).jobs[0]!
    expect(kept).toMatchObject({ links: [{ platform: 'saramin', url: SARAMIN }], postedOn: '2026-12-15' })
    const cleared = A.saveJob(created, { ...rest, links: [], postedOn: '' }, j.id).jobs[0]!
    expect(cleared.links).toEqual([])
    expect(cleared.postedOn).toBeUndefined()
  })
})

describe('채용 상세(JOB-05): 플랫폼별 원문 버튼', () => {
  it('링크가 하나면 지금처럼 [원문에서 지원하기] 하나예요', async () => {
    await render(<JobArticle job={base()} />)
    expect(linkTexts()).toEqual(['원문에서 지원하기'])
    expect(box.querySelector('.doc-facts')!.textContent).toContain('원티드')
  })

  it('링크가 여럿이면 대표 링크부터 "○○에서 보기" 버튼을 보여 주고, 누른 플랫폼을 job_click에 담아요', async () => {
    const job: Job = {
      ...base(), postedOn: '2026-12-15',
      links: [{ platform: 'saramin', url: 'https://www.saramin.co.kr/x' }, { platform: 'etc', platformEtc: '링크드인', url: 'https://www.linkedin.com/jobs/view/1' }],
    }
    await render(<JobArticle job={job} />)
    expect(linkTexts()).toEqual(['원티드에서 보기', '사람인에서 보기', '링크드인에서 보기'])
    const anchors = [...box.querySelectorAll<HTMLAnchorElement>('.doc-actions a')]
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual(['https://www.wanted.co.kr/wd/1', 'https://www.saramin.co.kr/x', 'https://www.linkedin.com/jobs/view/1'])
    expect(anchors.every((a) => a.target === '_blank' && a.rel.includes('noopener'))).toBe(true)
    const facts = box.querySelector('.doc-facts')!.textContent!
    expect(facts).toContain('원티드 · 사람인 · 링크드인')
    expect(facts).toContain('게시일')
    expect(facts).toContain('26.12.15')

    await click(anchors[1])
    expect(track).toHaveBeenCalledWith('job_click', expect.objectContaining({ job_id: job.id, job_platform: 'wanted', link_platform: 'saramin', click_location: 'detail_top' }))
  })

  it('게시일을 모르면 게시일 칸이 없어요', async () => {
    await render(<JobArticle job={base()} />)
    expect(box.querySelector('.doc-facts')!.textContent).not.toContain('게시일')
  })
})

describe('관리자 공고 폼(ADMIN-01): 추가 원문 링크', () => {
  /** 필수 칸을 채워요(대표 링크 빼고) */
  async function fillRequired(url: string) {
    await click(buttonOf('원티드'))
    await type('#jf-company', '가상회사')
    await type('#jf-title', '가상 공고 제목')
    await type('#jf-url', url)
    await pick('#jf-domain', 'fintech')
    await click(box.querySelector('.deadline-row input[type="checkbox"]'))
    await type('#jf-content', '본문')
  }

  it('[링크 추가]로 플랫폼·주소를 넣어 저장하고, [삭제]로 뺄 수 있어요. 게시일도 저장해요', async () => {
    await render(<JobForm />)
    await fillRequired('https://www.wanted.co.kr/wd/900')
    await type('#jf-posted', '2026-12-10')
    await click(buttonOf('링크 추가'))
    await click(buttonOf('링크 추가'))
    expect(box.querySelectorAll('.link-row').length).toBe(2)
    await pick('#jf-link-0-platform', 'saramin')
    await type('#jf-link-0-url', 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=900')
    await click(box.querySelector('#jf-link-1 button[aria-label^="삭제"]'))
    expect(box.querySelectorAll('.link-row').length).toBe(1)
    await click(buttonOf('등록'))
    const saved = db!.jobs.find((j) => j.url === 'https://www.wanted.co.kr/wd/900')!
    expect(saved.links).toEqual([{ platform: 'saramin', url: 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=900' }])
    expect(saved.postedOn).toBe('2026-12-10')
  })

  it('빈 추가 링크 줄·대표와 같은 링크는 저장하지 않고 그 줄에 알려요', async () => {
    await render(<JobForm />)
    await fillRequired('https://www.wanted.co.kr/wd/901')
    const before = db!.jobs.length
    await click(buttonOf('링크 추가'))
    await click(buttonOf('등록'))
    expect(db!.jobs.length).toBe(before)
    expect(box.querySelector('#jf-link-0')!.textContent).toContain('필수 항목이에요')
    await pick('#jf-link-0-platform', 'wanted')
    await type('#jf-link-0-url', 'https://www.wanted.co.kr/wd/901?utm_source=x')
    await click(buttonOf('등록'))
    expect(db!.jobs.length).toBe(before)
    expect(box.querySelector('#jf-link-0')!.textContent).toContain('이미 넣은 링크와 같아요')
  })

  it('다른 공고의 링크와 같은 추가 링크는 그 줄 아래에 "이미 등록된 링크예요"를 보여 줘요', async () => {
    await render(<JobForm />)
    const existing = db!.jobs[0]!
    const before = db!.jobs.length
    await fillRequired('https://www.wanted.co.kr/wd/902')
    await click(buttonOf('링크 추가'))
    await pick('#jf-link-0-platform', 'company')
    await type('#jf-link-0-url', existing.url)
    await click(buttonOf('등록'))
    expect(db!.jobs.length).toBe(before)
    const row = box.querySelector('#jf-link-0')!
    expect(row.textContent).toContain('이미 등록된 링크예요')
    expect(row.querySelector(`a[href="#/jobs/${existing.id}"]`)).not.toBeNull()
  })
})
