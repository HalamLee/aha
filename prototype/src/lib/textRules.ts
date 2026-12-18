// 사람이 적는 글의 사칭·숨김 글자 규칙(SECURITY-REVIEW L4). 서버(server/routes)와 화면(ProfileForm)이 같은 규칙을 써요.

/** 이름으로 쓸 수 없는 말: 관리자 모드 글의 이름과 화면이 대신 보여 주는 이름 */
export const RESERVED_NAMES = ['관리자', '운영자', '탈퇴한 수강생', '알 수 없는 회원']

/** 비교용으로 펴기: 전각·호환 글자를 보통 글자로, 공백과 결합 부호(\p{M})를 모두 빼고, 소문자로 */
const squash = (text: string): string => text.normalize('NFKC').replace(/[\s\p{Z}\p{M}]/gu, '').toLowerCase()
const RESERVED = new Set(RESERVED_NAMES.map(squash))

/**
 * 보이지 않는 글자(SECURITY-REVIEW L4·R-2): 제어 문자(Cc), 서식 문자(Cf: 글자 방향 뒤집기 U+202E, 폭 없는 글자 등),
 * 화면에 안 그려지는 글자(Default_Ignorable_Code_Point: 한글 채움 U+3164·U+115F·U+1160·U+FFA0, 결합 자소 잇기 U+034F,
 * 모양 선택자 U+FE00~FE0F·U+180B~180F 등), 점자 빈칸 U+2800
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u
const HAS_LETTER = /[\p{L}\p{N}]/u

/** 이름에 문제가 있으면 그 종류. 없으면 null(길이·줄바꿈 검사는 따로 해요) */
export function nameProblem(name: string): 'reserved' | 'hidden_char' | 'no_letter' | null {
  if (HIDDEN.test(name)) return 'hidden_char'
  if (RESERVED.has(squash(name))) return 'reserved'
  // 기호·이모지·결합 부호뿐인 이름은 빈 이름처럼 보여요
  if (!HAS_LETTER.test(name)) return 'no_letter'
  return null
}

/** 화면에 보여 줄 이름 오류 문구 */
export const NAME_NOT_ALLOWED = '이 이름은 쓸 수 없어요.'

/**
 * 제목·댓글·상태 메시지 같은 글에 숨은 글자가 있는지. 이름과 같은 규칙(HIDDEN)에서 줄바꿈·탭(Cc)만 빼요.
 * 이모지를 잇는 글자(ZWJ U+200D, 예: 👩‍💻)와 이모지 모양 선택자 U+FE0F(예: ❤️)는 막지 않아요.
 */
export const hasHiddenChar = (text: string): boolean => /[^\P{Cc}\t\n\r]|(?![\u200d\ufe0f])[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u.test(text)
