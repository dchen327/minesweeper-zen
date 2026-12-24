import { describe, expect, it } from 'vitest'
import { configFromPreset } from '../presets'
import { initialState, reducer } from '../ui/reducer'
import { createBoard, neighborTable } from './board'
import { mulberry32 } from './rng'
import { solveRest } from './solver'
import { dealTraining, type TrainingDeal, type TrainingSize } from './training'

/** Replays the deal and reports whether any step left needs the mine count. */
function restNeedsCount(deal: TrainingDeal, size: TrainingSize): boolean {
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

function hasEasyMove(deal: TrainingDeal, size: TrainingSize): boolean {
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
      const deal = dealTraining(seedWanting(true), budget, size)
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
      const deal = dealTraining(seedWanting(false), budget, size)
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
    const dealt = (size: TrainingSize) => [3, 8, 21].map((seed) => hash(dealTraining(seed, 20_000, size)!))
    expect(dealt('intermediate')).toEqual([361297588, 2774385922, 646564227])
    expect(dealt('expert')).toEqual([2471698455, 2297558098, 2216842201])
  }, 60_000)

  it('ends when the rest of the board is open', () => {
    const deal = dealTraining(11, 800, 'intermediate')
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
