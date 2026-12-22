import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createSeed } from '../mock'
import { JobArticle, NewsArticle } from './FeedDetail'

// SPEC 3절 "원문 본문 표시": 채용 본문만 소제목·목록을 더 알아보고, 소식 본문은 그대로예요
const h = vi.hoisted(() => ({ store: {} as Record<string, unknown> }))
vi.mock('../store/AppStore', () => ({ useStore: () => h.store, SIGNUP_KEY: 'aha:signup' }))
vi.mock('../components/Ui', () => ({ useUi: () => ({ toast: vi.fn(), gate: vi.fn() }) }))

const db = createSeed()
h.store = { db, me: undefined, state: 'guest', mode: 'demo', act: {} }
const content = '주요업무\n- 소개 https://example.com/a\n\n1. 설계\n• 화면\n3) 검증\n4) 배포'
const body = (html: string) => new DOMParser().parseFromString(html, 'text/html').querySelector('.doc-body')!
const tags = (el: Element) => [...el.children].map((c) => c.tagName.toLowerCase())

describe('원문 본문 표시', () => {
  it('채용 본문은 소제목·작은 소제목·목록으로 나누고 목록 속 주소도 링크예요', () => {
    const el = body(renderToStaticMarkup(<JobArticle job={{ ...db.jobs[0]!, content, imageUrls: [] }} preview />))
    expect(tags(el)).toEqual(['h2', 'ul', 'h3', 'ul', 'ol'])
    expect(el.querySelector('li a')?.getAttribute('href')).toBe('https://example.com/a')
    expect(el.querySelector('ol')?.getAttribute('start')).toBe('3')
  })

  it('소식 본문은 채용용 규칙을 쓰지 않아요', () => {
    const el = body(renderToStaticMarkup(<NewsArticle n={{ ...db.news[0]!, platform: 'newsletter' as never, content }} preview />))
    expect(el.querySelector('h2, h3')).toBeNull()
    expect(el.querySelector('li a')).toBeNull()
  })

  it('긴 소식은 목차·작은 소제목·머리말·글쓴이 줄·관련 기사 카드로 읽기 쉽게 나눠요', () => {
    const src = (n: number) => Array.from({ length: n }, (_, i) => `- 기사 ${i + 1}\nhttps://example.com/${i + 1}\n\n[디지털투데이 기자 기자] 설명 ${i + 1}`).join('\n\n')
    const text = ['[이슈한입: 그린북]', '수출은 두 배,\nBy. JUNE\nⓒ 연합뉴스', '수출은 날고, 지갑은 닫히고', '📗 성장 엔진은 쌩쌩: 정부 판단이 유지됐어요.', '내수는 아직 더뎌요.', '다음 달 지표를 함께 볼게요.',
      '[뉴스한입]', src(5), '[관련 원문 기사]', src(7)].join('\n\n')
    const el = body(renderToStaticMarkup(<NewsArticle n={{ ...db.news[0]!, platform: 'newsletter' as never, content: text }} preview />))
    expect([...el.querySelectorAll('.news-toc .chip')].map((b) => b.textContent)).toEqual(['이슈한입: 그린북', '뉴스한입', '관련 원문 기사'])
    expect(el.querySelector('h3')?.textContent).toBe('수출은 날고, 지갑은 닫히고')
    expect(el.querySelector('.news-lead')?.textContent).toBe('📗 성장 엔진은 쌩쌩:')
    expect([...el.querySelectorAll('.news-credit')].map((c) => c.textContent)).toEqual(['By. JUNE', 'ⓒ 연합뉴스'])
    const [few, many] = [...el.querySelectorAll('.news-sources')]
    expect(few!.tagName).toBe('DIV')
    expect(few!.querySelector('a p')?.textContent).toBe('설명 1')
    expect(few!.querySelectorAll(':scope > ul > li')).toHaveLength(3)
    expect(few!.querySelector('.news-sources-more summary')?.textContent).toBe('2개 더 보기')
    expect(many!.tagName).toBe('DETAILS')
    expect(many!.querySelectorAll('li')).toHaveLength(7)
  })

  it('원문이 길어 일부만 실은 소식은 앞 5,000자와 말줄임표, 원문 보기 안내를 보여 줘요', () => {
    const long = `${'가'.repeat(6000)}\n[원문 일부만 실음]`
    const html = renderToStaticMarkup(<NewsArticle n={{ ...db.news[0]!, platform: 'geeknews' as never, url: 'https://example.com/long', content: long }} preview />)
    const el = body(html)
    expect(el.textContent).toContain(`${'가'.repeat(5000)}…`)
    expect(el.textContent).not.toContain('가'.repeat(5001))
    expect(el.textContent).not.toContain('[원문 일부만 실음]')
    expect(el.textContent).toContain('원문이 길어 앞부분만 보여 드려요')
    expect(el.querySelector('.news-long a')?.getAttribute('href')).toBe('https://example.com/long')
  })

  it('일부만 실은 표시가 없는 긴 소식은 안내 없이 그대로 보여 줘요', () => {
    const el = body(renderToStaticMarkup(<NewsArticle n={{ ...db.news[0]!, platform: 'geeknews' as never, content: '가'.repeat(6000) }} preview />))
    expect(el.textContent).toContain('가'.repeat(6000))
    expect(el.querySelector('.news-long')).toBeNull()
  })

  it('링크 모음 소식은 카드를 접지 않고 한 묶음으로 다 보여 줘요', () => {
    const links = Array.from({ length: 9 }, (_, i) => `- 기사 ${i + 1}\nhttps://example.com/${i + 1}`).join('\n\n')
    const el = body(renderToStaticMarkup(<NewsArticle n={{ ...db.news[0]!, platform: 'newsletter' as never, content: `총 9개의 아티클\n\n${links}` }} preview />))
    expect(el.querySelector('.news-sources details, details.news-sources')).toBeNull()
    expect(el.querySelectorAll('.news-sources')).toHaveLength(1)
    expect(el.querySelectorAll('.news-sources li')).toHaveLength(9)
  })

  it('콜아웃은 바로 위 한 줄 요약과 같은 줄을 되풀이하지 않고 머리말을 굵게 보여요', () => {
    const n = { ...db.news[0]!, platform: 'newsletter' as never, summary: '한 호예요.', insight: '핵심 요약: 한 호예요.\n\n- 기획 관점: 나눠 보세요.' }
    const box = new DOMParser().parseFromString(renderToStaticMarkup(<NewsArticle n={n} preview />), 'text/html').querySelector('.news-insight')!
    expect(box.textContent).not.toContain('핵심 요약')
    expect(box.querySelector('li strong')?.textContent).toBe('기획 관점')
    expect(box.querySelector('li')?.textContent).toBe('기획 관점 나눠 보세요.')
  })
})
