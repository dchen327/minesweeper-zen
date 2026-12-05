import { createBoard, chord, revealCell, toggleFlag, type Board } from '../engine/board'
import type { Config } from '../presets'

export type Phase = 'ready' | 'generating' | 'playing' | 'won' | 'lost'

export type GameState = {
  config: Config
  phase: Phase
  board: Board | null
  startedAt: number | null
  endedAt: number | null
  pendingClick: number | null
  failure: boolean
}

export type Action =
  | { type: 'new'; config: Config }
  | { type: 'begin'; index: number }
  | { type: 'generated'; mines: Uint8Array; now: number }
  | { type: 'failed' }
  | { type: 'reveal'; index: number; now: number }
  | { type: 'flag'; index: number }
  | { type: 'chord'; index: number; now: number }

export function initialState(config: Config): GameState {
  return {
    config,
    phase: 'ready',
    board: null,
    startedAt: null,
    endedAt: null,
    pendingClick: null,
    failure: false,
  }
}

export function reducer(state: GameState, action: Action): GameState {
  switch (action.type) {
    case 'new':
      return initialState(action.config)
    case 'begin':
      if (state.phase !== 'ready') return state
      return { ...state, phase: 'generating', pendingClick: action.index, failure: false }
    case 'failed':
      if (state.phase !== 'generating') return state
      return { ...state, failure: true }
    case 'generated':
      return start(state, action.mines, action.now)
    case 'flag': {
      if (state.phase !== 'playing' || !state.board) return state
      const board = toggleFlag(state.board, action.index)
      return board === state.board ? state : { ...state, board }
    }
    case 'reveal':
    case 'chord': {
      if (state.phase !== 'playing' || !state.board) return state
      const board =
        action.type === 'reveal'
          ? revealCell(state.board, action.index)
          : chord(state.board, action.index)
      if (board === state.board) return state
      return settle(state, board, action.now)
    }
    default:
      return state
  }
}

function start(state: GameState, mines: Uint8Array, now: number): GameState {
  if (state.phase !== 'generating' || state.pendingClick == null) return state
  const board = revealCell(createBoard(state.config.width, state.config.height, mines), state.pendingClick)
  return settle(
    { ...state, pendingClick: null, failure: false, startedAt: now, endedAt: null },
    board,
    now,
  )
}

function settle(state: GameState, board: Board, now: number): GameState {
  const over = board.status !== 'playing'
  return {
    ...state,
    board,
    phase: over ? board.status : 'playing',
    endedAt: over ? now : state.endedAt,
  }
}
