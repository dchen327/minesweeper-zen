import { DEFAULT_THEME, readTheme } from './themes/themes'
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

describe('readTheme', () => {
  it('keeps a valid choice for each mode and replaces unknown ones', () => {
    expect(readTheme({ mode: 'dark', light: 'stone', dark: 'warm' })).toEqual({ mode: 'dark', light: 'stone', dark: 'warm' })
    expect(readTheme({ mode: 'dark', light: 'warm', dark: 'toString' })).toEqual({ ...DEFAULT_THEME, mode: 'dark' })
    expect(readTheme({ mode: 'light', light: 'gray', dark: 'warm' }).light).toBe('soft')
    expect(readTheme('dark')).toEqual(DEFAULT_THEME)
    expect(readTheme(undefined)).toEqual(DEFAULT_THEME)
  })
})
