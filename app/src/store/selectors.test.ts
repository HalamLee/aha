import { describe, expect, it } from 'vitest'
import { createSeed, type Db, type News } from '../mock'
import { homeNews, newsList } from './selectors'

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

  it('개발과 AI는 각각 최신 3개까지만 섞는다', () => {
    const ids = newsList(db, null).map((n) => n.id)
    expect(ids.filter((id) => id.startsWith('dev'))).toEqual(['dev0', 'dev1', 'dev2'])
    expect(ids.filter((id) => id.startsWith('ai'))).toEqual(['ai0', 'ai1', 'ai2'])
    expect(ids).toContain('fin0')
    expect(ids).toContain('pm0')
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
