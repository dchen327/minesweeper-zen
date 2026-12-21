import { describe, expect, it } from 'vitest'
import { spaceAction, touchAction } from './input'

describe('space', () => {
  it('flags a hidden cell', () => {
    expect(spaceAction({ revealed: false, count: 0 }, false)).toBe('flag')
  })

  it('chords a revealed number', () => {
    expect(spaceAction({ revealed: true, count: 2 }, false)).toBe('chord')
  })

  it('ignores blanks and key repeat', () => {
    expect(spaceAction({ revealed: true, count: 0 }, false)).toBe('none')
    expect(spaceAction({ revealed: false, count: 0 }, true)).toBe('none')
    expect(spaceAction({ revealed: true, count: 3 }, true)).toBe('none')
    expect(spaceAction(null, false)).toBe('none')
  })
})

describe('touch', () => {
  it('reveals a hidden cell and flags it on a long-press', () => {
    const hidden = { revealed: false, flagged: false, marked: false, count: 0 }
    expect(touchAction(hidden, 'tap')).toBe('reveal')
    expect(touchAction(hidden, 'long')).toBe('flag')
  })

  it('cycles a flag or question mark on tap, and never reveals it', () => {
    const flagged = { revealed: false, flagged: true, marked: false, count: 0 }
    const marked = { revealed: false, flagged: false, marked: true, count: 0 }
    expect(touchAction(flagged, 'tap')).toBe('flag')
    expect(touchAction(marked, 'tap')).toBe('flag')
    expect(touchAction(flagged, 'long')).toBe('flag')
    expect(touchAction(marked, 'long')).toBe('flag')
  })

  it('chords a number and ignores a long-press on one', () => {
    const number = { revealed: true, flagged: false, marked: false, count: 2 }
    expect(touchAction(number, 'tap')).toBe('chord')
    expect(touchAction(number, 'long')).toBe('none')
    expect(touchAction({ revealed: true, flagged: false, marked: false, count: 0 }, 'tap')).toBe('none')
  })
})
