import { describe, expect, it } from 'vitest'
import { configFromPreset } from '../presets'
import { initialState, reducer } from '../ui/reducer'
import { createBoard, neighborTable } from './board'
import { dealTraining, type TrainingDeal, type TrainingSize } from './training'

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
      const deal = dealTraining(3, budget, size)
      expect(deal).not.toBeNull()
      if (!deal) return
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
    }, 10_000)
  }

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
