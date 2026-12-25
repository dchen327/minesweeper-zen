import { createBoard, revealCell, type Board } from './board'
import { playEasy, playUpTo, provenSafe, type Practice } from './focus'
import { findHint } from './hint'
import { placeMines } from './placement'
import type { Config } from '../presets'
import { mulberry32 } from './rng'
import { solveHard, solvePath, type HardStep, type SolveStep } from './solver'

export type TrainingDeal = {
  mines: Uint8Array
  revealed: Uint8Array
  flagged: Uint8Array
  goalSafe: Uint8Array
  goalMine: Uint8Array
  /** Separate places on the board that need more than one number to read. */
  spots: number
  /** Cells settled by those reads, including the mine-count finish when there is one. */
  hard: number
  /** Cells a single number settles on its own. */
  easy: number
  /** True when finishing needs the mine count. */
  count: boolean
}

type Deal = Pick<TrainingDeal, 'mines' | 'revealed' | 'flagged' | 'goalSafe' | 'goalMine'>

export type TrainingKind = { config: Config; practice: Practice }

export function findTraining(seed: number, budgetMs: number, { config, practice }: TrainingKind): Deal | null {
  if (practice === 'mixed') return dealOpening(seed, budgetMs, config)
  if (practice === 'endgame') return dealTraining(seed, budgetMs, config)
  return dealPractice(seed, budgetMs, config, practice)
}

const MIN_SPOTS = 3
/** A finish with no mine count rarely has three spots, so two is enough. */
const MIN_PATTERN_SPOTS = 2
/** Hard cells this close together are one spot. */
const SPOT_REACH = 2
/** Share of deals whose finish needs the mine count. */
const COUNT_SHARE = 0.75
/** A no-count finish is only dealt once this much of the board is already open. */
const MIN_OPEN = 0.65

/** True when every cell the lesson called for has been opened or flagged. */
export function drillDone(
  revealed: Uint8Array,
  flagged: Uint8Array,
  goalSafe: Uint8Array,
  goalMine: Uint8Array,
): boolean {
  let any = false
  for (let i = 0; i < goalSafe.length; i++) {
    if (goalSafe[i]) {
      any = true
      if (!revealed[i]) return false
    }
    if (goalMine[i]) {
      any = true
      if (!flagged[i]) return false
    }
  }
  return any
}

/**
 * A no-guess board with the easy part already played. What is left is several
 * separate hard spots, played to the end. About three deals in four end with a
 * step that needs the mine count; the rest finish on patterns alone.
 * The first board of the wanted kind is dealt right away, so a deal takes
 * milliseconds. A board of the other kind is kept only as a fallback.
 */
export function dealTraining(seed: number, budgetMs: number, { width, height, mines }: Config): TrainingDeal | null {
  const total = width * height
  const started = Date.now()
  const rng = mulberry32(seed)
  const wantCount = rng() < COUNT_SHARE
  let fallback: TrainingDeal | null = null

  while (Date.now() - started < budgetMs) {
    const first = Math.floor(rng() * total)
    const placed = placeMines(width, height, mines, first, rng)
    const board = createBoard(width, height, placed)
    if (board.counts[first] !== 0) continue
    // Hardly any board is worth dealing, so the quick look comes before listing every step.
    const quick = solveHard(board, first)
    if (!quick) continue
    const may = mayFreeze(quick, width, total)
    if (!(wantCount ? may.withCount : may.without) && (fallback || !(wantCount ? may.without : may.withCount))) continue
    const steps = solvePath(board, first)
    if (!steps) continue

    const freezes = bestFreeze(steps, width, total)
    const wanted = wantCount ? freezes.withCount : freezes.without
    const other = wantCount ? freezes.without : freezes.withCount
    if (wanted) return makeDeal(wanted, steps, placed).deal
    if (other && !fallback) fallback = makeDeal(other, steps, placed).deal
  }
  return fallback

  function makeDeal(pick: Freeze, steps: SolveStep[], placed: Uint8Array): { score: number; deal: TrainingDeal } {
    const at = steps[pick.at]!
    const goalSafe = new Uint8Array(total)
    for (let i = 0; i < total; i++) if (!at.revealed[i] && !placed[i]) goalSafe[i] = 1
    return {
      score: pick.score,
      deal: {
        mines: placed,
        revealed: at.revealed,
        flagged: at.flagged,
        goalSafe,
        goalMine: new Uint8Array(total),
        spots: pick.spots,
        hard: pick.hard,
        easy: pick.easy,
        count: pick.count,
      },
    }
  }
}

/** How long to look for a board with more hard steps than the best so far. */
const OPENING_SEARCH_MS = 200
/** The most of the board that may be solved already when it is dealt from its opening. */
const MAX_SOLVED = 0.35

/**
 * A no-guess board from its first opening, with the easy moves played. Of the
 * boards found in the time that are mostly unsolved, it is the one with the most hard steps.
 */
export function dealOpening(
  seed: number,
  budgetMs: number,
  { width, height, mines }: Config,
): Deal | null {
  const total = width * height
  const rng = mulberry32(seed)
  const started = Date.now()
  let best: Board | null = null
  let most = 0
  for (;;) {
    const spent = Date.now() - started
    if (spent >= budgetMs || (best && spent >= OPENING_SEARCH_MS)) break
    const first = Math.floor(rng() * total)
    const board = createBoard(width, height, placeMines(width, height, mines, first, rng))
    if (board.counts[first] !== 0) continue
    const steps = solveHard(board, first)
    if (!steps || steps.length <= most) continue
    const opened = playEasy(revealCell(board, first)).board
    let solved = 0
    for (let i = 0; i < total; i++) solved += opened.revealed[i]! + opened.flagged[i]!
    if (solved > total * MAX_SOLVED) continue
    most = steps.length
    best = opened
  }
  return best && dealOf(best)
}

function dealOf({ mines, revealed, flagged }: Board): Deal {
  const goalSafe = Uint8Array.from(mines, (mine, i) => (mine || revealed[i] ? 0 : 1))
  return { mines, revealed, flagged, goalSafe, goalMine: new Uint8Array(mines.length) }
}

/** These decisions are rare, so the search takes longer, but stops early at a board with plenty. */
const RARE = { tangles: { searchMs: 600, plenty: 6 }, counting: { searchMs: 400, plenty: 4 } }

/** A no-guess board played up to its first decision of a rare kind, picked for having many of them. */
export function dealPractice(
  seed: number,
  budgetMs: number,
  { width, height, mines }: Config,
  practice: 'tangles' | 'counting',
): Deal | null {
  const { searchMs, plenty } = RARE[practice]
  const rng = mulberry32(seed)
  const started = Date.now()
  let best: Board | null = null
  let most = 0
  while (most < plenty) {
    const spent = Date.now() - started
    if (spent >= budgetMs || (best && spent >= searchMs)) break
    const first = Math.floor(rng() * width * height)
    const board = createBoard(width, height, placeMines(width, height, mines, first, rng))
    if (board.counts[first] !== 0) continue
    const steps = solveHard(board, first)
    if (!steps || (practice === 'counting' && !steps.some((step) => step.count))) continue
    const start = playUpTo(revealCell(board, first), practice).board
    const decisions = countDecisions(start, practice)
    if (decisions <= most) continue
    most = decisions
    best = start
  }
  return best && dealOf(best)
}

/** A board that takes longer than this to play ahead after a move would feel stuck. */
const MAX_TURN_MS = 60

/** How many decisions of its kind a board takes to finish, or 0 if it cannot be or is slow. */
function countDecisions(start: Board, practice: Practice): number {
  let board = start
  let decisions = 0
  while (board.status === 'playing') {
    const turn = performance.now()
    const cells = provenSafe(board, findHint(board))
    if (cells.length === 0) return 0
    board = playUpTo(revealCell(board, cells[0]!), practice).board
    if (performance.now() - turn > MAX_TURN_MS) return 0
    decisions++
  }
  return decisions
}

/**
 * The best stopping point for each kind of finish: one whose tail needs the
 * mine count, and one whose tail does not. A board that never needs the count
 * can only offer the second.
 */
function bestFreeze(steps: SolveStep[], width: number, total: number) {
  const spotsOf = new Spots(width, total)
  let easy = 0
  let count = false
  let withCount: Freeze | null = null
  let without: Freeze | null = null
  for (let at = steps.length - 1; at >= 0; at--) {
    const step = steps[at]!
    if (step.kind === 'easy') {
      easy += step.safe.length + step.mine.length
      continue
    }
    for (const cell of step.safe) spotsOf.add(cell)
    for (const cell of step.mine) spotsOf.add(cell)
    if (step.kind === 'count') count = true
    const hard = spotsOf.cells
    if (hard <= easy) continue
    const spots = spotsOf.count
    if (count) {
      if (spots < MIN_SPOTS) continue
    } else {
      let open = 0
      for (let i = 0; i < step.revealed.length; i++) open += step.revealed[i]!
      if (spots < MIN_PATTERN_SPOTS || open < total * MIN_OPEN) continue
    }
    const score = hard - easy
    const best = count ? withCount : without
    if (best && score <= best.score) continue
    const freeze = { at, score, spots, hard, easy, count }
    if (count) withCount = freeze
    else without = freeze
  }
  return { withCount, without }
}

/**
 * Whether `bestFreeze` could find each kind of finish. Easy cells are counted low
 * here, so a yes still has to be checked, but a no is certain.
 */
function mayFreeze(steps: HardStep[], width: number, total: number) {
  const spots = new Spots(width, total)
  let easy = 0
  let count = false
  let withCount = false
  let without = false
  for (let at = steps.length - 1; at >= 0; at--) {
    const step = steps[at]!
    easy += step.easyAfter
    if (step.count) count = true
    for (const cell of step.cells) spots.add(cell)
    if (spots.cells <= easy) continue
    if (count) withCount ||= spots.count >= MIN_SPOTS
    else without ||= spots.count >= MIN_PATTERN_SPOTS && step.open >= total * MIN_OPEN
  }
  return { withCount, without }
}

type Freeze = { at: number; score: number; spots: number; hard: number; easy: number; count: boolean }

/** Counts separate clusters of cells while cells are added one at a time. */
class Spots {
  cells = 0
  count = 0
  private readonly width: number
  private readonly parent: Int32Array

  constructor(width: number, total: number) {
    this.width = width
    this.parent = new Int32Array(total).fill(-1)
  }

  add(cell: number): void {
    const { parent, width } = this
    if (parent[cell] !== -1) return
    parent[cell] = cell
    this.cells++
    this.count++
    const x = cell % width
    for (let dy = -SPOT_REACH; dy <= SPOT_REACH; dy++) {
      for (let nx = Math.max(0, x - SPOT_REACH); nx <= Math.min(width - 1, x + SPOT_REACH); nx++) {
        const near = cell + dy * width + nx - x
        if (near < 0 || near >= parent.length || parent[near] === -1) continue
        const a = this.find(cell)
        const b = this.find(near)
        if (a === b) continue
        parent[a] = b
        this.count--
      }
    }
  }

  private find(cell: number): number {
    const { parent } = this
    while (parent[cell] !== cell) {
      parent[cell] = parent[parent[cell]!]!
      cell = parent[cell]!
    }
    return cell
  }
}
