import { describe, expect, it } from 'vitest'
import { configFromPreset, trainingConfig } from '../presets'
import { restoreGame, snapshotGame } from '../ui/gameSave'
import { initialState, reducer } from '../ui/reducer'
import { createBoard, neighborTable } from './board'
import { mulberry32 } from './rng'
import { explainHint, findHint } from './hint'
import { solveRest } from './solver'
import { dealOpening, dealPractice, dealTraining, type TrainingDeal } from './training'

/** Replays the deal and reports whether any step left needs the mine count. */
function restNeedsCount(deal: TrainingDeal, size: 'intermediate' | 'expert'): boolean {
  const { width, height } = configFromPreset(size)
  const board = createBoard(width, height, deal.mines)
  board.revealed.set(deal.revealed)
  board.flagged.set(deal.flagged)
  const steps = solveRest(board)
  expect(steps).not.toBeNull()
  return steps!.some((step) => step.kind === 'count')
}

/** A seed whose deal asks for a mine-count finish, or one that asks for none. */
function seedWanting(count: boolean): number {
  for (let seed = 1; ; seed++) if (mulberry32(seed)() < 0.75 === count) return seed
}

function hasEasyMove(deal: TrainingDeal, size: 'intermediate' | 'expert'): boolean {
  const { width, height } = configFromPreset(size)
  const board = createBoard(width, height, deal.mines)
  const table = neighborTable(width, height)
  for (let i = 0; i < deal.mines.length; i++) {
    if (!deal.revealed[i]) continue
    let hidden = 0
    let flags = 0
    for (const next of table[i]!) {
      if (deal.flagged[next]) flags++
      else if (!deal.revealed[next]) hidden++
    }
    if (hidden === 0) continue
    const left = board.counts[i]! - flags
    if (left === 0 || left === hidden) return true
  }
  return false
}

describe('training deals', () => {
  for (const [size, budget] of [
    ['intermediate', 800],
    ['expert', 1500],
  ] as const) {
    it(`starts a ${size} board past the easy part, with several hard spots left`, () => {
      const deal = dealTraining(seedWanting(true), budget, configFromPreset(size))
      expect(deal).not.toBeNull()
      if (!deal) return
      expect(deal.count).toBe(true)
      const { width, height, mines } = configFromPreset(size)
      expect(deal.mines.length).toBe(width * height)

      let placed = 0
      for (let i = 0; i < deal.mines.length; i++) {
        placed += deal.mines[i]!
        if (deal.revealed[i]) expect(deal.mines[i]).toBe(0)
        if (deal.flagged[i]) {
          expect(deal.mines[i]).toBe(1)
          expect(deal.revealed[i]).toBe(0)
        }
        expect(deal.goalMine[i]).toBe(0)
        expect(deal.goalSafe[i]).toBe(!deal.revealed[i] && !deal.mines[i] ? 1 : 0)
      }
      expect(placed).toBe(mines)
      expect(deal.spots).toBeGreaterThanOrEqual(3)
      expect(deal.hard).toBeGreaterThan(deal.easy)
      expect(hasEasyMove(deal, size)).toBe(false)
      expect(restNeedsCount(deal, size)).toBe(deal.count)
    }, 10_000)

    it(`can finish a ${size} board on patterns alone, with no mine count`, () => {
      const deal = dealTraining(seedWanting(false), budget, configFromPreset(size))
      expect(deal).not.toBeNull()
      if (!deal) return
      expect(deal.count).toBe(false)
      expect(deal.spots).toBeGreaterThanOrEqual(2)
      expect(deal.hard).toBeGreaterThan(deal.easy)
      expect(hasEasyMove(deal, size)).toBe(false)
      expect(restNeedsCount(deal, size)).toBe(false)
    }, 10_000)
  }

  it('deals the same boards as the first, slower solver did', () => {
    const hash = (deal: TrainingDeal) => {
      let sum = 0
      for (const list of [deal.mines, deal.revealed, deal.flagged]) {
        for (const value of list) sum = (Math.imul(sum, 31) + value + 1) >>> 0
      }
      return sum
    }
    const dealt = (size: 'intermediate' | 'expert') => [3, 8, 21].map((seed) => hash(dealTraining(seed, 20_000, configFromPreset(size))!))
    expect(dealt('intermediate')).toEqual([361297588, 2774385922, 646564227])
    expect(dealt('expert')).toEqual([2471698455, 2297558098, 2216842201])
  }, 60_000)

  it('ends when the rest of the board is open', () => {
    const deal = dealTraining(11, 800, configFromPreset('intermediate'))
    expect(deal).not.toBeNull()
    if (!deal) return
    const config = configFromPreset('intermediate')
    let state = reducer(initialState(config), { type: 'search', config })
    state = reducer(state, {
      type: 'dealt',
      mines: deal.mines,
      revealed: deal.revealed,
      flagged: deal.flagged,
      goalSafe: deal.goalSafe,
      goalMine: deal.goalMine,
    })
    expect(state.phase).toBe('playing')

    const goals = [...deal.goalSafe.keys()].filter((i) => deal.goalSafe[i])
    for (const index of goals.slice(0, -1)) {
      if (state.board?.revealed[index]) continue
      state = reducer(state, { type: 'reveal', index, now: 1_000 })
    }
    if (!state.board?.revealed[goals.at(-1)!]) {
      expect(state.phase).toBe('playing')
      state = reducer(state, { type: 'reveal', index: goals.at(-1)!, now: 1_000 })
    }
    expect(state.phase).toBe('won')
  }, 10_000)
})

describe('boards from the opening', () => {
  for (const [name, config] of [
    ['Intermediate', configFromPreset('intermediate')],
    ['Expert', configFromPreset('expert')],
    ['Intermediate on a phone', trainingConfig('intermediate', true)],
    ['Expert on a phone', trainingConfig('expert', true)],
  ] as const) {
    it(`gives many decisions and never leaves the player without one: ${name}`, () => {
      const counts: number[] = []
      for (let seed = 1; seed <= 6; seed++) {
        const deal = dealOpening(seed, 20_000, config)!
        let state = reducer(reducer(initialState(config), { type: 'search', config }), { type: 'dealt', ...deal })
        const solved = [...deal.revealed, ...deal.flagged].reduce((sum, bit) => sum + bit, 0)
        expect(solved).toBeLessThanOrEqual(deal.mines.length * 0.35)
        const rng = mulberry32(seed)
        let decisions = 0
        while (state.phase === 'playing' && decisions < 200) {
          const board = state.board!
          const step = solveRest(board)?.[0]
          let index: number
          if (step) {
            // Any of the cells it settles, since players do not go in the solver's order.
            const cells = [...step.safe, ...step.mine]
            index = cells[Math.floor(rng() * cells.length)]!
          } else {
            // The solver skips the biggest tangles, but a hint must still explain them.
            index = explainHint(board, findHint(board)).at(-1)!.cells[0]!
          }
          state = reducer(state, { type: board.mines[index] ? 'flag' : 'reveal', index, now: 1, play: 'mixed' })
          decisions++
        }
        expect(state.phase).toBe('won')
        counts.push(decisions)
      }
      expect(counts.sort((a, b) => a - b)[3]).toBeGreaterThanOrEqual(10)
    }, 60_000)
  }

  for (const practice of ['tangles', 'counting'] as const) {
    it(`stops only at the decisions it is for: ${practice}`, () => {
      for (const config of [configFromPreset('intermediate'), trainingConfig('expert', true)]) {
        for (let seed = 1; seed <= 4; seed++) {
          const deal = dealPractice(seed, 20_000, config, practice)!
          let state = reducer(reducer(initialState(config), { type: 'search', config }), { type: 'dealt', ...deal })
          let decisions = 0
          while (state.phase === 'playing' && decisions < 50) {
            const board = state.board!
            const hint = findHint(board)
            if (practice === 'counting') expect(hint.mineCount).toBe(true)
            else expect([hint.mineCount, hint.numbers.length >= 3]).toEqual([false, true])
            const index = explainHint(board, hint).at(-1)!.cells[0]!
            state = reducer(state, { type: 'reveal', index, now: 1, play: practice })
            decisions++
            for (let i = 0; i < board.mines.length; i++) {
              if (state.board!.flagged[i]) expect(board.mines[i]).toBe(1)
            }
          }
          expect(state.phase).toBe('won')
        }
      }
    }, 60_000)

    it(`leaves a wrong flag alone and never opens a mine: ${practice}`, () => {
      const config = configFromPreset('intermediate')
      const deal = dealPractice(7, 20_000, config, practice)!
      const state = reducer(reducer(initialState(config), { type: 'search', config }), { type: 'dealt', ...deal })
      const wrong = deal.goalSafe.indexOf(1)
      const flagged = reducer(state, { type: 'flag', index: wrong, now: 1, play: practice })
      expect(flagged.phase).toBe('playing')
      expect(flagged.board!.flagged[wrong]).toBe(1)
      expect(flagged.board!.revealed.some((open, i) => open === 1 && deal.mines[i] === 1)).toBe(false)
    }, 60_000)
  }

  it('keeps a phone board and its level through a reload', () => {
    const config = trainingConfig('expert', true)
    const deal = dealOpening(4, 20_000, config)!
    const state = reducer(reducer(initialState(config), { type: 'search', config }), { type: 'dealt', ...deal })
    expect(restoreGame(snapshotGame(state, 1), 2)).toMatchObject({ config, phase: 'playing' })
    // Only training has these sizes.
    expect(restoreGame({ ...snapshotGame(state, 1), training: false }, 2)).toBeNull()
  })
})
