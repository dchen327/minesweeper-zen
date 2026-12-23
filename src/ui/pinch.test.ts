import { describe, expect, it } from 'vitest'
import { fitCell, headerScale, pinchVisualZoom, scrollAfterZoom, scrollKeepingPoint, zoomFromPinch } from './pinch'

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
  it('fits the header and the board, using the side that runs out first', () => {
    for (const [columns, rows] of [[9, 9], [16, 16], [30, 16]] as const) {
      for (const [width, height] of [[1900, 900], [800, 1000], [1200, 640]] as const) {
        const fits = (cell: number) =>
          cell * columns + 18 <= width && cell * rows + 18 + 68 * headerScale(cell, columns, 28) <= height
        const cell = fitCell(width, height, columns, rows, 16, 28)
        expect(fits(cell)).toBe(true)
        expect(fits(cell + 1)).toBe(false)
      }
    }
  })

  it('never goes below the smallest size', () => {
    expect(fitCell(200, 200, 30, 16, 16, 28)).toBe(16)
  })
})

describe('headerScale', () => {
  it('follows the cells on a wide board, and the board width on a narrow one', () => {
    expect(headerScale(56, 30, 28)).toBe(2)
    expect(462 * headerScale(40, 9, 28)).toBeCloseTo(40 * 9 + 18)
  })
})
