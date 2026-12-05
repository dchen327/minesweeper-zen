import { openingCells } from './board'

export const MIN_SIZE = 5
export const MAX_SIZE = 50

/** Density cap from the spec: mines ≤ min(25% of cells, cells − 9). */
export function maxMines(width: number, height: number): number {
  const cells = width * height
  return Math.min(Math.floor(cells * 0.25), cells - 9)
}

export function validSize(width: number, height: number, mines: number): boolean {
  if (!Number.isInteger(width) || !Number.isInteger(height) || !Number.isInteger(mines)) return false
  if (width < MIN_SIZE || height < MIN_SIZE || width > MAX_SIZE || height > MAX_SIZE) return false
  return mines >= 1 && mines <= maxMines(width, height)
}

/** Uniform mines outside the opening around `firstClick`. */
export function placeMines(
  width: number,
  height: number,
  mineCount: number,
  firstClick: number,
  rng: () => number,
): Uint8Array {
  const banned = new Set(openingCells(width, height, firstClick))
  const candidates: number[] = []
  const total = width * height
  for (let i = 0; i < total; i++) if (!banned.has(i)) candidates.push(i)
  if (mineCount > candidates.length) {
    throw new Error(`Cannot place ${mineCount} mines in ${candidates.length} cells`)
  }
  for (let i = 0; i < mineCount; i++) {
    const j = i + Math.floor(rng() * (candidates.length - i))
    const tmp = candidates[i]!
    candidates[i] = candidates[j]!
    candidates[j] = tmp
  }
  const mines = new Uint8Array(total)
  for (let i = 0; i < mineCount; i++) mines[candidates[i]!] = 1
  return mines
}
