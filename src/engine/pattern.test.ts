import { describe, expect, it } from 'vitest'
import { createBoard } from './board'
import { safeHint } from './solver'

function open(width: number, height: number, mines: number[], revealed: number[], flagged: number[] = []) {
  const bits = new Uint8Array(width * height)
  for (const index of mines) bits[index] = 1
  const board = createBoard(width, height, bits)
  for (const index of revealed) board.revealed[index] = 1
  for (const index of flagged) board.flagged[index] = 1
  return board
}

describe('safe hint', () => {
  it('skips past an unflagged corner mine to the cells it makes safe', () => {
    // M 1 .
    // 1 1 .
    const board = open(3, 2, [0], [1, 3, 4])
    expect(safeHint(board)).toEqual([2, 5])
  })

  it('gives the same cells whether or not the mine is flagged', () => {
    expect(safeHint(open(3, 2, [0], [1, 3, 4], [0]))).toEqual([2, 5])
  })

  it('ignores a wrong flag', () => {
    expect(safeHint(open(3, 2, [0], [1, 3, 4], [5]))).toEqual([2, 5])
  })

  it('points at the safe cells in a 1-1-1-1, never the mines', () => {
    // M . . M
    // 1 1 1 1
    const board = open(4, 2, [0, 3], [4, 5, 6, 7])
    expect(safeHint(board)).toEqual([1, 2])
  })

  it('stays quiet on a 50/50', () => {
    expect(safeHint(open(2, 2, [0], [2, 3]))).toEqual([])
  })

  it('opens the interior once the mine count says it is clear', () => {
    // 1 ? . .
    // 1 ? . .
    const board = open(4, 2, [1], [0, 4])
    expect(safeHint(board)).toEqual([2, 3, 6, 7])
  })
})
