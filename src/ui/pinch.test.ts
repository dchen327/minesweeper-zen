import { describe, expect, it } from 'vitest'
import { fitCell, pinchVisualZoom, scrollAfterZoom, scrollKeepingPoint, zoomFromPinch } from './pinch'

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
    expect(scrollAfterZoom(0, 6, 100, 2, 106)).toBe(100)
  })

  it('follows the fingers smoothly before the size snaps', () => {
    expect(pinchVisualZoom(28, 100, 150, 16, 64)).toBe(42)
    expect(pinchVisualZoom(40, 100, 200, 16, 64)).toBe(64)
  })
})

describe('fitCell', () => {
  it('stops at whichever side runs out first', () => {
    expect(fitCell(900, 2000, 30, 16, 16)).toBe(30)
    expect(fitCell(2000, 805, 30, 16, 16)).toBe(50)
  })

  it('never goes below the smallest size', () => {
    expect(fitCell(200, 200, 30, 16, 16)).toBe(16)
  })
})
