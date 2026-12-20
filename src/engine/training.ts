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
  /** Cells settled by those reads, including the mine-count finish. */
  hard: number
  /** Cells a single number settles on its own. */
  easy: number
}

const MIN_SPOTS = 3
/** Hard cells this close together are one spot. */
const SPOT_REACH = 2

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
 * separate hard spots and an ending that needs the mine count, played to the end.
 * Boards are cheap, so this keeps the best one found within the budget.
 */
export function dealTraining(seed: number, budgetMs: number, size: TrainingSize = 'intermediate'): TrainingDeal | null {
  const { width, height, mines } = configFromPreset(size)
  const total = width * height
  const started = Date.now()
  const rng = mulberry32(seed)
  let best: { score: number; deal: TrainingDeal } | null = null

  while (Date.now() - started < budgetMs) {
    const first = Math.floor(rng() * total)
    const placed = placeMines(width, height, mines, first, rng)
    const board = createBoard(width, height, placed)
    if (board.counts[first] !== 0) continue
    if (!solveFrom(board, [first]).solved) continue
    const steps = solvePath(board, first)
    if (!steps) continue

    const pick = bestFreeze(steps, width)
    if (!pick) continue
    if (best && pick.score <= best.score) continue
    const at = steps[pick.at]!
    const goalSafe = new Uint8Array(total)
    for (let i = 0; i < total; i++) if (!at.revealed[i] && !placed[i]) goalSafe[i] = 1
    best = {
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
      },
    }
  }
  return best?.deal ?? null
}

/** The latest stopping point that still leaves enough hard spots and a mine-count finish. */
function bestFreeze(steps: SolveStep[], width: number) {
  const hardCells = new Set<number>()
  let easy = 0
  let count = false
  let best: { at: number; score: number; spots: number; hard: number; easy: number } | null = null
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
    if (!count || hard <= easy) continue
    const spots = countSpots([...hardCells], width)
    if (spots < MIN_SPOTS) continue
    const score = hard - easy
    if (!best || score > best.score) best = { at, score, spots, hard, easy }
  }
  return best
}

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
