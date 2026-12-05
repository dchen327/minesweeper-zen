import { createBoard } from './board'
import { placeMines } from './placement'
import { mulberry32 } from './rng'
import { solveFrom } from './solver'

export type GenerateRequest = {
  width: number
  height: number
  mineCount: number
  firstClick: number
  seed: number
  budgetMs: number
}

export type GenerateResult =
  | { ok: true; mines: Uint8Array; attempts: number; elapsedMs: number }
  | { ok: false; attempts: number; elapsedMs: number }

/** Rejection-sample mine layouts until the logical solver can clear the board. */
export function generate(request: GenerateRequest): GenerateResult {
  const started = Date.now()
  const rng = mulberry32(request.seed)
  let attempts = 0
  while (Date.now() - started < request.budgetMs) {
    attempts++
    const mines = placeMines(
      request.width,
      request.height,
      request.mineCount,
      request.firstClick,
      rng,
    )
    const board = createBoard(request.width, request.height, mines)
    if (board.counts[request.firstClick] !== 0) {
      throw new Error('first click was not a blank')
    }
    if (solveFrom(board, [request.firstClick]).solved) {
      return { ok: true, mines, attempts, elapsedMs: Date.now() - started }
    }
  }
  return { ok: false, attempts, elapsedMs: Date.now() - started }
}
