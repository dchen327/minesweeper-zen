import { createBoard, type Status } from '../engine/board'
import { drillDone } from '../engine/training'
import { presetOf, trainingPresetOf } from '../presets'
import { MAX_SECONDS } from '../storage'
import type { GameState } from './reducer'

const KEY = 'minesweeper-zen.game'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

type StoredGame = {
  training: boolean
  width: number
  height: number
  mines: number
  status: Status
  hit: number
  elapsed: number
  /** Time since a loss, which counts if the loss is taken back. */
  waited?: number
  mine: number[]
  revealed: number[]
  flagged: number[]
  marked?: number[]
  drillSafe: number[] | null
  drillMine: number[] | null
  moves?: number[]
  previous: StoredPrevious | null
}

type StoredPrevious = {
  status: Status
  hit: number
  revealed: number[]
  flagged: number[]
  marked?: number[]
}

export function snapshotGame(state: GameState, now: number): StoredGame | null {
  const { board } = state
  if (!board || (state.phase !== 'playing' && state.phase !== 'won' && state.phase !== 'lost')) return null
  const end = state.endedAt ?? now
  const elapsed = state.startedAt == null ? 0 : Math.max(0, Math.min(MAX_SECONDS * 1000, end - state.startedAt))
  return {
    training: state.drill != null,
    width: board.width,
    height: board.height,
    mines: board.mineCount,
    status: state.phase === 'playing' ? 'playing' : state.phase,
    hit: state.phase === 'lost' ? board.hit : -1,
    elapsed,
    waited: state.phase === 'lost' && state.endedAt != null ? Math.max(0, now - state.endedAt) : undefined,
    mine: [...board.mines],
    revealed: [...board.revealed],
    flagged: [...board.flagged],
    marked: [...board.marked],
    drillSafe: state.drill ? [...state.drill.safe] : null,
    drillMine: state.drill ? [...state.drill.mine] : null,
    moves: state.moves ? [...state.moves] : undefined,
    previous: storedPrevious(state),
  }
}

function storedPrevious(state: GameState): StoredPrevious | null {
  const previous = state.previous
  if (!previous?.board) return null
  if (previous.phase !== 'playing' && previous.phase !== 'won' && previous.phase !== 'lost') return null
  return {
    status: previous.phase,
    hit: previous.phase === 'lost' ? previous.board.hit : -1,
    revealed: [...previous.board.revealed],
    flagged: [...previous.board.flagged],
    marked: [...previous.board.marked],
  }
}

export function restoreGame(value: unknown, now: number): GameState | null {
  const stored = readStored(value)
  if (!stored) return null
  const preset = (stored.training ? trainingPresetOf : presetOf)(stored.width, stored.height, stored.mines)
  if (!preset) return null
  const total = stored.width * stored.height
  const mine = bits(stored.mine, total)
  const revealed = bits(stored.revealed, total)
  const flagged = bits(stored.flagged, total)
  if (!mine || !revealed || !flagged) return null
  let mineCount = 0
  for (let i = 0; i < total; i++) if (mine[i]) mineCount++
  if (mineCount !== stored.mines) return null
  const marked = bits(stored.marked, total) ?? new Uint8Array(total)
  for (let i = 0; i < total; i++) if (revealed[i] || flagged[i]) marked[i] = 0
  for (let i = 0; i < total; i++) if (revealed[i]) flagged[i] = 0
  if (stored.status === 'lost') {
    if (stored.hit < 0 || stored.hit >= total || !mine[stored.hit]) return null
  } else if ([...revealed].some((open, index) => open && mine[index])) {
    return null
  }
  const drill = stored.training ? readDrill(stored.drillSafe, stored.drillMine, total) : null
  if (stored.training && !drill) return null
  const board = createBoard(stored.width, stored.height, mine)
  const end = now - (stored.status === 'lost' ? (stored.waited ?? 0) : 0)
  const startedAt = stored.training ? null : end - stored.elapsed
  const endedAt = stored.status === 'playing' || stored.training ? null : end
  return {
    config: { width: stored.width, height: stored.height, mines: stored.mines, preset },
    phase: stored.status,
    board: {
      ...board,
      revealed,
      flagged,
      marked,
      status: stored.status,
      hit: stored.status === 'lost' ? stored.hit : -1,
    },
    startedAt,
    endedAt,
    pendingClick: null,
    failure: false,
    drill,
    moves: stored.moves ?? null,
    auto: null,
    // The page may have closed before the flag that solved it counted.
    held: stored.status === 'playing' && drill != null && drillDone(revealed, flagged, drill.safe, drill.mine),
    previous: readPrevious(stored.previous, board, startedAt),
  }
}

function readPrevious(stored: StoredPrevious | null, board: ReturnType<typeof createBoard>, startedAt: number | null) {
  if (!stored || stored.status !== 'playing') return null
  const revealed = bits(stored.revealed, board.mines.length)
  const flagged = bits(stored.flagged, board.mines.length)
  if (!revealed || !flagged) return null
  if ([...revealed].some((open, index) => open && board.mines[index])) return null
  for (let i = 0; i < revealed.length; i++) if (revealed[i]) flagged[i] = 0
  const marked = bits(stored.marked, board.mines.length) ?? new Uint8Array(board.mines.length)
  for (let i = 0; i < marked.length; i++) if (revealed[i] || flagged[i]) marked[i] = 0
  return {
    phase: 'playing' as const,
    startedAt,
    endedAt: null,
    board: { ...board, revealed, flagged, marked, status: 'playing' as const, hit: -1 },
  }
}

function readDrill(safe: number[] | null, mine: number[] | null, total: number): GameState['drill'] {
  const goalSafe = bits(safe, total)
  const goalMine = bits(mine, total)
  if (!goalSafe || !goalMine) return null
  let marks = 0
  for (let i = 0; i < total; i++) if (goalSafe[i] || goalMine[i]) marks++
  if (marks === 0) return null
  return { safe: goalSafe, mine: goalMine }
}

function readStored(value: unknown): StoredGame | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<StoredGame>
  if (record.training !== true && record.training !== false) return null
  if (record.status !== 'playing' && record.status !== 'won' && record.status !== 'lost') return null
  if (typeof record.width !== 'number' || typeof record.height !== 'number' || typeof record.mines !== 'number') return null
  if (typeof record.hit !== 'number' || typeof record.elapsed !== 'number') return null
  if (!Array.isArray(record.mine) || !Array.isArray(record.revealed) || !Array.isArray(record.flagged)) return null
  return {
    training: record.training,
    width: record.width,
    height: record.height,
    mines: record.mines,
    status: record.status,
    hit: record.hit,
    elapsed: Math.max(0, Math.min(MAX_SECONDS * 1000, Math.floor(record.elapsed))),
    waited: typeof record.waited === 'number' ? Math.max(0, Math.min(MAX_SECONDS * 1000, Math.floor(record.waited))) : undefined,
    mine: record.mine,
    revealed: record.revealed,
    flagged: record.flagged,
    marked: Array.isArray(record.marked) ? record.marked : undefined,
    drillSafe: Array.isArray(record.drillSafe) ? record.drillSafe : null,
    drillMine: Array.isArray(record.drillMine) ? record.drillMine : null,
    moves: Array.isArray(record.moves) && record.moves.every(Number.isInteger) ? record.moves : undefined,
    previous: readStoredPrevious(record.previous),
  }
}

function readStoredPrevious(value: unknown): StoredPrevious | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<StoredPrevious>
  if (record.status !== 'playing' && record.status !== 'won' && record.status !== 'lost') return null
  if (typeof record.hit !== 'number' || !Array.isArray(record.revealed) || !Array.isArray(record.flagged)) return null
  return {
    status: record.status,
    hit: record.hit,
    revealed: record.revealed,
    flagged: record.flagged,
    marked: Array.isArray(record.marked) ? record.marked : undefined,
  }
}

function bits(value: unknown, length: number): Uint8Array | null {
  if (!Array.isArray(value) || value.length !== length) return null
  const out = new Uint8Array(length)
  for (let i = 0; i < length; i++) {
    const bit = value[i]
    if (bit !== 0 && bit !== 1) return null
    out[i] = bit
  }
  return out
}

export function loadGame(store: Store = localStorage, now = Date.now()): GameState | null {
  try {
    const raw = store.getItem(KEY)
    if (!raw) return null
    return restoreGame(JSON.parse(raw), now)
  } catch {
    return null
  }
}

/** What this page last stored, to tell whether another tab has stored something since. */
let written: string | null = null

export function writeGame(state: GameState, store: Store = localStorage, now = Date.now()): void {
  try {
    const snapshot = snapshotGame(state, now)
    written = snapshot && JSON.stringify(snapshot)
    if (written == null) store.removeItem(KEY)
    else store.setItem(KEY, written)
  } catch {
    // The board still plays if storage is full or blocked.
  }
}

/**
 * Saves the clock between moves, so a page that dies without warning keeps its time.
 * Leaves the game alone if another tab has stored its own.
 */
export function writeClock(state: GameState, store: Store = localStorage, now = Date.now()): void {
  try {
    if (written != null && store.getItem(KEY) === written) writeGame(state, store, now)
  } catch {
    // The board still plays if storage is blocked.
  }
}
