import { describe, expect, it } from 'vitest'
import { employmentTag } from './codes'

describe('employmentTag', () => {
  it('정규직이거나 모르면 태그가 없고, 그 밖의 형태는 짧은 이름으로', () => {
    expect([undefined, '', '정규직 수습기간 3개월'].map(employmentTag)).toEqual([undefined, undefined, undefined])
    expect(['계약직 1년', '인턴직 3개월, 정규직', '기간제', '파견직'].map(employmentTag)).toEqual(['계약직', '인턴', '계약직', '파견'])
  })
})
