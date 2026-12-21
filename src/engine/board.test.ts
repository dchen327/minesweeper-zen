import { describe, expect, it } from 'vitest'
import { chord, createBoard, openingCells, revealCell, toggleFlag, type Board } from './board'

function craft(
  width: number,
  height: number,
  mines: number[],
  revealed: number[] = [],
  flagged: number[] = [],
): Board {
  const mineFlags = new Uint8Array(width * height)
  for (const index of mines) mineFlags[index] = 1
  const board = createBoard(width, height, mineFlags)
  const nextRevealed = board.revealed.slice()
  for (const index of revealed) nextRevealed[index] = 1
  const nextFlagged = board.flagged.slice()
  for (const index of flagged) nextFlagged[index] = 1
  return { ...board, revealed: nextRevealed, flagged: nextFlagged }
}

describe('board', () => {
  it('counts neighbors, including corners and blanks', () => {
    const board = craft(3, 3, [4])
    expect(board.counts[0]).toBe(1)
    expect(board.counts[1]).toBe(1)
    expect(board.mineCount).toBe(1)

    const cornerMine = craft(3, 3, [0])
    expect(cornerMine.counts[4]).toBe(1)
    expect(cornerMine.counts[8]).toBe(0)
    expect(openingCells(3, 3, 0)).toHaveLength(4)
    expect(openingCells(9, 9, 40)).toHaveLength(9)
  })

  it('flood-fills blanks and stops at a mine wall', () => {
    const board = craft(5, 5, [2, 7, 12, 17, 22])
    const opened = revealCell(board, 0)
    expect(opened.status).toBe('playing')
    expect(opened.counts[0]).toBe(0)
    expect(opened.revealed[0]).toBe(1)
    expect(opened.revealed[1]).toBe(1)
    expect(opened.counts[1]).toBeGreaterThan(0)
    expect(opened.revealed[2]).toBe(0)
    expect(opened.revealed[3]).toBe(0)
  })

  it('loses on a mine and wins by clearing every safe cell', () => {
    const board = craft(2, 2, [0])
    const lost = revealCell(board, 0)
    expect(lost.status).toBe('lost')
    expect(lost.hit).toBe(0)
    expect(lost.revealed[0]).toBe(0)

    let playing = board
    for (const index of [1, 2]) playing = revealCell(playing, index)
    expect(playing.status).toBe('playing')
    const won = revealCell(playing, 3)
    expect(won.status).toBe('won')
    expect(won.flagged[0]).toBe(1)
    expect(toggleFlag(won, 1)).toBe(won)
  })

  it('toggles flags and will not flag a revealed cell', () => {
    const board = craft(2, 2, [0])
    const flagged = toggleFlag(board, 1)
    expect(flagged.flagged[1]).toBe(1)
    expect(toggleFlag(flagged, 1).flagged[1]).toBe(0)
    expect(revealCell(flagged, 1)).toBe(flagged)

    const revealed = revealCell(board, 3)
    expect(toggleFlag(revealed, 3)).toBe(revealed)
  })

  it('cycles flag, question mark, hidden when marks are on, and marks never block a reveal or chord', () => {
    const board = craft(3, 3, [4], [0])
    const flagged = toggleFlag(board, 1, true)
    const marked = toggleFlag(flagged, 1, true)
    expect([marked.flagged[1], marked.marked[1]]).toEqual([0, 1])
    const cleared = toggleFlag(marked, 1, true)
    expect([cleared.flagged[1], cleared.marked[1]]).toEqual([0, 0])
    expect(toggleFlag(marked, 1, false).marked[1]).toBe(0)
    expect(toggleFlag(flagged, 1, false).marked[1]).toBe(0)

    expect(revealCell(marked, 1).revealed[1]).toBe(1)
    const ready = revealCell(toggleFlag(toggleFlag(toggleFlag(board, 4), 2, true), 2, true), 1)
    expect(ready.marked[2]).toBe(1)
    expect(chord(ready, 1).revealed[2]).toBe(1)
  })

  it('chords when the flags match, and does nothing when they do not', () => {
    const ready = craft(3, 3, [4], [0], [4])
    const opened = chord(ready, 0)
    expect(opened.revealed[1]).toBe(1)
    expect(opened.revealed[3]).toBe(1)
    expect(opened.status).toBe('playing')

    const mismatch = craft(3, 3, [4], [0], [])
    expect(chord(mismatch, 0)).toBe(mismatch)

    const blank = craft(3, 3, [0], [8], [])
    expect(blank.counts[8]).toBe(0)
    expect(chord(blank, 8)).toBe(blank)
  })

  it('loses when a chord is flagged wrong', () => {
    const board = craft(3, 3, [4], [0], [1])
    expect(board.counts[0]).toBe(1)
    const lost = chord(board, 0)
    expect(lost.status).toBe('lost')
    expect(lost.hit).toBe(4)
    expect(lost.flagged[1]).toBe(1)
    expect(lost.flagged[4]).toBe(0)
  })
})
