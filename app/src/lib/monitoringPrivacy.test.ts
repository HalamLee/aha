import { describe, expect, it } from 'vitest'
import { cleanUrl, scrubBreadcrumb, scrubEvent, scrubText, sentryEnvironment } from './monitoringPrivacy'

describe('scrubText', () => {
  it('이메일·긴 숫자·큰따옴표 안의 값을 가려요', () => {
    expect(scrubText('user hong@example.com failed')).toBe('user [이메일] failed')
    expect(scrubText('call 010-1234-5678 now')).toBe('call [숫자] now')
    expect(scrubText('invalid input syntax for type uuid: "내 글 제목"')).toBe('invalid input syntax for type uuid: "[값]"')
  })

  it('보통 오류 문구는 그대로 둬요', () => {
    const message = "Cannot read properties of undefined (reading 'title')"
    expect(scrubText(message)).toBe(message)
  })
})

describe('cleanUrl', () => {
  it('질의 문자열을 해시 앞뒤 모두에서 빼요', () => {
    expect(cleanUrl('https://aha.example.com/?analytics=off#/board?q=비밀')).toBe('https://aha.example.com/#/board')
    expect(cleanUrl('https://aha.example.com/api/posts?x=1')).toBe('https://aha.example.com/api/posts')
    expect(cleanUrl('https://aha.example.com/#/board/abc')).toBe('https://aha.example.com/#/board/abc')
  })
})

describe('scrubBreadcrumb', () => {
  it('콘솔·클릭 기록은 버려요', () => {
    expect(scrubBreadcrumb({ category: 'console', message: '홍길동 hong@example.com' })).toBeNull()
    expect(scrubBreadcrumb({ category: 'ui.click', message: 'button[aria-label="홍길동 프로필"]' })).toBeNull()
    expect(scrubBreadcrumb({ message: '분류 없음' })).toBeNull()
  })

  it('서버 요청 기록은 방법·상태·검색어 뺀 주소만 남겨요', () => {
    const crumb = scrubBreadcrumb({
      category: 'fetch',
      message: 'secret',
      data: { method: 'POST', status_code: 500, url: '/api/posts?q=비밀', request_body_size: 10, response_body: '본문' },
    })
    expect(crumb).toEqual({ category: 'fetch', data: { method: 'POST', status_code: 500, url: '/api/posts' } })
  })
})

describe('scrubEvent', () => {
  it('사용자·쿠키·헤더·본문·질의·서버 이름·추가 값을 지우고 문구를 가려요', () => {
    const event = {
      message: 'hong@example.com',
      user: { id: 'u1', email: 'hong@example.com', ip_address: '1.2.3.4', username: '홍길동' },
      server_name: 'host-1',
      extra: { body: '<p>글 내용</p>' },
      request: {
        url: 'https://aha.example.com/#/board?q=비밀',
        headers: { 'User-Agent': 'Mozilla/5.0', Cookie: 'session=abc', Referer: 'https://aha.example.com/#/board?q=비밀' },
        cookies: { session: 'abc' },
        data: { title: '글 제목', body: '<p>글 내용</p>' },
        query_string: 'q=비밀',
      },
      exception: { values: [{ type: 'Error', value: 'user "홍길동" hong@example.com' }] },
      breadcrumbs: [{ category: 'console', message: '글 내용' }, { category: 'navigation', data: { from: '/#/a?q=1', to: '/#/b' } }],
      tags: { route: 'POST /api/posts' },
    }
    const out = scrubEvent(event)
    const text = JSON.stringify(out)
    for (const secret of ['hong@example.com', '1.2.3.4', '홍길동', 'session=abc', '글 내용', '글 제목', '비밀', 'host-1']) {
      expect(text).not.toContain(secret)
    }
    expect(out.request).toEqual({ url: 'https://aha.example.com/#/board', headers: { 'User-Agent': 'Mozilla/5.0' } })
    expect(out.exception?.values?.[0]).toEqual({ type: 'Error', value: 'user "[값]" [이메일]' })
    expect(out.breadcrumbs).toEqual([{ category: 'navigation', data: { from: '/#/a', to: '/#/b' } }])
    expect(out).toMatchObject({ tags: { route: 'POST /api/posts' } })
    // 원본은 그대로예요
    expect(event.user.email).toBe('hong@example.com')
  })
})

describe('sentryEnvironment', () => {
  it('운영·개발계·로컬로 나눠요', () => {
    expect(sentryEnvironment('production')).toBe('production')
    expect(sentryEnvironment('preview')).toBe('development')
    expect(sentryEnvironment(undefined)).toBe('local')
  })
})
