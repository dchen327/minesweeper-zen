import { describe, expect, it } from 'vitest'
import { ZOOM_MAX, ZOOM_MIN, sizeFromPercent, zoomPercent } from './storage'

describe('zoom percent', () => {
  it('survives the trip to a cell size and back', () => {
    for (let percent = 60; percent <= 400; percent += 10) expect(zoomPercent(sizeFromPercent(percent))).toBe(percent)
  })

  it('stays inside the limits', () => {
    expect(sizeFromPercent(1)).toBe(ZOOM_MIN)
    expect(sizeFromPercent(9000)).toBe(ZOOM_MAX)
  })
})
