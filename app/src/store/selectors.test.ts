import { describe, expect, it } from 'vitest'
import { createSeed, type Db, type News } from '../mock'
import { homeNews, newsList, newsOutlets } from './selectors'

/** 시각이 i일 전인 소식(숫자가 작을수록 최신) */
const news = (id: string, category: News['category'], daysAgo: number): News => ({
  id, platform: 'email', category, outlet: '매체', title: `소식 ${id}`, url: `https://example.com/${id}`, content: '',
  publishedAt: new Date(Date.UTC(2026, 11, 20 - daysAgo)).toISOString(), collectedAt: '2026-12-20T00:00:00.000Z', hidden: false,
})
const dbWith = (items: News[]): Db => ({ ...createSeed(), news: items })

describe('newsList 전체 탭', () => {
  const items = [
    ...Array.from({ length: 5 }, (_, i) => news(`dev${i}`, 'dev', i)),
    ...Array.from({ length: 5 }, (_, i) => news(`ai${i}`, 'ai', i)),
    news('fin0', 'fintech', 1), news('pm0', 'pm', 2),
  ]
  const db = dbWith(items)

  it('전체 탭은 모든 소식을 발행일 최신순으로 보여 준다', () => {
    const ids = newsList(db, null).map((n) => n.id)
    expect(ids).toHaveLength(items.length)
    expect(new Set(ids)).toEqual(new Set(items.map((n) => n.id)))
    const times = newsList(db, null).map((n) => n.publishedAt)
    expect(times).toEqual([...times].sort((a, b) => b.localeCompare(a)))
  })
  it('분류 탭에서는 제한 없이 그 분류만 보인다', () => {
    expect(newsList(db, 'ai').map((n) => n.id)).toEqual(['ai0', 'ai1', 'ai2', 'ai3', 'ai4'])
    expect(newsList(db, 'dev')).toHaveLength(5)
    expect(newsList(db, 'pm').map((n) => n.id)).toEqual(['pm0'])
  })
  it('모르는 분류는 전체 탭처럼 본다', () => {
    expect(newsList(db, 'sports')).toEqual(newsList(db, null))
  })
})

describe('newsList 검색과 뉴스레터 필터', () => {
  const item = (id: string, category: News['category'], outlet: string, title: string, daysAgo: number, summary?: string): News =>
    ({ ...news(id, category, daysAgo), outlet, title, summary })
  const db = dbWith([
    item('a', 'fintech', '코인바이트', '이더리움 2위 자리', 0),
    item('b', 'fintech', '데일리바이트', '한은 세종 이전', 1, '공공기관 이전 계획'),
    item('c', 'ai', 'GeekNews', 'Neon vs Opus 비교', 2),
    item('d', 'ai', '코인바이트', '테더 시총', 3),
  ])

  it('제목·매체·요약에서 두 글자 이상 검색어를 찾고 대소문자를 구분하지 않는다', () => {
    expect(newsList(db, null, { q: 'neon' }).map((n) => n.id)).toEqual(['c'])
    expect(newsList(db, null, { q: '코인' }).map((n) => n.id)).toEqual(['a', 'd'])
    expect(newsList(db, null, { q: '이전 계획' }).map((n) => n.id)).toEqual(['b'])
  })
  it('한 글자 검색어는 무시한다', () => {
    expect(newsList(db, null, { q: '이' })).toHaveLength(4)
  })
  it('뉴스레터(매체)를 고르면 그 매체 글만 최신순으로 보인다', () => {
    expect(newsList(db, null, { outlet: '코인바이트' }).map((n) => n.id)).toEqual(['a', 'd'])
  })
  it('분류 탭·검색·매체 필터가 함께 걸린다', () => {
    expect(newsList(db, 'ai', { outlet: '코인바이트', q: '테더' }).map((n) => n.id)).toEqual(['d'])
    expect(newsList(db, 'fintech', { outlet: '코인바이트', q: '테더' })).toEqual([])
  })
  it('newsOutlets는 보이는 소식의 매체 이름을 중복 없이 한글 먼저 가나다순으로 준다', () => {
    expect(newsOutlets(db)).toEqual(['데일리바이트', '코인바이트', 'GeekNews'])
  })
})

describe('homeNews', () => {
  it('핀테크 2·PM 1·개발 1을 먼저 두고, AI는 남은 글에만 들어간다', () => {
    const db = dbWith([
      news('ai0', 'ai', 0), news('ai1', 'ai', 1),
      news('fin0', 'fintech', 2), news('fin1', 'fintech', 3), news('fin2', 'fintech', 4),
      news('pm0', 'pm', 5), news('pm1', 'pm', 6), news('dev0', 'dev', 7), news('dev1', 'dev', 8),
    ])
    expect(homeNews(db).map((n) => n.id)).toEqual(['fin0', 'fin1', 'pm0', 'dev0', 'ai0', 'ai1', 'fin2', 'pm1', 'dev1'])
  })
})
