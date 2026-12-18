// 로그인 뒤 돌아갈 주소(AUTH-04). 구글로 다녀오는 동안 이 탭(sessionStorage)에만 남아요.
// 로그인 화면(공용)도 쓰는 작은 파일이라 LiveStore와 나눠 뒀어요(데모 빌드에 서버 코드를 끌어오지 않게).

export const NEXT_KEY = 'aha:next'

/** 기억해 둔 돌아갈 주소를 꺼내요(한 번만). 우리 서비스 경로가 아니면 fallback */
export function takeNext(fallback = '/'): string {
  const next = sessionStorage.getItem(NEXT_KEY)
  sessionStorage.removeItem(NEXT_KEY)
  return next && next.startsWith('/') && !next.startsWith('//') ? next : fallback
}
