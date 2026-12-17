import { describe, expect, it } from 'vitest'
import { createBoard } from './board'
import { patternHint } from './solver'

function open(width: number, height: number, mines: number[], revealed: number[], flagged: number[] = []) {
  const bits = new Uint8Array(width * height)
  for (const index of mines) bits[index] = 1
  const board = createBoard(width, height, bits)
  for (const index of revealed) board.revealed[index] = 1
  for (const index of flagged) board.flagged[index] = 1
  return board
}

describe('pattern hint', () => {
  it('highlights the one number that forces a neighbor, not the neighbor', () => {
    const board = open(2, 2, [1], [0, 2, 3])
    expect(patternHint(board)).toEqual([0])
  })

  it('highlights the two numbers in a 1-2-1, not the cells they force', () => {
    // M . M
    // 1 2 1
    const board = open(3, 2, [0, 2], [3, 4, 5])
    const hint = patternHint(board)
    expect(hint).toEqual([3, 4])
    expect(hint).not.toContain(0)
    expect(hint).not.toContain(1)
    expect(hint).not.toContain(2)
  })

  it('highlights the number next to a flag, not the flag or the hidden cell', () => {
    const board = open(2, 2, [0, 1], [2, 3], [0])
    expect(patternHint(board)).toEqual([2])
  })

  it('stays quiet on a 50/50', () => {
    const board = open(2, 2, [0], [2, 3])
    expect(patternHint(board)).toEqual([])
  })

  it('highlights the clues around a mine-count, not the safe interior', () => {
    // 1 ? . .
    // 1 ? . .
    const board = open(4, 2, [1], [0, 4])
    expect(patternHint(board)).toEqual([0, 4])
  })
})
