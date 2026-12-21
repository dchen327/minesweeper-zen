import { describe, expect, it } from 'vitest'
import { formatCounter } from './Counter'

describe('formatCounter', () => {
  it('keeps three digits up to 999 and grows a fourth only past it', () => {
    expect(formatCounter(7, 9999)).toBe('007')
    expect(formatCounter(999, 9999)).toBe('999')
    expect(formatCounter(1000, 9999)).toBe('1000')
    expect(formatCounter(12345, 9999)).toBe('9999')
    expect(formatCounter(1000)).toBe('999')
    expect(formatCounter(-5)).toBe('-05')
  })
})
