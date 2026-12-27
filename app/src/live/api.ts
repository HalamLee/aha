import type { ErrorCode } from './contract'

// 서버를 부르는 유일한 길이에요(LIVE-PLAN 5.1절). 실제 모드(VITE_APP_MODE=live)에서만 불려요.
// - 같은 사이트 쿠키(로그인 세션)를 붙이고, 본문은 JSON만 보내요.
// - 쓰기 요청에는 X-User-Id(지금 화면의 회원 ID)를 붙여요. 다른 탭에서 계정이 바뀌면 서버가 409 account_changed로 막아요.
// - 20초 안에 답이 없으면 끊어요. 실패는 모두 ApiError(code)로 바꿔서 화면이 code로만 판단해요.

const TIMEOUT_MS = 20_000

/** 서버가 정한 코드 + 연결 자체가 안 된 경우 */
export type ApiErrorCode = ErrorCode | 'network' | 'timeout'

export class ApiError extends Error {
  readonly code: ApiErrorCode
  readonly status: number
  readonly field?: string
  /** 409 duplicate_url일 때 같은 원문 링크로 이미 있는 채용·소식의 ID */
  readonly id?: string
  constructor(code: ApiErrorCode, status: number, field?: string, id?: string) {
    super(code)
    this.code = code
    this.status = status
    this.field = field
    this.id = id
  }
}

let userId: string | null = null
/** 지금 화면의 회원 ID(로그인 전이면 null). 쓰기 요청의 X-User-Id가 돼요 */
export const setApiUser = (id: string | null) => { userId = id }

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** 응답 본문을 읽어요. JSON이 아니면(서버가 켜지지 못한 500 등) server_error로 봐요 */
async function readJson(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined
  const text = await res.text()
  if (!text) {
    // 본문이 없는 성공은 204뿐이에요. 그 밖의 빈 성공을 넘기면 호출하는 쪽이 r.news 같은 칸을 읽다 죽어요(AHA-67)
    if (res.ok) throw new ApiError('server_error', res.status)
    return undefined
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new ApiError('server_error', res.status)
  }
}

export async function api<T>(method: Method, path: string, body?: unknown, timeoutMs = TIMEOUT_MS): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  // bootstrap(GET)에는 붙이지 않아요. 계정이 바뀐 뒤 새 계정으로 다시 불러올 수 있어야 해요.
  if (method !== 'GET' && userId) headers['X-User-Id'] = userId

  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    })
  } catch {
    throw new ApiError(ctrl.signal.aborted ? 'timeout' : 'network', 0)
  } finally {
    window.clearTimeout(timer)
  }

  const data = await readJson(res)
  if (res.ok) return data as T
  const err = (data as { error?: { code?: ErrorCode; field?: string; id?: string } } | undefined)?.error
  throw new ApiError(err?.code ?? 'server_error', res.status, err?.field, err?.id)
}
