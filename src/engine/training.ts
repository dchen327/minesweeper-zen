import { createBoard } from './board'
import { placeMines } from './placement'
import { configFromPreset } from '../presets'
import { mulberry32 } from './rng'
import { solveFrom, solvePath, type SolveStep } from './solver'

export type TrainingSize = 'intermediate' | 'expert'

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
 * Boards are cheap, so this keeps the best one found within the budget.
 */
export function dealTraining(seed: number, budgetMs: number, size: TrainingSize = 'intermediate'): TrainingDeal | null {
  const { width, height, mines } = configFromPreset(size)
  const total = width * height
  const started = Date.now()
  const rng = mulberry32(seed)
  const wantCount = rng() < COUNT_SHARE
  let best: { score: number; deal: TrainingDeal } | null = null
  let fallback: { score: number; deal: TrainingDeal } | null = null

  while (Date.now() - started < budgetMs) {
    const first = Math.floor(rng() * total)
    const placed = placeMines(width, height, mines, first, rng)
    const board = createBoard(width, height, placed)
    if (board.counts[first] !== 0) continue
    if (!solveFrom(board, [first]).solved) continue
    const steps = solvePath(board, first)
    if (!steps) continue

    const freezes = bestFreeze(steps, width, total)
    const wanted = wantCount ? freezes.withCount : freezes.without
    const other = wantCount ? freezes.without : freezes.withCount
    if (wanted && (!best || wanted.score > best.score)) best = makeDeal(wanted, steps, placed)
    if (other && (!fallback || other.score > fallback.score)) fallback = makeDeal(other, steps, placed)
  }
  return best?.deal ?? fallback?.deal ?? null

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

/**
 * The best stopping point for each kind of finish: one whose tail needs the
 * mine count, and one whose tail does not. A board that never needs the count
 * can only offer the second.
 */
function bestFreeze(steps: SolveStep[], width: number, total: number) {
  const hardCells = new Set<number>()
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
    for (const cell of step.safe) hardCells.add(cell)
    for (const cell of step.mine) hardCells.add(cell)
    if (step.kind === 'count') count = true
    const hard = hardCells.size
    if (hard <= easy) continue
    const spots = countSpots([...hardCells], width)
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

type Freeze = { at: number; score: number; spots: number; hard: number; easy: number; count: boolean }

function countSpots(cells: number[], width: number): number {
  const parent = cells.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!
      i = parent[i]!
    }
    return i
  }
  for (let a = 0; a < cells.length; a++) {
    const ax = cells[a]! % width
    const ay = Math.floor(cells[a]! / width)
    for (let b = a + 1; b < cells.length; b++) {
      const bx = cells[b]! % width
      const by = Math.floor(cells[b]! / width)
      if (Math.max(Math.abs(ax - bx), Math.abs(ay - by)) <= SPOT_REACH) parent[find(a)] = find(b)
    }
  }
  const roots = new Set<number>()
  for (let i = 0; i < cells.length; i++) roots.add(find(i))
  return roots.size
}
