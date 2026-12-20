// 사람이 적는 글의 사칭·숨김 글자 규칙(SECURITY-REVIEW L4). 서버(server/routes)와 화면(ProfileForm)이 같은 규칙을 써요.

/** 이름으로 쓸 수 없는 말: 관리자 모드 글의 이름과 화면이 대신 보여 주는 이름 */
export const RESERVED_NAMES = ['관리자', '운영자', '탈퇴한 회원', '탈퇴한 수강생', '알 수 없는 회원']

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

export const NAME_MAX = 5

/** 가입·프로필에서 같은 이름 오류를 보여 줘요. */
export function nameError(value: string): string | undefined {
  const name = value.trim()
  if (!name) return '이름을 적어 주세요'
  if ([...name].length > NAME_MAX) return `이름은 ${NAME_MAX}자까지 적을 수 있어요`
  if (nameProblem(name)) return NAME_NOT_ALLOWED
}

/**
 * 제목·댓글·상태 메시지 같은 글에 숨은 글자가 있는지. 이름과 같은 규칙(HIDDEN)에서 줄바꿈·탭(Cc)만 빼요.
 * 이모지를 잇는 글자(ZWJ U+200D, 예: 👩‍💻)와 이모지 모양 선택자 U+FE0F(예: ❤️)는 막지 않아요.
 */
export const hasHiddenChar = (text: string): boolean => /[^\P{Cc}\t\n\r]|(?![\u200d\ufe0f])[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u.test(text)

/**
 * 붙여 넣은 글에 흔히 섞이는, 해가 없는 보이지 않는 글자(SECURITY-REVIEW 재검증 2 R2-2):
 * 폭 없는 빈칸 U+200B, 폭 없는 비결합자 U+200C, 보이지 않는 줄바꿈 표시 U+00AD, 단어 잇기 U+2060, BOM U+FEFF.
 * 방향 뒤집기(U+202E 등)·한글 채움(U+3164 등)처럼 사칭에 쓰이는 글자는 여기에 넣지 않아요(hasHiddenChar로 거절해요).
 */
const HARMLESS = /[\u00ad\u200b\u200c\u2060\ufeff]/gu
/** 이모지를 잇는 글자(ZWJ)·이모지 모양 선택자(U+FE0F)와 빈칸뿐이면 빈 글처럼 보여요 */
const ONLY_JOINERS = /^[\s\u200d\ufe0f]*$/u

/**
 * 제목·댓글·상태 메시지·'기타' 칸을 저장하기 전에 정리해요(서버와 화면이 같이 써요).
 * 해가 없는 보이지 않는 글자는 조용히 지우고 앞뒤 빈칸을 떼요. ZWJ·U+FE0F만 남으면 빈 글('')로 봐요.
 * 남은 숨은 글자(방향 뒤집기 등)는 지우지 않아요: 그대로 두어 hasHiddenChar가 거절하게 해요.
 */
export function cleanText(text: string): string {
  const cleaned = text.replace(HARMLESS, '').trim()
  return ONLY_JOINERS.test(cleaned) ? '' : cleaned
}

export const INSIGHT_MAX = 1500
/** 소식 콜아웃은 여러 줄을 허용해요. 붙여 넣은 줄바꿈은 한 글자로 세요. */
export const cleanInsight = (text: string) => cleanText(text.replace(/\r\n?/g, '\n'))

/** 화면에 보여 줄 숨은 글자 오류 문구 */
export const HIDDEN_CHAR_ERROR = '보이지 않는 특수 글자가 섞여 있어요. 지우고 다시 적어 주세요'
