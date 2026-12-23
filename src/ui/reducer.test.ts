import { describe, expect, it } from 'vitest'
import { createBoard, revealCell, toggleFlag } from '../engine/board'
import { configFromPreset } from '../presets'
import { initialState, reducer, type GameState } from './reducer'

function playing(): GameState {
  const config = configFromPreset('beginner')
  const mines = new Uint8Array(81)
  mines[80] = 1
  for (let i = 70; i < 79; i++) mines[i] = 1
  let board = revealCell(createBoard(9, 9, mines), 0)
  board = toggleFlag(board, 80)
  return { ...initialState(config), phase: 'playing', board, startedAt: 1_000, endedAt: null }
}

describe('undo', () => {
  it('puts the board back after a click on a mine', () => {
    const state = playing()
    const died = reducer(state, { type: 'reveal', index: 70, now: 5_000 })
    expect(died.phase).toBe('lost')
    expect(died.board!.hit).toBe(70)
    const back = reducer(died, { type: 'undo', now: 60_000, penaltyMs: 20_000 })
    expect(back.phase).toBe('playing')
    expect(back.board!.status).toBe('playing')
    expect(back.board!.hit).toBe(-1)
    expect(back.board!.revealed).toEqual(state.board!.revealed)
    expect(back.endedAt).toBeNull()
    // Four seconds played, twenty for the undo, and none for the wait on the loss screen.
    expect(60_000 - back.startedAt!).toBe(24_000)
    expect(died.moves).toEqual([70])
    expect(back.moves).toEqual([])
    expect(reducer(back, { type: 'undo', now: 60_000, penaltyMs: 20_000 })).toBe(back)
  })

  it('does not take back a move while the game is still going', () => {
    const state = playing()
    const flagged = reducer(state, { type: 'flag', index: 79, now: 2_000 })
    expect(flagged.board!.flagged[79]).toBe(1)
    expect(reducer(flagged, { type: 'undo', now: 60_000, penaltyMs: 20_000 })).toBe(flagged)
  })

  it('leaves a finished win alone', () => {
    const state = playing()
    const won: GameState = {
      ...state,
      phase: 'won',
      previous: { board: state.board, phase: 'playing', startedAt: state.startedAt, endedAt: null },
    }
    expect(reducer(won, { type: 'undo', now: 60_000, penaltyMs: 20_000 })).toBe(won)
  })
})

describe('clock', () => {
  it('sets the time of a running or won game to what the server says', () => {
    expect(reducer(playing(), { type: 'clock', ms: 9_000, now: 20_000 }).startedAt).toBe(11_000)
    const won: GameState = { ...playing(), phase: 'won', endedAt: 15_000 }
    const settled = reducer(won, { type: 'clock', ms: 9_000, now: 99_000 })
    expect([settled.startedAt, settled.endedAt]).toEqual([6_000, 15_000])
  })
})
