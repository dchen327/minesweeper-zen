import { describe, expect, it } from 'vitest'
import { createBoard, neighborTable, revealCell, type Board } from './board'
import { generate } from './generator'
import { findHint } from './solver'

function open(width: number, height: number, mines: number[], revealed: number[], flagged: number[] = []) {
  const bits = new Uint8Array(width * height)
  for (const index of mines) bits[index] = 1
  const board = createBoard(width, height, bits)
  for (const index of revealed) board.revealed[index] = 1
  for (const index of flagged) board.flagged[index] = 1
  return board
}

/** Cells proven safe by the highlighted numbers alone, by trying every layout. Null when too big to try. */
function provenBy(board: Board, numbers: number[]): number[] | null {
  const table = neighborTable(board.width, board.height)
  const known = (cell: number) => board.flagged[cell] && board.mines[cell]
  const around = numbers.map((at) => table[at]!.filter((next) => !board.revealed[next] && !known(next)))
  const cells = [...new Set(around.flat())]
  if (cells.length > 16) return null
  const clues = numbers.map((at, index) => ({
    mask: around[index]!.reduce((mask, next) => mask | (1 << cells.indexOf(next)), 0),
    k: board.counts[at]! - table[at]!.filter(known).length,
  }))
  const bits = (value: number) => value.toString(2).replaceAll('0', '').length
  let everMine = 0
  for (let layout = 0; layout < 1 << cells.length; layout++) {
    if (clues.every(({ mask, k }) => bits(layout & mask) === k)) everMine |= layout
  }
  return cells.filter((_, index) => !(everMine & (1 << index)))
}

describe('hint', () => {
  it('shows only the numbers that prove a cell safe', () => {
    // M . . M
    // 1 1 1 1
    const board = open(4, 2, [0, 3], [4, 5, 6, 7])
    expect(findHint(board)).toEqual({ numbers: [6, 7], mineCount: false })
  })

  it('needs only one number once its mine is flagged, and ignores a wrong flag', () => {
    expect(findHint(open(4, 2, [0, 3], [4, 5, 6, 7], [0])).numbers).toEqual([4])
    expect(findHint(open(4, 2, [0, 3], [4, 5, 6, 7], [1])).numbers).toEqual([6, 7])
  })

  it('stays quiet on a 50/50', () => {
    expect(findHint(open(2, 2, [0], [2, 3]))).toEqual({ numbers: [], mineCount: false })
  })

  it('says when it takes the mine count', () => {
    // 1 ? . .
    // 1 ? . .
    const hint = findHint(open(4, 2, [1], [0, 4]))
    expect(hint.mineCount).toBe(true)
    expect(hint.numbers).toHaveLength(1)
  })

  it('leaves out faraway numbers when it takes the mine count', () => {
    // ? ? 1 . 1 M     One mine is left for the corner, and the 1 under it
    // ? M 1 . 1 1     has it, so the top row is safe.
    // 1 1 1 . . .
    const mines = [5, 7]
    const hidden = [0, 1, 5, 6, 7]
    const revealed = Array.from({ length: 18 }, (_, cell) => cell).filter((cell) => !hidden.includes(cell))
    const hint = findHint(open(6, 3, mines, revealed))
    for (const cell of hint.numbers) expect(cell % 6).toBeLessThan(3)
    expect(hint.numbers.length).toBeLessThanOrEqual(2)
  })

  it('always highlights a complete proof, through whole games', () => {
    let checked = 0
    let slowest = 0
    const sizes: Record<string, number> = {}
    for (const [width, height, mineCount, games] of [[9, 9, 10, 15], [16, 16, 40, 8], [30, 16, 99, 4]] as const) {
      for (let seed = 1; seed <= games; seed++) {
        const first = (seed * 37) % (width * height)
        const deal = generate({ width, height, mineCount, firstClick: first, seed, budgetMs: 5000 })
        if (!deal.ok) throw new Error('no board')
        let board = revealCell(createBoard(width, height, deal.mines), first)
        while (board.status === 'playing') {
          const started = performance.now()
          const hint = findHint(board)
          slowest = Math.max(slowest, performance.now() - started)
          expect(hint.numbers.length > 0 || hint.mineCount).toBe(true)
          const size = `${hint.mineCount ? 'count+' : ''}${hint.numbers.length}`
          sizes[size] = (sizes[size] ?? 0) + 1
          for (const cell of hint.numbers) expect(board.revealed[cell] && board.counts[cell]).toBeTruthy()
          const proven = hint.mineCount ? null : provenBy(board, hint.numbers)
          if (proven) {
            expect(proven.length).toBeGreaterThan(0)
            for (const cell of proven) expect(board.mines[cell]).toBe(0)
            for (const extra of hint.numbers) {
              expect(provenBy(board, hint.numbers.filter((cell) => cell !== extra))).toEqual([])
            }
            checked++
          }
          const next = proven?.[0] ?? board.mines.findIndex((mine, cell) => !mine && !board.revealed[cell])
          board = revealCell(board, next!)
        }
        expect(board.status).toBe('won')
      }
    }
    console.log('hint proofs checked', checked, 'slowest ms', Math.round(slowest), sizes)
    expect(checked).toBeGreaterThan(200)
  }, 60_000)
})
