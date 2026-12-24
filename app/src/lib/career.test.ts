import { describe, expect, it } from 'vitest'
import { careerName } from '../mock'
import { normalizeCareer } from './career'

describe('normalizeCareer', () => {
  it.each([
    ['경력 6년 이상', '6년↑'], ['6년↑', '6년↑'], ['경력 3~10년', '3~10년'], ['3-10년', '3~10년'], ['7~100년', '7년↑'], ['0~3년', '신입~3년'], ['0~100년', 'any'],
    ['3~3년', '3년'], ['경력 3년 이하', '3년↓'], ['경력 3년', '3년'], ['신입', 'new'], ['경력무관', 'any'], ['신입·경력', 'any'], ['intern', 'intern'],
  ])('%s → %s', (raw, value) => expect(normalizeCareer(raw)).toBe(value))

  it.each(['', '경력', '경력(년수무관)', 'y3_plus', 'y1_3', '시니어'])('확인할 수 없는 "%s"는 상세확인', (raw) => {
    expect(normalizeCareer(raw)).toBe('check')
  })

  it('연차는 그대로 보여 주고 예전 구간 코드는 상세확인으로 보여 줘요', () => {
    expect(['6년↑', 'check', 'y3_plus', 'new'].map(careerName)).toEqual(['6년↑', '상세확인', '상세확인', '신입'])
  })
})
