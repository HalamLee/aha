// 사람이 적는 글의 사칭·숨김 글자 규칙(SECURITY-REVIEW L4). 서버(server/routes)와 화면(ProfileForm)이 같은 규칙을 써요.

/** 이름으로 쓸 수 없는 말: 관리자 모드 글의 이름과 화면이 대신 보여 주는 이름 */
export const RESERVED_NAMES = ['관리자', '운영자', '탈퇴한 수강생', '알 수 없는 회원']

/** 비교용으로 펴기: 전각·호환 글자를 보통 글자로, 공백을 모두 빼고, 소문자로 */
const squash = (text: string): string => text.normalize('NFKC').replace(/[\s\p{Z}]/gu, '').toLowerCase()
const RESERVED = new Set(RESERVED_NAMES.map(squash))

/** 제어 문자(Cc)와 서식 문자(Cf: 글자 방향 뒤집기 U+202E, 폭 없는 글자 등) */
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u

/** 이름에 문제가 있으면 그 종류. 없으면 null(길이·줄바꿈 검사는 따로 해요) */
export function nameProblem(name: string): 'reserved' | 'hidden_char' | null {
  if (CONTROL_OR_FORMAT.test(name)) return 'hidden_char'
  if (RESERVED.has(squash(name))) return 'reserved'
  return null
}

/** 화면에 보여 줄 이름 오류 문구 */
export const NAME_NOT_ALLOWED = '이 이름은 쓸 수 없어요.'

/**
 * 제목·댓글에 숨은 글자가 있는지. 서식 문자(Cf)와, 줄바꿈·탭을 뺀 제어 문자(Cc)를 막아요.
 * 이모지를 잇는 글자(ZWJ, U+200D, 예: 👩‍💻)는 서식 문자지만 막지 않아요.
 */
export const hasHiddenChar = (text: string): boolean => /[^\P{Cc}\t\n\r]|(?!\u200d)\p{Cf}/u.test(text)
