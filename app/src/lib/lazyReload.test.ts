import { beforeEach, expect, it, vi } from 'vitest'
import { reloadOnFail } from './lazyReload'

beforeEach(() => sessionStorage.clear())

it('파일을 못 불러오면 한 번만 새로고침하고, 곧바로 또 실패하면 오류를 넘겨요', async () => {
  const reload = vi.fn()
  const load = reloadOnFail(() => Promise.reject(new Error('404')), reload)
  void load()
  await new Promise((r) => setTimeout(r, 0))
  expect(reload).toHaveBeenCalledTimes(1)
  await expect(load()).rejects.toThrow('404')
  expect(reload).toHaveBeenCalledTimes(1)
})

it('잘 불러오면 새로고침하지 않아요', async () => {
  const reload = vi.fn()
  await expect(reloadOnFail(() => Promise.resolve('ok'), reload)()).resolves.toBe('ok')
  expect(reload).not.toHaveBeenCalled()
})
