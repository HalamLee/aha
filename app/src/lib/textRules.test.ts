import { describe, expect, it } from 'vitest'
import { cleanText, hasHiddenChar, nameProblem, NAME_NOT_ALLOWED } from './textRules'

// SECURITY-REVIEW L4: 서버와 화면(ProfileForm)이 같이 쓰는 규칙
describe('nameProblem', () => {
  it('예약어는 공백·전각·대소문자를 펴서 비교해요', () => {
    for (const name of ['관리자', ' 관 리 자', '운영자', '탈퇴한 회원', '탈퇴한 수강생', '탈퇴한회원', '탈퇴한수강생', '알 수 없는 회원']) expect(nameProblem(name)).toBe('reserved')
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

// SECURITY-REVIEW R-2: Cc·Cf가 아닌 보이지 않는 글자(Default_Ignorable_Code_Point, 점자 빈칸)와 빈 이름
describe('R-2 보이지 않는 글자 우회', () => {
  const INVISIBLE = ['\u3164', '\uffa0', '\u115f', '\u1160', '\u034f', '\ufe0f', '\u180b', '\u17b4', '\u2800']

  it('이름: 관리자 뒤에 보이지 않는 글자를 붙이면 막고, 그 글자만 있는 이름도 막아요', () => {
    for (const ch of INVISIBLE) {
      expect(nameProblem(`관리자${ch}`), `U+${ch.codePointAt(0)!.toString(16)}`).toBe('hidden_char')
      expect(nameProblem(ch), `U+${ch.codePointAt(0)!.toString(16)} 하나`).not.toBeNull()
    }
    expect(nameProblem('김\u3164하늘')).toBe('hidden_char')
  })
  it('이름: 결합 부호를 붙여도 예약어는 같은 말로 봐요', () => {
    expect(nameProblem('관리자\u0301')).toBe('reserved')
    expect(nameProblem('관\u0301리\u0308자')).toBe('reserved')
    expect(nameProblem('운영자\u20e3')).toBe('reserved')
  })
  it('이름: 글자나 숫자가 하나는 있어야 해요', () => {
    expect(nameProblem('...')).toBe('no_letter')
    expect(nameProblem('😀')).toBe('no_letter')
    expect(nameProblem('\u0301')).not.toBeNull()
    expect(nameProblem('1')).toBeNull()
    expect(nameProblem('Kim 하늘 ✨')).toBeNull()
  })
  it('제목·댓글: ZWJ·U+FE0F(이모지)만 되고 나머지 보이지 않는 글자는 막아요', () => {
    for (const ch of INVISIBLE.filter((c) => c !== '\ufe0f')) expect(hasHiddenChar(`가${ch}나`), `U+${ch.codePointAt(0)!.toString(16)}`).toBe(true)
    expect(hasHiddenChar('\u3164\u3164')).toBe(true)
    expect(hasHiddenChar('❤\ufe0f 하트')).toBe(false)
    expect(hasHiddenChar('👩\u200d💻')).toBe(false)
    expect(hasHiddenChar('가\ufe0e나')).toBe(true) // 글자 모양 선택자 FE0E는 막아요
  })
})

// SECURITY-REVIEW 재검증 2: 붙여 넣은 글의 해가 없는 숨은 글자는 지우고, 사칭용 글자는 남겨 거절해요
describe('cleanText', () => {
  it('폭 없는 빈칸·BOM·보이지 않는 줄바꿈 표시·단어 잇기를 지우고 앞뒤 빈칸을 떼요', () => {
    expect(cleanText(' 모임\u200b공지 ')).toBe('모임공지')
    expect(cleanText('\ufeff가\u00ad나\u2060다\u200c라')).toBe('가나다라')
    expect(cleanText('첫 줄\n둘째 줄')).toBe('첫 줄\n둘째 줄')
  })
  it('ZWJ·U+FE0F·빈칸만 남으면 빈 글이에요. 이모지 안의 ZWJ·FE0F는 그대로예요', () => {
    for (const text of ['\u200d', '\ufe0f\ufe0f', ' \u200d \u200b ', '\u200b']) expect(cleanText(text), JSON.stringify(text)).toBe('')
    expect(cleanText('👩\u200d💻')).toBe('👩\u200d💻')
    expect(cleanText('❤\ufe0f')).toBe('❤\ufe0f')
  })
  it('방향 뒤집기·한글 채움은 지우지 않아서 hasHiddenChar가 거절해요', () => {
    for (const text of ['공지\u202e요세하', '빈\u3164칸', '공지\u2800']) {
      expect(cleanText(text)).toBe(text)
      expect(hasHiddenChar(cleanText(text))).toBe(true)
    }
  })
})
