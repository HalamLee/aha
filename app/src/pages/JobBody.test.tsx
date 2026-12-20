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
})
