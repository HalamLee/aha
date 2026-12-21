import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clipRaw, LONG_MARK, LONG_SHOW, splitLong } from './rawtext'
import { sanitizeHtml } from './richtext'
import { fullTime, listDate, newsDate } from './time'

describe('시각 표시(SPEC 3절)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-19T15:00:00+09:00')) })
  afterEach(() => { vi.useRealTimers() })

  it('목록은 오늘이면 시각만, 그 밖에는 날짜만 보여요. "방금"·"n분 전"은 쓰지 않아요', () => {
    expect(listDate('2026-12-19T14:59:40+09:00')).toBe('오후 2:59')
    expect(listDate('2026-12-19T14:10:00+09:00')).toBe('오후 2:10')
    expect(listDate('2026-12-19T00:05:00+09:00')).toBe('오전 12:05')
    expect(listDate('2026-12-18T23:59:00+09:00')).toBe('26.12.18')
  })
  it('상세·댓글은 날짜와 시각을 모두, 소식 발행일은 "오늘" 또는 날짜예요', () => {
    expect(fullTime('2026-12-19T14:59:40+09:00')).toBe('26.12.19 오후 2:59')
    expect(newsDate('2026-12-19T01:00:00+09:00')).toBe('오늘')
    expect(newsDate('2026-12-18T01:00:00+09:00')).toBe('26.12.18')
  })
})

describe('clipRaw([더 보기] 기준 글자 수)', () => {
  it('기준을 넘지 않으면 접지 않고(null), 넘으면 기준 글자까지만 잘라요. 이모지도 1자예요', () => {
    expect(clipRaw('가'.repeat(3000), 3000)).toBeNull()
    expect(clipRaw(`  ${'가'.repeat(3000)}\n`, 3000)).toBeNull()
    expect(clipRaw('가'.repeat(3001), 3000)).toBe('가'.repeat(3000))
    expect(clipRaw('😀'.repeat(4001), 4000)).toBe('😀'.repeat(4000))
  })
  it('잘린 링크는 통째로 빼고, 기준에서 끝난 링크는 남겨요', () => {
    expect(clipRaw('앞 https://example.com/long', 15)).toBe('앞 ')
    expect(clipRaw('앞 https://a.kr 뒤', 14)).toBe('앞 https://a.kr')
  })
})

it('본문 링크에는 nofollow를 함께 붙여요', () => {
  expect(sanitizeHtml('<p><a href="https://example.com">링크</a></p>')).toContain('rel="noopener noreferrer nofollow"')
})

describe('splitLong(원문이 길어 일부만 실은 글)', () => {
  it('표시가 없으면 본문을 그대로 돌려줘요', () => {
    expect(splitLong('가'.repeat(9000))).toEqual({ text: '가'.repeat(9000), long: false })
  })
  it('표시가 마지막 줄에 있으면 앞 5,000자만 남기고 말줄임표를 붙이며 표시 줄은 지워요', () => {
    const r = splitLong(`${'가'.repeat(LONG_SHOW + 100)}\n${LONG_MARK}\n`)
    expect(r.long).toBe(true)
    expect(r.text).toBe(`${'가'.repeat(LONG_SHOW)}…`)
  })
  it('이미 5,000자 이하여도 일부만 실은 글이라 말줄임표를 붙여요', () => {
    expect(splitLong(`앞부분\n${LONG_MARK}`)).toEqual({ text: '앞부분…', long: true })
  })
  it('본문 중간에 표시와 같은 줄이 있어도 마지막 줄이 아니면 무시해요', () => {
    expect(splitLong(`${LONG_MARK}\n뒷글`).long).toBe(false)
  })
})
