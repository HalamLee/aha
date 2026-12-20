const KEY = 'aha:chunk-reload'
const AGAIN_AFTER = 60_000

/**
 * 나눠 받는 화면 파일을 못 불러오면 한 번 새로고침해요. 화면을 열어 둔 사이 새로 배포되면 옛 파일이 없어지거든요.
 * 1분 안에 또 실패하면 새로고침을 되풀이하지 않고 오류를 넘겨요.
 */
export const reloadOnFail = <T>(load: () => Promise<T>, reload: () => void = () => window.location.reload()) => () =>
  load().catch((error: unknown) => {
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < AGAIN_AFTER) throw error
    sessionStorage.setItem(KEY, String(Date.now()))
    reload()
    return new Promise<T>(() => {}) // 새로고침되는 동안은 불러오는 중 모양 그대로 둬요
  })
