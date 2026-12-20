// 오류 수집(Sentry)으로 보내기 직전에 개인정보를 지워요. 화면(src/lib/sentry.ts)과 서버(server/sentry.ts)가 함께 써요.
//
// 보내지 않는 것: 이름·이메일·IP·쿠키·요청 본문·글 내용·검색어. 사용자 정보(user)는 통째로 빼고,
// 요청은 주소(검색어 뺀 것)와 브라우저 종류만 남겨요. 오류 문구 속 이메일·전화번호·큰따옴표 안의 값은 가려요.
// Sentry 패키지를 불러오지 않아서 테스트와 서버가 그대로 쓸 수 있어요. 타입은 필요한 칸만 적었어요.

export interface ScrubbableBreadcrumb {
  category?: string
  message?: string
  data?: Record<string, unknown>
}

export interface ScrubbableEvent {
  message?: string
  user?: unknown
  server_name?: string
  extra?: unknown
  request?: {
    url?: string
    headers?: Record<string, string>
    cookies?: unknown
    data?: unknown
    query_string?: unknown
    env?: unknown
  }
  exception?: { values?: { value?: string }[] }
  breadcrumbs?: ScrubbableBreadcrumb[]
  contexts?: Record<string, unknown>
}

const EMAIL = /[^\s"'<>()@]+@[^\s"'<>()@]+\.[^\s"'<>()@]+/g
// 010-1234-5678, 01012345678 같은 숫자 9자리 이상(전화번호·계좌 등)
const LONG_NUMBER = /\d[\d -]{7,}\d/g
// DB 오류는 사용자가 보낸 값을 큰따옴표에 넣어 알려 줘요(예: invalid input syntax for type uuid: "…")
const QUOTED = /"[^"\n]*"/g

/** 오류 문구에서 사람을 알아볼 수 있는 값을 가려요. */
export function scrubText(text: string): string {
  return text.replace(EMAIL, '[이메일]').replace(QUOTED, '"[값]"').replace(LONG_NUMBER, '[숫자]')
}

/**
 * 주소에서 검색어 같은 질의 문자열을 빼요. 예전 해시 주소의 # 뒤 ?도 빼요.
 * https://x/#/board?q=검색어 → https://x/#/board
 */
export function cleanUrl(url: string): string {
  const [front = '', ...hashParts] = url.split('#')
  const base = front.split('?')[0]!
  if (hashParts.length === 0) return base
  return `${base}#${hashParts.join('#').split('?')[0]}`
}

/** 남길 기록(breadcrumb): 화면 이동과 서버 요청만. 콘솔·클릭 기록에는 화면 글자가 섞일 수 있어 버려요. */
const KEEP_CATEGORIES = new Set(['navigation', 'fetch', 'xhr'])
const KEEP_DATA = ['method', 'status_code']
const URL_DATA = ['url', 'from', 'to']

export function scrubBreadcrumb<B extends ScrubbableBreadcrumb>(crumb: B): B | null {
  if (!crumb.category || !KEEP_CATEGORIES.has(crumb.category)) return null
  const data: Record<string, unknown> = {}
  for (const key of KEEP_DATA) if (crumb.data?.[key] !== undefined) data[key] = crumb.data[key]
  for (const key of URL_DATA) {
    const value = crumb.data?.[key]
    if (typeof value === 'string') data[key] = cleanUrl(value)
  }
  const { message: _message, ...rest } = crumb
  return { ...rest, data } as B
}

/** Sentry로 보낼 사건 하나를 정리해요. 원본은 바꾸지 않고 새 객체를 돌려줘요. */
export function scrubEvent<E extends ScrubbableEvent>(event: E): E {
  const { user: _user, server_name: _server, extra: _extra, ...rest } = event
  const out: ScrubbableEvent = { ...rest }
  if (event.message !== undefined) out.message = scrubText(event.message)
  if (event.request) {
    const userAgent = event.request.headers?.['User-Agent'] ?? event.request.headers?.['user-agent']
    out.request = {
      ...(event.request.url ? { url: cleanUrl(event.request.url) } : {}),
      ...(userAgent ? { headers: { 'User-Agent': userAgent } } : {}),
    }
  }
  if (event.exception?.values) {
    out.exception = {
      ...event.exception,
      values: event.exception.values.map((value) =>
        value.value === undefined ? value : { ...value, value: scrubText(value.value) },
      ),
    }
  }
  if (event.breadcrumbs) {
    out.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb).filter((crumb): crumb is ScrubbableBreadcrumb => crumb !== null)
  }
  return out as E
}

/** 배포 환경 이름(VITE_APP_ENV) → Sentry environment. 개발계(preview)는 development로 나눠요. */
export function sentryEnvironment(appEnv: string | undefined): 'production' | 'development' | 'local' {
  if (appEnv === 'production') return 'production'
  if (appEnv === 'preview') return 'development'
  return 'local'
}
