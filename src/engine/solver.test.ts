import { describe, expect, it } from 'vitest'
import { createBoard } from './board'
import { solveFrom } from './solver'

function minesOf(width: number, height: number, mines: number[]) {
  const flags = new Uint8Array(width * height)
  for (const index of mines) flags[index] = 1
  return createBoard(width, height, flags)
}

describe('solver', () => {
  it('solves 1-2-1 by subset', () => {
    // M . M
    // . . .
    const board = minesOf(3, 2, [0, 2])
    expect(board.counts[3]).toBe(1)
    expect(board.counts[4]).toBe(2)
    expect(board.counts[5]).toBe(1)
    const result = solveFrom(board, [3, 4, 5])
    expect(result.solved).toBe(true)
    expect(result.revealed[1]).toBe(1)
  })

  it('solves 1-2-2-1 by subset', () => {
    // . M M .
    // . . . .
    const board = minesOf(4, 2, [1, 2])
    expect([...board.counts.slice(4)]).toEqual([1, 2, 2, 1])
    const result = solveFrom(board, [4, 5, 6, 7])
    expect(result.solved).toBe(true)
    expect(result.revealed[0]).toBe(1)
    expect(result.revealed[3]).toBe(1)
  })

  it('reports a 50/50 as unsolvable', () => {
    // . .   both bottom clues are 1, exactly one mine in the top row
    // 1 1
    const board = minesOf(2, 2, [0])
    const result = solveFrom(board, [2, 3])
    expect(board.counts[2]).toBe(1)
    expect(board.counts[3]).toBe(1)
    expect(result.solved).toBe(false)
    expect(result.revealed[0]).toBe(0)
    expect(result.revealed[1]).toBe(0)
  })

  it('uses the global mine count to open an interior the frontier does not touch', () => {
    // Column 0 is revealed. Column 1 is a 50/50. The rest is interior
    // and must be safe because the single mine sits in the frontier.
    // 1 ? . .
    // 1 ? . .
    const board = minesOf(4, 2, [1])
    expect(board.counts[0]).toBe(1)
    expect(board.counts[4]).toBe(1)
    const result = solveFrom(board, [0, 4])
    expect(result.revealed[2]).toBe(1)
    expect(result.revealed[3]).toBe(1)
    expect(result.revealed[6]).toBe(1)
    expect(result.revealed[7]).toBe(1)
    expect(result.revealed[1]).toBe(0)
    expect(result.revealed[5]).toBe(0)
    expect(result.solved).toBe(false)
  })

  it('finishes a mine-count endgame once every mine is known', () => {
    // A wall of three mines. The click opens the left side; the right
    // side is interior and safe once those mines account for the total.
    const board = minesOf(6, 3, [2, 8, 14])
    const result = solveFrom(board, [0])
    expect(result.solved).toBe(true)
  })
})
