import { describe, expect, it } from 'vitest'
import { configFromPreset } from '../presets'
import { restoreGame, snapshotGame } from '../ui/gameSave'
import { initialState, reducer, type GameState } from '../ui/reducer'
import { createBoard, neighborTable, toggleFlag, type Board } from './board'
import { finishedCells, playEasy } from './focus'
import { solveRest } from './solver'
import { dealTraining } from './training'

function open(width: number, height: number, mines: number[], revealed: number[], flagged: number[] = []): Board {
  const bits = new Uint8Array(width * height)
  for (const index of mines) bits[index] = 1
  const board = createBoard(width, height, bits)
  for (const index of revealed) board.revealed[index] = 1
  for (const index of flagged) board.flagged[index] = 1
  return board
}

function dealt(size: 'intermediate' | 'expert', seed: number): GameState {
  const deal = dealTraining(seed, 20_000, configFromPreset(size))!
  const config = configFromPreset(size)
  return reducer(reducer(initialState(config), { type: 'search', config }), { type: 'dealt', ...deal })
}

/** Whether a number still settles its neighbors on its own, counting only right flags. */
function easyLeft({ width, height, counts, mines, revealed, flagged }: Board): boolean {
  return neighborTable(width, height).some((around, at) => {
    if (!revealed[at]) return false
    const loose = around.filter((cell) => !revealed[cell] && !(flagged[cell] && mines[cell]))
    const need = counts[at]! - around.filter((cell) => flagged[cell] && mines[cell]).length
    return loose.length > 0 && (need === 0 || need === loose.length)
  })
}

describe('easy moves', () => {
  it('leaves only real decisions through whole training boards', () => {
    let decisions = 0
    let boards = 0
    for (const [size, count] of [['intermediate', 40], ['expert', 20]] as const) {
      for (let seed = 1; seed <= count; seed++) {
        let state = dealt(size, seed)
        boards++
        for (let guard = 0; state.phase === 'playing' && guard < 400; guard++) {
          const board = state.board!
          expect(easyLeft(board)).toBe(false)
          const step = solveRest(board)![0]!
          expect(step.kind).not.toBe('easy')
          for (const index of [...step.mine, ...step.safe]) {
            if (state.phase !== 'playing' || state.board!.revealed[index] || state.board!.flagged[index]) continue
            state = reducer(state, { type: board.mines[index] ? 'flag' : 'reveal', index, now: 1, play: 'mixed' })
            decisions++
          }
          for (let i = 0; i < board.mines.length; i++) {
            if (state.board!.revealed[i]) expect(board.mines[i]).toBe(0)
            if (state.board!.flagged[i]) expect(board.mines[i]).toBe(1)
          }
        }
        expect(state.phase).toBe('won')
      }
    }
    expect(decisions / boards).toBeGreaterThan(2)
    expect(decisions / boards).toBeLessThan(15)
  }, 60_000)

  it('never opens a mine or moves a wrong flag', () => {
    // M . . M over 1 1 1 1, with the flag on a safe cell.
    const board = open(4, 2, [0, 3], [4, 5, 6, 7], [1])
    expect(playEasy(board)).toEqual({ board, cells: [] })
    const right = playEasy(open(4, 2, [0, 3], [4, 5, 6, 7], [0]))
    expect(right.board.status).toBe('won')
    expect(right.cells.sort()).toEqual([1, 2])
  })

  it('stays out of normal games, full boards, and flags being taken off', () => {
    const base = { ...initialState(configFromPreset('beginner')), phase: 'playing' as const, startedAt: 0 }
    const board = open(4, 2, [0, 3], [4, 5, 6, 7])
    const drill = { safe: Uint8Array.from([0, 1, 1, 0, 0, 0, 0, 0]), mine: new Uint8Array(8) }
    const flag = { type: 'flag', index: 0, now: 1 } as const
    expect(reducer({ ...base, board }, { ...flag, play: 'mixed' }).board!.revealed[1]).toBe(0)
    expect(reducer({ ...base, board, drill }, flag).board!.revealed[1]).toBe(0)
    expect(reducer({ ...base, board, drill }, { ...flag, play: 'mixed' }).phase).toBe('won')
    const flagged = { ...base, board: toggleFlag(board, 0), drill }
    expect(reducer(flagged, { ...flag, play: 'mixed' }).board!.flagged[0]).toBe(0)
  })

  it('holds a flag that may become a question mark', () => {
    const base = { ...initialState(configFromPreset('beginner')), phase: 'playing' as const }
    const board = open(4, 2, [0, 3], [4, 5, 6, 7])
    const drill = { safe: Uint8Array.from([0, 1, 1, 0, 0, 0, 0, 0]), mine: new Uint8Array(8) }
    const flag = { type: 'flag', index: 0, now: 1, marks: true, play: 'mixed' } as const
    const release = { type: 'release', now: 2, play: 'mixed' } as const
    const held = reducer({ ...base, board, drill }, flag)
    expect([held.held, held.phase, held.board!.flagged[0], held.board!.revealed[1]]).toEqual([true, 'playing', 1, 0])
    expect(reducer(held, release)).toMatchObject({ phase: 'won', held: false })

    const marked = reducer(held, flag)
    expect([marked.held, marked.board!.flagged[0], marked.board!.marked[0]]).toEqual([false, 0, 1])
    expect(reducer(marked, release)).toBe(marked)

    // A flag that solves the board waits too, with or without the easy moves.
    const last = { safe: new Uint8Array(8), mine: Uint8Array.from([1, 0, 0, 0, 0, 0, 0, 0]) }
    const solved = reducer({ ...base, board, drill: last }, { ...flag, play: undefined })
    expect(solved.phase).toBe('playing')
    expect(reducer(solved, { type: 'release', now: 2 }).phase).toBe('won')
    expect(reducer({ ...base, board }, flag).held).toBe(false)
  })

  it('still counts a held flag that solved the board after a reload', () => {
    const state = dealt('intermediate', 3)
    const index = state.board!.mines.findIndex((bit, i) => bit === 1 && !state.board!.flagged[i])
    const mine = Uint8Array.from(state.board!.mines, (_, i) => (i === index ? 1 : 0))
    const drill = { safe: new Uint8Array(mine.length), mine }
    expect(restoreGame(snapshotGame({ ...state, drill }, 1), 2)!.held).toBe(false)
    const held = reducer({ ...state, drill }, { type: 'flag', index, now: 1, marks: true, play: 'mixed' })
    const restored = restoreGame(snapshotGame(held, 1), 2)!
    expect(restored.held).toBe(true)
    expect(reducer(restored, { type: 'release', now: 3 }).phase).toBe('won')
  })

  it('goes back to before the losing click, easy moves included', () => {
    const state = dealt('intermediate', 3)
    const step = solveRest(state.board!)![0]!
    const played = reducer(state, { type: 'reveal', index: step.safe[0]!, now: 1, play: 'mixed' })
    const mine = [...played.board!.mines].findIndex((bit, i) => bit === 1 && !played.board!.flagged[i])
    const lost = reducer(played, { type: 'reveal', index: mine, now: 2, play: 'mixed' })
    expect(lost.phase).toBe('lost')
    expect(reducer(lost, { type: 'undo' }).board).toEqual(played.board)
  })
})

describe('finished cells', () => {
  it('fades numbers and flags with nothing left around them', () => {
    // 1 M over 1 1, all settled by the flag. Without it, nothing is.
    expect([...finishedCells(open(2, 2, [1], [0, 2, 3], [1]))]).toEqual([1, 1, 1, 1])
    expect([...finishedCells(open(2, 2, [1], [0, 2, 3]))]).toEqual([0, 0, 0, 0])
  })

  it('does not give a wrong flag away', () => {
    // Flagging either end reads the same to the numbers in the middle.
    const right = finishedCells(open(3, 2, [0], [3, 4, 5], [0]))
    const wrong = finishedCells(open(3, 2, [2], [3, 4, 5], [0]))
    expect(right[4]).toBe(wrong[4])
    const both = [open(3, 1, [0], [1], [0]), open(3, 1, [2], [1], [0])].map((board) => [...finishedCells(board)])
    expect(both[0]).toEqual(both[1])
  })
})
