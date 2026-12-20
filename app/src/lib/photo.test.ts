import { describe, expect, it } from 'vitest'
import { clampCrop, cropSide } from './photo'

const image = { width: 800, height: 400 }

describe('사진 자르기', () => {
  it('배율 1은 짧은 변만큼, 2는 그 절반을 잘라요', () => {
    expect(cropSide(image, 1)).toBe(400)
    expect(cropSide(image, 2)).toBe(200)
  })

  it('자르는 곳은 사진 밖으로 나가지 않아요', () => {
    expect(clampCrop(image, { zoom: 1, x: 0, y: 999 })).toEqual({ zoom: 1, x: 200, y: 200 })
    expect(clampCrop(image, { zoom: 2, x: 9999, y: 0 })).toEqual({ zoom: 2, x: 700, y: 100 })
  })

  it('배율은 1~4배로 묶어요', () => {
    expect(clampCrop(image, { zoom: 0.2, x: 400, y: 200 }).zoom).toBe(1)
    expect(clampCrop(image, { zoom: 9, x: 400, y: 200 }).zoom).toBe(4)
  })
})
