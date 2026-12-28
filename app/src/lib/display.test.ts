import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALLOWED_TAGS as SERVER_TAGS, PALETTE_COLORS as SERVER_COLORS, CALLOUT_KINDS as SERVER_KINDS, cleanBody } from '../../server/sanitize'
import { clipRaw, LONG_MARK, LONG_SHOW, splitLong } from './rawtext'
import { ALLOWED_TAGS as WEB_TAGS, PALETTE_COLORS as WEB_COLORS, CALLOUT_KINDS as WEB_KINDS, bodyToEditorHtml, bodyToPlainText, bodyToSafeHtml, bodyToSave, sanitizeHtml } from './richtext'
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
  it('상세·댓글은 날짜와 시각을 모두 보여요', () => {
    expect(fullTime('2026-12-19T14:59:40+09:00')).toBe('26.12.19 오후 2:59')
  })
  it('소식 발행일: 오늘이면 "오늘 오후 2:35", 그 밖에는 날짜예요', () => {
    expect(newsDate('2026-12-19T01:00:00+09:00')).toBe('오늘 오전 1:00')
    expect(newsDate('2026-12-19T05:41:09.000Z')).toBe('오늘 오후 2:41')
    expect(newsDate('2026-12-18T01:00:00+09:00')).toBe('26.12.18')
  })
  it('날짜만 있는 소식(UTC 00:00으로 저장)은 오늘이면 수집 시각을 보여요 [사용자 결정, 2026-12-28, AHA-73]', () => {
    expect(newsDate('2026-12-19T00:00:00.000Z', '2026-12-19T05:38:01.393Z')).toBe('오늘 오후 2:38')
    expect(newsDate('2026-12-18T00:00:00.000Z', '2026-12-19T05:38:01.393Z')).toBe('26.12.18')
  })
  it('날짜만 있는 소식인데 수집 시각이 없으면 예전처럼 오전 9:00으로 보여요', () => {
    expect(newsDate('2026-12-19T00:00:00.000Z')).toBe('오늘 오전 9:00')
  })
  it('시각이 있는 소식은 수집 시각이 달라도 발행 시각을 그대로 보여요', () => {
    expect(newsDate('2026-12-19T05:41:09.000Z', '2026-12-19T07:00:00.000Z')).toBe('오늘 오후 2:41')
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

describe('게시글 표 표시', () => {
  it('표로 시작하는 HTML을 화면과 편집기에서 그대로 읽어요', () => {
    const html = '<table><tbody><tr><th>이름</th><th>과정</th></tr><tr><td>아하</td><td>개발</td></tr></tbody></table>'
    expect(bodyToSafeHtml(html)).toBe(html)
    expect(bodyToEditorHtml(html)).toBe(html)
    expect(bodyToPlainText(html)).toBe('이름 과정 아하 개발')
  })

  it('표의 위험한 내용과 속성을 제거해요', () => {
    const raw = '<table onclick="x()" data-test="x"><tr><td aria-label="x" style="color:red" colspan="2" rowspan="2"><script>alert(1)</script>표</td></tr></table>'
    expect(sanitizeHtml(raw)).toBe('<table><tbody><tr><td>표</td></tr></tbody></table>')
  })
})

it('서버에서 저장한 표를 화면에서 안전하게 그대로 보여요', () => {
  const raw = '<table onclick="x()"><thead><tr><th>이름</th></tr></thead><tbody><tr><td style="color:red"><script>x()</script>아하</td></tr></tbody></table>'
  const { html, length } = cleanBody(raw)
  expect(length).toBe(4)
  expect(bodyToSafeHtml(html)).toBe('<table><thead><tr><th>이름</th></tr></thead><tbody><tr><td>아하</td></tr></tbody></table>')
})

it('서버와 화면이 같은 허용 태그를 유지해요', () => {
  const raw = '<p>글<br><strong>굵게</strong><em>기울임</em><s>취소</s><a href="https://example.com">링크</a></p><h2>제목</h2><h3>제목</h3><ul><li>하나</li></ul><ol><li>둘</li></ol><blockquote>인용</blockquote><pre><code>코드</code></pre><hr><table><thead><tr><th>이름</th></tr></thead><tbody><tr><td>아하</td></tr></tbody></table><div><span>일반</span></div><div class="callout callout-success"><p><span class="rte-c-green">성공</span></p></div><script>악성</script>'
  const tagNames = (html: string) => [...new Set([...html.matchAll(/<([a-z][a-z0-9]*)[\s/>]/g)].map((match) => match[1]))].sort()
  const expected = 'p br strong em s h2 h3 ul ol li blockquote pre code a hr table thead tbody tr th td div span'.split(' ').sort()
  expect([...SERVER_TAGS].sort()).toEqual([...WEB_TAGS].sort())
  expect(SERVER_COLORS).toEqual(WEB_COLORS)
  expect(WEB_COLORS).toEqual(['red', 'orange', 'yellow', 'green', 'blue', 'gray'])
  expect(SERVER_KINDS).toEqual(WEB_KINDS)
  expect(WEB_KINDS).toEqual(['info', 'success', 'warning', 'danger'])
  expect(tagNames(cleanBody(raw).html)).toEqual(expected)
  expect(tagNames(sanitizeHtml(raw))).toEqual(expected)
})

describe('콜아웃과 색 표시', () => {
  it('콜아웃으로 시작하는 글을 읽고 본문 글자는 줄로 구분해요', () => {
    const html = '<div class="callout callout-c-blue callout-i-info"><p><span class="rte-c-red rte-h-yellow">안내</span></p></div><p>뒤</p>'
    expect(bodyToSafeHtml(html)).toBe(html)
    expect(bodyToEditorHtml(html)).toBe(html)
    expect(bodyToPlainText('<p>앞</p>' + html)).toBe('앞\n안내\n뒤')
  })

  it.each([
    '<p><span style="color:red" class="x">글</span><span class="rte-c-purple">색</span><span class="rte-h-pink">색</span></p>',
    '<div class="callout callout-hack" onclick="x()"><p>글</p></div>',
    '<div class="callout callout-info" data-x="a" style="background:red"><p><span class="rte-h-yellow rte-c-red" onclick="x()">글</span><span class="rte-c-red x">색</span><span class="rte-c-blue rte-c-green">색</span></p><table><tbody><tr><td>표</td></tr></tbody></table></div>',
  ])('화면과 서버에서 동일하게 팔레트·콜아웃 클래스만 남겨요', (raw) => {
    expect(sanitizeHtml(raw)).toBe(cleanBody(raw).html)
  })

  it('화면에서 중첩 콜아웃과 표 안 콜아웃은 일반 글로 풀어요', () => {
    const html = '<div class="callout callout-warning"><div class="callout callout-info"><p>안</p></div><table><tbody><tr><td><div class="callout callout-success"><p>표</p></div></td></tr></tbody></table></div>'
    expect(sanitizeHtml(html)).toBe('<div class="callout callout-c-yellow callout-i-warning"><p>안</p><table><tbody><tr><td><p>표</p></td></tr></tbody></table></div>')
  })
})

describe('색과 콜아웃 클래스 변형', () => {
  it.each([
    ['<p><span class="rte-C-red">가</span></p>', '<p>가</p>'],
    ['<p><span class="rte-c-red rte-c-red">가</span></p>', '<p>가</p>'],
    ['<p><span class="rte-c-rеd">가</span></p>', '<p>가</p>'],
    ['<p><span class="rte-h-yellow\trte-c-red">가</span></p>', '<p><span class="rte-c-red rte-h-yellow">가</span></p>'],
    ['<p><span class="rte-c-blue&nbsp;rte-h-green">가</span></p>', '<p><span class="rte-c-blue rte-h-green">가</span></p>'],
    ['<div class="callout CALLOUT-info"><p>가</p></div>', '<p>가</p>'],
    ['<div class="callout callout-info callout-info"><p>가</p></div>', '<p>가</p>'],
    ['<div class="callоut callout-info"><p>가</p></div>', '<p>가</p>'],
    ['<div class="callout-info\tcallout"><p>가</p></div>', '<div class="callout callout-c-blue callout-i-info"><p>가</p></div>'],
    ['<div class="callout&nbsp;callout-warning"><p>가</p></div>', '<div class="callout callout-c-yellow callout-i-warning"><p>가</p></div>'],
  ])('서버와 화면의 클래스 검사 결과가 동일해요', (raw, expected) => {
    expect(cleanBody(raw).html).toBe(expected)
    expect(sanitizeHtml(raw)).toBe(expected)
  })
})

it('색 900구간의 중첩 span을 합쳐 60,000자 미만으로 저장해요', () => {
  const raw = '<p>' + '<span class="rte-c-red"><span class="rte-h-yellow">가</span></span>나'.repeat(900) + '</p>'
  expect(raw.length).toBeGreaterThan(60000)
  const saved = bodyToSave(raw)
  expect(saved).toBe('<p>' + '<span class="rte-c-red rte-h-yellow">가</span>나'.repeat(900) + '</p>')
  expect(saved.length).toBeLessThan(60000)
  expect(cleanBody(saved)).toEqual({ html: saved, length: 1800 })
})

it('서로 다른 범위의 두 색 및 같은 종류의 중첩 span은 합치지 않아요', () => {
  const raw = '<p><span class="rte-c-red">가<span class="rte-h-yellow">나</span>다</span><span class="rte-c-red"><span class="rte-c-blue">라</span></span></p>'
  expect(bodyToSave(raw)).toBe(raw)
})

it.each([
  '<div class="callout callout-info"><div><div class="callout callout-warning"><p>안</p></div></div></div>',
  '<div class="callout callout-info"><ul><li><div class="callout callout-warning"><p>안</p></div></li></ul></div>',
  '<div class="callout callout-info"><blockquote><div class="callout callout-warning"><p>안</p></div></blockquote></div>',
])('다른 블록을 사이에 넣은 중첩 콜아웃도 저장에서 거부하고 화면에서는 풀어요', (raw) => {
  expect(cleanBody(raw)).toEqual({ html: '', length: 0, calloutError: 'nested callouts are not allowed' })
  const el = document.createElement('div')
  el.innerHTML = sanitizeHtml(raw)
  expect(el.querySelectorAll('.callout')).toHaveLength(1)
  expect(el.textContent).toBe('안')
})

it('콜아웃 속 표가 11행이면 서버에서 거부해요', () => {
  const raw = '<div class="callout callout-info"><table><tbody>' + '<tr><td>가</td></tr>'.repeat(11) + '</tbody></table></div>'
  expect(cleanBody(raw)).toEqual({ html: '', length: 0, tableError: 'table must be at most 10 rows and 6 columns' })
})

it.each([
  '<svg><foreignObject><p onclick="x()">위험</p></foreignObject><script>alert(1)</script></svg>',
  '<math><mtext><script>alert(1)</script></mtext></math>',
  '<noscript><img src=x onerror="alert(1)"></noscript>',
  '<template><script>alert(1)</script><img src=x onerror="alert(1)"></template>',
])('콜아웃 안 외부 요소·공격 태그와 속성을 차단해요', (attack) => {
  const raw = '<div class="callout callout-info"><p>안전</p>' + attack + '</div>'
  for (const result of [cleanBody(raw).html, sanitizeHtml(raw)]) {
    expect(result).toContain('<div class="callout callout-c-blue callout-i-info">')
    expect(result).toContain('안전')
    expect(result).not.toMatch(/<(?:svg|math|noscript|template|img|script)|on(?:click|error)=/i)
  }
})

describe('표 셀 크기 표시', () => {
  it.each([
    ['width:120px; height:60px', ' style="width: 120px; height: 60px"'],
    ['width:9999px; height:1px', ' style="width: 600px; height: 32px"'],
    ['width:1px; height:999px', ' style="width: 48px; height: 400px"'],
    ['width:120.6px; height:60.4px', ' style="width: 121px; height: 60px"'],
    ['width:100%; height:60px; position:fixed;', ' style="height: 60px"'],
    ['width:100px !important; height:calc(1px+1px)', ''],
    ['/*;width:100px;*/ height:50px', ''],
    ['Width:100px; height:60PX', ''],
    ['background:url(javascript:x); width:120px;;', ' style="width: 120px"'],
    ['background:url("x;width:100px;y"); height:60px', ' style="height: 60px"'],
  ])('서버와 화면에서 같은 크기 스타일만 남겨요', (style, expected) => {
    const raw = `<table style="width:500px"><colgroup><col width="500"></colgroup><tbody><tr><td style='${style}' width="80" colwidth="100,200" onclick="x()">가</td></tr></tbody></table>`
    const html = `<table><tbody><tr><td${expected}>가</td></tr></tbody></table>`
    expect(cleanBody(raw).html).toBe(html)
    expect(bodyToSafeHtml(raw)).toBe(html)
    expect(bodyToSave(raw)).toBe(html)
  })

  it('크기를 지정한 표도 미리보기에는 글자만 남아요', () => {
    const raw = '<table><tbody><tr><th style="width:120px">이름</th><td style="height:60px">아하</td></tr></tbody></table>'
    expect(bodyToPlainText(raw)).toBe('이름 아하')
  })
})

describe('표 크기 스타일 우회 회귀', () => {
  it.each([
    ['wid\\th:100px', ''],
    ['\\77 idth:100px', ''],
    ['width:\\31 00px', ''],
    ['width:１００px', ''],
    ['ｗidth:100px', ''],
    ['width:\u00a0100px; height:\t60px', 'width: 100px; height: 60px'],
    ['width&#58;100&#x70;x&semi;height&colon;60px', 'width: 100px; height: 60px'],
    ['width:1e3px; height:-60px', ''],
  ])('스타일 변형 %s을 같은 규칙으로 정리해요', (style, expected) => {
    const raw = `<table><tbody><tr><td style="${style}">가</td></tr></tbody></table>`
    const html = `<table><tbody><tr><td${expected ? ' style="' + expected + '"' : ''}>가</td></tr></tbody></table>`
    expect(cleanBody(raw).html).toBe(html)
    expect(bodyToSafeHtml(raw)).toBe(html)
  })

  it('중복 크기 속성은 첫 번째만 쓰고 닫히지 않은 따옴표도 안전해요', () => {
    const duplicate = '<table><tbody><tr><td style="width: 120px" style="width:999px;position:fixed">가</td></tr></tbody></table>'
    const expected = '<table><tbody><tr><td style="width: 120px">가</td></tr></tbody></table>'
    expect(cleanBody(duplicate).html).toBe(expected)
    expect(bodyToSafeHtml(duplicate)).toBe(expected)
    const malformed = '<table><tbody><tr><td style="width:120px;position:fixed>가</td></tr></tbody></table>'
    for (const result of [cleanBody(malformed).html, bodyToSafeHtml(malformed)]) {
      expect(result).not.toMatch(/style=|position:fixed|width:120px/)
    }
  })
})

it.each([
  ['callout-i-star callout-c-orange callout-info callout', 'callout callout-c-orange callout-i-star'],
  ['callout callout-success callout-c-hack callout-i-hack', 'callout callout-c-green callout-i-check'],
  ['callout callout-c-gray callout-i-flag', 'callout callout-c-gray callout-i-flag'],
  ['callout callout-info callout-i-pin', 'callout callout-c-blue callout-i-pin'],
  ['callout', ''],
  ['callout callout-c-red', ''],
  ['callout callout-i-star', ''],
  ['callout callout-c-hack callout-i-star', ''],
  ['callout callout-c-red callout-i-hack', ''],
  ['callout callout-info callout-warning', ''],
  ['callout callout-warning callout-c-red callout-c-blue', ''],
  ['callout callout-info callout-i-heart callout-i-heart', ''],
  ['callout callout-danger other', ''],
  ['callout callout-warning', 'callout callout-c-yellow callout-i-warning'],
  ['callout callout-danger', 'callout callout-c-red callout-i-danger'],
])('콜아웃 커스텀 클래스 %s를 서버와 화면에서 같은 형식으로 정리해요', (classes, expected) => {
  const html = `<div class="${classes}" style="color:red" onclick="x()" data-color="red"><p>가</p></div>`
  const output = expected ? `<div class="${expected}"><p>가</p></div>` : '<p>가</p>'
  expect(cleanBody(html)).toEqual({ html: output, length: 1 })
  expect(sanitizeHtml(html)).toBe(output)
})

it('커스텀 콜아웃의 중첩·표 안 배치가 화면에서 풀려요', () => {
  const inner = '<div class="callout callout-info callout-c-red callout-i-star"><p>안</p></div>'
  const raw = `<div class="callout callout-success callout-i-pin">${inner}</div><table><tbody><tr><td>${inner}</td></tr></tbody></table>`
  expect(sanitizeHtml(raw)).toBe('<div class="callout callout-c-green callout-i-pin"><p>안</p></div><table><tbody><tr><td><p>안</p></td></tr></tbody></table>')
})

it('새 형식 콜아웃으로 시작하는 본문도 HTML로 읽고 저장 결과가 그대로예요', () => {
  const html = '<div class="callout callout-c-gray callout-i-heart"><p>안내</p></div>'
  for (const result of [bodyToSafeHtml(html), bodyToEditorHtml(html), bodyToSave(html), cleanBody(html).html]) expect(result).toBe(html)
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
