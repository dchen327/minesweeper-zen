import { describe, expect, it } from 'vitest'
import { generate } from './generator'
import { maxMines, placeMines } from './placement'
import { mulberry32 } from './rng'
import { solveFrom } from './solver'
import { createBoard, openingCells } from './board'

const PRESETS = [
  { name: 'beginner', width: 9, height: 9, mines: 10 },
  { name: 'intermediate', width: 16, height: 16, mines: 40 },
  { name: 'expert', width: 30, height: 16, mines: 99 },
] as const

describe('generator', () => {
  it('caps mine density', () => {
    expect(maxMines(9, 9)).toBe(20)
    expect(maxMines(30, 16)).toBe(120)
    expect(maxMines(5, 5)).toBe(6)
  })

  it('is deterministic for a seed', () => {
    const request = { width: 9, height: 9, mineCount: 10, firstClick: 40, seed: 7, budgetMs: 2000 }
    const a = generate(request)
    const b = generate(request)
    expect(a.ok && b.ok).toBe(true)
    if (a.ok && b.ok) expect(Array.from(a.mines)).toEqual(Array.from(b.mines))
  })

  it.each(PRESETS)('deals a no-guess $name board', ({ width, height, mines }) => {
    const seeds = width > 20 ? [1, 2] : width > 12 ? [1, 2, 3, 4] : [1, 2, 3, 4, 5, 6, 7, 8]
    for (const seed of seeds) {
      const firstClick = (seed * 17) % (width * height)
      const result = generate({ width, height, mineCount: mines, firstClick, seed, budgetMs: 3000 })
      expect(result.ok, `${seed} failed after ${result.attempts} in ${result.elapsedMs}ms`).toBe(true)
      if (!result.ok) continue
      const board = createBoard(width, height, result.mines)
      expect(board.mineCount).toBe(mines)
      expect(board.counts[firstClick]).toBe(0)
      for (const cell of openingCells(width, height, firstClick)) expect(board.mines[cell]).toBe(0)
      expect(solveFrom(board, [firstClick]).solved).toBe(true)
    }
  })
})

describe('perf', () => {
  it('generates expert boards inside the budget', { timeout: 30_000 }, () => {
    const times: number[] = []
    for (const seed of [11, 22, 33]) {
      const started = performance.now()
      const result = generate({
        width: 30,
        height: 16,
        mineCount: 99,
        firstClick: seed % 2 === 0 ? 0 : 8 * 30 + 15,
        seed,
        budgetMs: 3000,
      })
      times.push(performance.now() - started)
      expect(result.ok, `seed ${seed} attempts ${result.attempts}`).toBe(true)
    }
    console.log('expert ms', times.map((time) => Math.round(time)))
    expect(Math.max(...times)).toBeLessThan(3000)
  })

  it('places the requested number of mines', () => {
    const mines = placeMines(9, 9, 10, 0, mulberry32(1))
    expect(mines.reduce((sum, cell) => sum + cell, 0)).toBe(10)
    expect(mines[0]).toBe(0)
  })
})
