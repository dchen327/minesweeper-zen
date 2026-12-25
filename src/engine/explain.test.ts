import { describe, expect, it } from 'vitest'
import { configFromPreset } from '../presets'
import { createBoard, neighborTable, type Board } from './board'
import { explainHint, findHint, type HintStep } from './hint'
import { solveRest } from './solver'
import { dealTraining } from './training'

/** Rows of a board: `*` and `?` are hidden, with and without a mine, F is a flag, anything else is open. */
function draw(rows: string[]): Board {
  const cells = rows.join('')
  const width = rows[0]!.length
  const board = createBoard(width, rows.length, Uint8Array.from(cells, (cell) => (cell === '*' || cell === 'F' ? 1 : 0)))
  board.revealed.set(Uint8Array.from(cells, (cell) => ('*?F'.includes(cell) ? 0 : 1)))
  board.flagged.set(Uint8Array.from(cells, (cell) => (cell === 'F' ? 1 : 0)))
  return board
}

/** Replays the steps with nothing but the numbers, so a wrong or skipped reason fails. */
function follow(board: Board, steps: HintStep[]): void {
  const table = neighborTable(board.width, board.height)
  const { mines, flagged, revealed, counts } = board
  const value = new Map<number, number>()
  let given: number[] = []
  const read = (at: number | null) => {
    const around = at == null ? [...mines.keys()] : table[at]!
    const mine = (cell: number) => (flagged[cell] && mines[cell]) || given.includes(cell)
    const count = at == null ? mines.reduce((sum, bit) => sum + bit, 0) : counts[at]!
    const open = around.filter((cell) => !revealed[cell] && !mine(cell))
    return {
      free: open.filter((cell) => !value.has(cell)),
      need: count - around.filter((cell) => mine(cell) || value.get(cell) === 1).length,
    }
  }
  steps.forEach((step, at) => {
    if (step.kind === 'known') given = step.cells
    else if (step.kind === 'suppose') value.set(step.cells[0]!, 1)
    else if (step.kind === 'count') {
      const parts = step.numbers!.map((number) => read(number))
      const cells = parts.flatMap((part) => part.free)
      expect(new Set(cells).size).toBe(cells.length)
      expect([...step.cells].sort()).toEqual(cells.sort())
      expect(parts.reduce((sum, part) => sum + part.need, 0)).toBe(read(null).need)
      expect(step.need).toBe(read(null).need)
    } else if (step.kind === 'overlap') {
      const { free, need } = read(step.at)
      expect([step.need, step.free]).toEqual([need, free.length])
      expect(step.cells.every((cell) => free.includes(cell))).toBe(true)
    } else if (step.kind === 'answer' && step.at != null) {
      expect(at).toBe(steps.length - 1)
      const { free, need } = read(step.at)
      const shared = at > 0 ? steps[0]!.cells : []
      // The mines the shared cells must hold are all that the number still needs.
      expect(at > 0 ? steps[0]!.need - (steps[0]!.free - shared.length) : 0).toBe(need)
      expect([...shared, ...step.cells].sort()).toEqual([...free].sort())
      for (const cell of step.cells) expect([mines[cell], revealed[cell]]).toEqual([0, 0])
    } else if (step.kind === 'answer') {
      expect(at).toBe(steps.length - 1)
      for (const cell of step.cells) expect([mines[cell], revealed[cell]]).toEqual([0, 0])
      const before = steps[at - 1]!
      if (before.kind === 'count') expect(step.cells.some((cell) => before.cells.includes(cell))).toBe(false)
      else expect(step.cells).toEqual(steps.find(({ kind }) => kind === 'suppose')!.cells)
    } else if (step.kind !== 'stuck') {
      const { free, need } = read(step.at)
      expect([step.need, step.free]).toEqual([need, free.length])
      if (step.kind === 'broken') expect(need < 0 || need > free.length).toBe(true)
      else {
        expect([...step.cells].sort()).toEqual([...free].sort())
        expect(need).toBe(step.kind === 'mine' ? free.length : 0)
        for (const cell of free) value.set(cell, step.kind === 'mine' ? 1 : 0)
      }
    }
  })
  for (const cell of given) expect(mines[cell]).toBe(1)
}

describe('explaining a hint', () => {
  it('walks through a board that had a player stuck', () => {
    const board = draw([
      '1132223433FF2',
      '..2F22FF3F322',
      '114F32F*?2111',
      '2F4F423?*211.',
      'F34F?*3?3F321',
      '?*???**??F4F2',
      '?????????*F22',
    ])
    const at = (row: number, column: number) => row * 13 + column
    expect([at(1, 8), at(2, 9), at(3, 6), at(4, 8)].map((cell) => board.counts[cell])).toEqual([3, 2, 3, 3])
    const hint = findHint(board)
    const steps = explainHint(board, hint)
    follow(board, steps)
    expect(hint.numbers).toEqual([at(1, 8), at(2, 9), at(3, 6), at(4, 8)])
    expect(steps.map(({ kind }) => kind)).toEqual(['suppose', 'safe', 'mine', 'safe', 'broken', 'answer'])
    expect([at(5, 7), at(5, 8)]).toContain(steps.at(-1)!.cells[0])
  })

  it('explains two numbers by the tiles they share', () => {
    // The left 3 needs one mine in the two gaps, which fills the right 3 too.
    const board = draw(['F*??', 'F33F', '112F'])
    board.counts.set([3, 3], 5)
    const steps = explainHint(board, findHint(board))
    follow(board, steps)
    expect(steps.map(({ kind, at, cells }) => [kind, at, cells])).toEqual([
      ['overlap', 5, [1, 2]],
      ['answer', 6, [3]],
    ])
  })

  it('gives reasons that hold for every hard step of many training boards', () => {
    let hints = 0
    let stuck = 0
    let pairs = 0
    for (const [size, boards] of [['intermediate', 40], ['expert', 20]] as const) {
      for (let seed = 1; seed <= boards; seed++) {
        const deal = dealTraining(seed * 13, 20_000, configFromPreset(size))!
        const { width, height } = configFromPreset(size)
        const base = createBoard(width, height, deal.mines)
        for (const step of solveRest({ ...base, revealed: deal.revealed, flagged: deal.flagged })!) {
          if (step.kind === 'easy') continue
          const board = { ...base, revealed: step.revealed, flagged: step.flagged }
          const hint = findHint(board)
          const steps = explainHint(board, hint)
          expect(steps.length).toBeGreaterThan(1)
          if (hint.numbers.length === 2 && !hint.mineCount) {
            expect(steps.map(({ kind }) => kind)).toEqual(['overlap', 'answer'])
            pairs++
          }
          follow(board, steps)
          hints++
          if (steps.some(({ kind }) => kind === 'stuck')) stuck++
        }
      }
    }
    expect(pairs / hints).toBeGreaterThan(0.5)
    expect(stuck / hints).toBeLessThan(0.05)
  }, 60_000)

  it('has nothing to say when there is no hint', () => {
    const board = draw(['*?', '..'])
    expect(explainHint(board, findHint(board))).toEqual([])
  })
})
