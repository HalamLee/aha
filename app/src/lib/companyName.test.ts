import { describe, expect, it } from 'vitest'
import { companyInitial } from './companyName'

describe('companyInitial', () => {
  it('법인 표기를 건너뛴 첫 글자를 줘요', () => {
    const cases: [string, string][] = [
      ['(주)모닝인', '모'], ['㈜아이엠아이', '아'], ['（주） 가나', '가'], ['( 주 ) 다라', '다'],
      ['주식회사 아하', '아'], ['아하 주식회사', '아'], ['유한회사 마바', '마'], ['(유)사아', '사'], ['(재)자차', '자'],
      ['재단법인 카타', '카'], ['(사)파하', '파'], ['사단법인 거너', '거'], ['유한책임회사 더러', '더'],
      ['타라소프트(주)', '타'], ['[주식회사 머버]', '머'], ['㈜ 42dot', '4'], ['리디', '리'], ['Toss', 'T'],
    ]
    for (const [name, initial] of cases) expect(companyInitial(name), name).toBe(initial)
  })

  it('남는 글자가 없으면 첫 글자, 이름이 없으면 ·', () => {
    expect(companyInitial('(주)')).toBe('(')
    expect(companyInitial('')).toBe('·')
  })
})
