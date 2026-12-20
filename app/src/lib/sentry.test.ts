import * as Sentry from '@sentry/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(async () => {
  await Sentry.close()
  vi.unstubAllEnvs()
  vi.resetModules()
})

async function load(env: Record<string, string>) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  vi.resetModules()
  return import('./sentry')
}

describe('startSentry', () => {
  it('데모이거나 DSN이 없으면 켜지 않아요', async () => {
    expect((await load({ VITE_APP_MODE: 'demo', VITE_SENTRY_DSN: 'https://k@o0.ingest.us.sentry.io/0' })).startSentry()).toEqual({})
    expect((await load({ VITE_APP_MODE: 'live', VITE_SENTRY_DSN: '' })).startSentry()).toEqual({})
    expect(Sentry.isInitialized()).toBe(false)
  })

  it('보내는 내용에 사용자·쿠키·검색어·콘솔 기록·오류 속 이메일이 없어요', async () => {
    const bodies: string[] = []
    const transport = (options: Parameters<typeof Sentry.createTransport>[0]) =>
      Sentry.createTransport(options, async (request) => {
        bodies.push(typeof request.body === 'string' ? request.body : new TextDecoder().decode(request.body))
        return { statusCode: 200 }
      })
    const { startSentry } = await load({
      VITE_APP_MODE: 'live',
      VITE_APP_ENV: 'production',
      VITE_SENTRY_DSN: 'https://k@o0.ingest.us.sentry.io/0',
    })
    const options = startSentry(transport)
    expect(options.onUncaughtError).toBeTypeOf('function')

    document.cookie = 'session=very-secret-cookie'
    window.history.replaceState(null, '', '/?analytics=off#/board?q=비밀검색어')
    console.log('홍길동 글 내용')
    Sentry.setUser({ id: 'u1', email: 'hong@example.com', username: '홍길동' })
    Sentry.captureException(new Error('hong@example.com 저장 실패'))
    await Sentry.flush(2000)

    const sent = bodies.join('\n')
    expect(sent).toContain('"environment":"production"')
    expect(sent).toContain('[이메일] 저장 실패')
    for (const secret of ['hong@example.com', '홍길동', 'very-secret-cookie', '비밀검색어', 'analytics=off', '글 내용', 'ip_address']) {
      expect(sent).not.toContain(secret)
    }
  })
})
