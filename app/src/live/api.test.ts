import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, ApiError } from './api'

// 응답이 늦는 요청(요즘IT 수집은 40초쯤)은 호출하는 쪽이 제한 시간을 늘릴 수 있어요. 기본은 20초예요.
const slowFetch = (ms: number) => vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
  const done = setTimeout(() => resolve(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })), ms)
  init?.signal?.addEventListener('abort', () => { clearTimeout(done); reject(new DOMException('aborted', 'AbortError')) })
}))
beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('기본은 20초 안에 답이 없으면 timeout이에요', async () => {
  vi.stubGlobal('fetch', slowFetch(40_000))
  const result = api('POST', '/api/slow').catch((e: unknown) => e)
  await vi.advanceTimersByTimeAsync(20_001)
  const err = await result
  expect(err).toBeInstanceOf(ApiError)
  expect((err as ApiError).code).toBe('timeout')
})

it('제한 시간을 늘리면 40초 걸려도 기다려요', async () => {
  vi.stubGlobal('fetch', slowFetch(40_000))
  const result = api<{ ok: boolean }>('POST', '/api/slow', undefined, 120_000)
  await vi.advanceTimersByTimeAsync(40_001)
  expect(await result).toEqual({ ok: true })
})

// AHA-67: 본문이 빈 성공 응답이 undefined로 넘어가면 호출하는 쪽에서 r.news를 읽다 TypeError가 나요
it.each([200, 201])('%i인데 본문이 비어 있으면 server_error예요', async (status) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status })))
  const err = await api('GET', '/api/news/n1').catch((e: unknown) => e)
  expect(err).toBeInstanceOf(ApiError)
  expect((err as ApiError).code).toBe('server_error')
})

it('204는 본문이 없어도 성공이에요', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
  expect(await api('DELETE', '/api/admin/news/n1')).toBeUndefined()
})
