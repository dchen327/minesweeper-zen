import { createBoard } from './board'
import { placeMines } from './placement'
import { configFromPreset } from '../presets'
import { mulberry32 } from './rng'
import { findTrainingPosition, type TrainingLesson } from './solver'

export type TrainingDeal = {
  mines: Uint8Array
  revealed: Uint8Array
  flagged: Uint8Array
  lesson: TrainingLesson
  goalSafe: Uint8Array
  goalMine: Uint8Array
}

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
 * Intermediate board. Most deals are a few shared-neighbor deductions.
 * About a third look for an ending where the mine count picks the setup.
 */
export function dealTraining(seed: number, budgetMs: number): TrainingDeal | null {
  const { width, height, mines } = configFromPreset('intermediate')
  const started = Date.now()
  const rng = mulberry32(seed)
  const total = width * height
  const wantCount = rng() < 0.4
  while (Date.now() - started < budgetMs) {
    const first = Math.floor(rng() * total)
    const placed = placeMines(width, height, mines, first, rng)
    const board = createBoard(width, height, placed)
    if (board.counts[first] !== 0) continue
    let position = findTrainingPosition(board, first, wantCount ? 'count' : 'pattern')
    if (!position && wantCount && Date.now() - started >= budgetMs * 0.7) {
      position = findTrainingPosition(board, first, 'pattern')
    }
    if (!position) continue
    let opened = 0
    for (let i = 0; i < position.revealed.length; i++) opened += position.revealed[i]!
    if (opened < 12) continue
    return { mines: placed, ...position }
  }
  return null
}
