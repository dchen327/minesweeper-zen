import { chord, createBoard, revealCell, toggleFlag, type Board } from '../engine/board'
import { playUpTo, type Practice } from '../engine/focus'
import { drillDone } from '../engine/training'
import type { Config } from '../presets'

export type Phase = 'ready' | 'generating' | 'playing' | 'won' | 'lost'

export type Drill = { safe: Uint8Array; mine: Uint8Array }

export type GameState = {
  config: Config
  phase: Phase
  board: Board | null
  startedAt: number | null
  endedAt: number | null
  pendingClick: number | null
  failure: boolean
  /** Set during training. The round ends when these cells are resolved. */
  drill: Drill | null
  /**
   * Every move that opened cells: the index for a click, or -1 - index for a chord.
   * Null for a game saved before moves were kept.
   */
  moves: number[] | null
  /** Cells the latest move settled on the player's behalf. */
  auto: ReadonlySet<number> | null
  /** A training flag that may yet become a question mark, so what follows from it waits. */
  held: boolean
  /** The position before the latest move, so one accidental death can be taken back. */
  previous: History | null
}

type History = Pick<GameState, 'board' | 'phase' | 'startedAt' | 'endedAt'>

export type Action =
  | { type: 'new'; config: Config }
  | { type: 'search'; config: Config }
  | { type: 'begin'; index: number }
  | { type: 'generated'; mines: Uint8Array; now: number }
  | {
      type: 'dealt'
      mines: Uint8Array
      revealed: Uint8Array
      flagged: Uint8Array
      goalSafe: Uint8Array
      goalMine: Uint8Array
    }
  | { type: 'failed' }
  // With `play`, training plays up to the next decision of that kind.
  | { type: 'reveal'; index: number; now: number; play?: Practice }
  | { type: 'flag'; index: number; now: number; marks?: boolean; play?: Practice }
  | { type: 'chord'; index: number; now: number; play?: Practice }
  /** Lets a held flag count. */
  | { type: 'release'; now: number; play?: Practice }
  | { type: 'undo' }
  | { type: 'stop'; now: number }
  | { type: 'pause'; ms: number }
  | { type: 'clock'; ms: number; now: number }

export function initialState(config: Config): GameState {
  return {
    config,
    phase: 'ready',
    board: null,
    startedAt: null,
    endedAt: null,
    pendingClick: null,
    failure: false,
    drill: null,
    moves: [],
    auto: null,
    held: false,
    previous: null,
  }
}

export function reducer(state: GameState, action: Action): GameState {
  switch (action.type) {
    case 'new':
      return initialState(action.config)
    case 'search':
      return { ...initialState(action.config), phase: 'generating' }
    case 'begin':
      if (state.phase !== 'ready') return state
      return { ...state, phase: 'generating', pendingClick: action.index, failure: false }
    case 'failed':
      if (state.phase !== 'generating') return state
      return { ...state, failure: true }
    case 'generated':
      return start(state, action.mines, action.now)
    case 'dealt':
      return resume(state, action.mines, action.revealed, action.flagged, {
        safe: action.goalSafe,
        mine: action.goalMine,
      })
    case 'pause': {
      if (action.ms <= 0 || state.startedAt == null) return state
      return {
        ...state,
        startedAt: state.startedAt + action.ms,
        endedAt: state.endedAt == null ? null : state.endedAt + action.ms,
      }
    }
    // Sets how long the game has taken, once the server says the timer was off.
    case 'clock': {
      if (state.startedAt == null) return state
      if (state.phase === 'lost') {
        const startedAt = action.now - action.ms
        return { ...state, startedAt, endedAt: state.endedAt == null ? null : state.endedAt + startedAt - state.startedAt }
      }
      if (state.phase !== 'playing' && state.phase !== 'won') return state
      return { ...state, startedAt: (state.endedAt ?? action.now) - action.ms }
    }
    case 'undo': {
      if (!state.previous) return state
      if (state.phase !== 'lost') return state
      // The clock has been running since the loss, so undo costs the time it took.
      return {
        ...state,
        ...state.previous,
        startedAt: state.startedAt,
        auto: null,
        moves: state.moves && state.moves.slice(0, -1),
        previous: null,
      }
    }
    // Leaves the timer where it is, once a loss is accepted.
    case 'stop': {
      if (state.phase !== 'lost' || state.startedAt == null) return state
      return { ...state, endedAt: action.now }
    }
    case 'flag': {
      if (state.phase !== 'playing' || !state.board) return state
      const board = toggleFlag(state.board, action.index, action.marks)
      if (board === state.board) return state
      const placed = board.flagged[action.index] === 1
      // With question marks on, the next click may be on its way to one.
      if (placed && action.marks && state.drill) return remember(state, { ...state, board, auto: null, held: true })
      return remember(state, afterMove(state, board, action.now, placed ? action.play : undefined))
    }
    case 'release': {
      if (!state.held || state.phase !== 'playing' || !state.board) return state
      return afterMove(state, state.board, action.now, action.play)
    }
    case 'reveal':
    case 'chord': {
      if (state.phase !== 'playing' || !state.board) return state
      const board =
        action.type === 'reveal'
          ? revealCell(state.board, action.index)
          : chord(state.board, action.index)
      if (board === state.board) return state
      const move = action.type === 'reveal' ? action.index : -1 - action.index
      const moves = state.moves && [...state.moves, move]
      return remember(state, { ...afterMove(state, board, action.now, action.play), moves })
    }
    default:
      return state
  }
}

function resume(
  state: GameState,
  mines: Uint8Array,
  revealed: Uint8Array,
  flagged: Uint8Array,
  drill: Drill,
): GameState {
  if (state.phase !== 'generating') return state
  const board = createBoard(state.config.width, state.config.height, mines)
  return {
    ...state,
    phase: 'playing',
    board: { ...board, revealed: revealed.slice(), flagged: flagged.slice() },
    pendingClick: null,
    failure: false,
    startedAt: null,
    endedAt: null,
    drill,
    previous: null,
  }
}

function start(state: GameState, mines: Uint8Array, now: number): GameState {
  if (state.phase !== 'generating' || state.pendingClick == null) return state
  const board = revealCell(createBoard(state.config.width, state.config.height, mines), state.pendingClick)
  return settle(
    { ...state, pendingClick: null, failure: false, startedAt: now, endedAt: null, moves: [state.pendingClick] },
    board,
    now,
  )
}

function remember(state: GameState, next: GameState): GameState {
  return {
    ...next,
    previous: {
      board: state.board,
      phase: state.phase,
      startedAt: state.startedAt,
      endedAt: state.endedAt,
    },
  }
}

function afterMove(before: GameState, played: Board, now: number, play?: Practice): GameState {
  if (played.status === 'lost') return settle({ ...before, auto: null, held: false }, played, now)
  const easy = play && before.drill && played.status === 'playing' ? playUpTo(played, play) : null
  const board = easy?.board ?? played
  const state = { ...before, held: false, auto: easy && easy.cells.length > 0 ? new Set(easy.cells) : null }
  if (
    state.drill &&
    drillDone(board.revealed, board.flagged, state.drill.safe, state.drill.mine)
  ) {
    return { ...state, board, phase: 'won', endedAt: now }
  }
  if (board.status === 'won') return settle(state, board, now)
  return { ...state, board }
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
