import { describe, expect, it } from 'vitest'
import { hasHiddenChar, nameProblem, NAME_NOT_ALLOWED } from './textRules'

// SECURITY-REVIEW L4: 서버와 화면(ProfileForm)이 같이 쓰는 규칙
describe('nameProblem', () => {
  it('예약어는 공백·전각·대소문자를 펴서 비교해요', () => {
    for (const name of ['관리자', ' 관 리 자', '운영자', '탈퇴한 수강생', '탈퇴한수강생', '알 수 없는 회원']) expect(nameProblem(name)).toBe('reserved')
  })
  it('제어·서식 문자는 막고, 보통 이름은 통과해요', () => {
    expect(nameProblem('\u202e자리관')).toBe('hidden_char')
    expect(nameProblem('김\u200d하늘')).toBe('hidden_char')
    expect(nameProblem('김하늘')).toBeNull()
    expect(nameProblem('관리자님')).toBeNull()
    expect(NAME_NOT_ALLOWED).toBe('이 이름은 쓸 수 없어요.')
  })
})

describe('hasHiddenChar', () => {
  it('줄바꿈·탭과 이모지 ZWJ는 되고, 방향 뒤집기·폭 없는 글자·제어 문자는 막아요', () => {
    expect(hasHiddenChar('첫 줄\n둘째\t줄\r\n')).toBe(false)
    expect(hasHiddenChar('👩‍💻')).toBe(false)
    for (const text of ['a\u202eb', 'a\u200bb', '\ufeff', 'a\u0000b', 'a\u007fb', 'a\u2066b']) expect(hasHiddenChar(text)).toBe(true)
  })
})
