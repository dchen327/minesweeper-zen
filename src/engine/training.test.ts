import { describe, expect, it } from 'vitest'
import { configFromPreset } from '../presets'
import { initialState, reducer } from '../ui/reducer'
import { dealTraining } from './training'

describe('training deals', () => {
  it('pauses an intermediate board on a pattern or a mine count', () => {
    for (const seed of [1, 11, 21, 42]) {
      const deal = dealTraining(seed, 4000)
      expect(deal, `seed ${seed}`).not.toBeNull()
      if (!deal) continue
      expect(deal.mines.length).toBe(256)
      expect(deal.lesson === 'pattern' || deal.lesson === 'count').toBe(true)

      let opened = 0
      let hidden = 0
      let hiddenSafe = 0
      let goals = 0
      let outside = 0
      for (let i = 0; i < deal.mines.length; i++) {
        if (deal.revealed[i]) {
          opened++
          expect(deal.mines[i]).toBe(0)
          expect(deal.flagged[i]).toBe(0)
          expect(deal.goalSafe[i]).toBe(0)
          expect(deal.goalMine[i]).toBe(0)
        } else {
          hidden++
          if (!deal.mines[i]) hiddenSafe++
        }
        if (deal.flagged[i]) {
          expect(deal.mines[i]).toBe(1)
          expect(deal.goalMine[i]).toBe(0)
        }
        if (deal.goalSafe[i]) {
          goals++
          expect(deal.mines[i]).toBe(0)
          expect(deal.revealed[i]).toBe(0)
        }
        if (deal.goalMine[i]) {
          goals++
          expect(deal.mines[i]).toBe(1)
          expect(deal.flagged[i]).toBe(0)
        }
        if (!deal.revealed[i] && !deal.flagged[i] && !deal.goalSafe[i] && !deal.goalMine[i]) outside++
      }
      expect(opened).toBeGreaterThanOrEqual(12)
      expect(hidden).toBeGreaterThanOrEqual(5)
      expect(goals).toBeGreaterThanOrEqual(3)
      expect(goals).toBeLessThanOrEqual(8)
      if (deal.lesson === 'pattern') expect(outside).toBeGreaterThan(0)
    }
  })

  it('ends the round when the deduction is done and leaves the rest', () => {
    const deal = dealTraining(11, 4000)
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

    const now = 1_000
    for (let i = 0; i < deal.goalMine.length; i++) {
      if (!deal.goalMine[i] || state.phase !== 'playing') continue
      state = reducer(state, { type: 'flag', index: i, now })
    }
    for (let i = 0; i < deal.goalSafe.length; i++) {
      if (!deal.goalSafe[i] || state.phase !== 'playing') continue
      state = reducer(state, { type: 'reveal', index: i, now })
    }

    expect(state.phase).toBe('won')
    const board = state.board
    expect(board).not.toBeNull()
    if (!board) return
    let hiddenSafe = 0
    for (let i = 0; i < board.mines.length; i++) {
      if (!board.mines[i] && !board.revealed[i]) hiddenSafe++
    }
    expect(hiddenSafe).toBeGreaterThan(0)
  })

  it('sometimes deals a mine-count tiebreak, and never a single click', () => {
    let counts = 0
    const lessons: string[] = []
    for (let seed = 1; seed <= 12; seed++) {
      const deal = dealTraining(seed, 4000)
      expect(deal, `seed ${seed}`).not.toBeNull()
      if (!deal) continue
      let goals = 0
      for (let i = 0; i < deal.goalSafe.length; i++) goals += (deal.goalSafe[i] ?? 0) + (deal.goalMine[i] ?? 0)
      expect(goals, `seed ${seed}`).toBeGreaterThanOrEqual(3)
      if (deal.lesson === 'count') counts++
      lessons.push(`${seed}:${deal.lesson}:${goals}`)
    }
    expect(counts, lessons.join(' ')).toBeGreaterThan(0)
  })
})
