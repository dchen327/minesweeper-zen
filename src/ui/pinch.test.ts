import { describe, expect, it } from 'vitest'
import { scrollKeepingPoint, zoomFromPinch } from './pinch'

describe('pinch zoom', () => {
  it('scales the cell size with the finger distance', () => {
    expect(zoomFromPinch(28, 100, 200, 16, 64)).toBe(56)
    expect(zoomFromPinch(28, 100, 50, 16, 64)).toBe(16)
    expect(zoomFromPinch(40, 100, 200, 16, 64)).toBe(64)
  })

  it('ignores a zero distance', () => {
    expect(zoomFromPinch(28, 0, 100, 16, 64)).toBe(28)
  })

  it('keeps the pinched point in the same place', () => {
    expect(scrollKeepingPoint(100, 50, 2)).toBe(250)
  })
})
