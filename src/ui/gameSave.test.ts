import { describe, expect, it } from 'vitest'
import { createBoard, revealCell, toggleFlag } from '../engine/board'
import { configFromPreset } from '../presets'
import { loadGame, restoreGame, snapshotGame, writeClock, writeGame } from './gameSave'
import { initialState, reducer, type GameState } from './reducer'

function memory(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const data = new Map<string, string>()
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    },
  }
}

function playing(): GameState {
  const config = configFromPreset('beginner')
  const mines = new Uint8Array(81)
  mines[80] = 1
  for (let i = 70; i < 79; i++) mines[i] = 1
  let board = revealCell(createBoard(9, 9, mines), 0)
  board = toggleFlag(board, 80)
  return {
    ...initialState(config),
    phase: 'playing',
    board,
    startedAt: 1_000,
    endedAt: null,
  }
}

describe('saved game', () => {
  it('restores the board and the time already on the clock', () => {
    const state = playing()
    const stored = snapshotGame(state, 6_500)
    const restored = restoreGame(stored, 20_000)
    expect(restored).not.toBeNull()
    expect(restored!.board!.mines).toEqual(state.board!.mines)
    expect(restored!.board!.revealed).toEqual(state.board!.revealed)
    expect(restored!.board!.flagged).toEqual(state.board!.flagged)
    expect(restored!.phase).toBe('playing')
    expect(restored!.startedAt).toBe(20_000 - 5_500)
    expect(restored!.endedAt).toBeNull()
  })

  it('keeps question marks, and loads saves made before marks existed', () => {
    const state = playing()
    const board = toggleFlag(toggleFlag(state.board!, 79, true), 79, true)
    const stored = snapshotGame({ ...state, board }, 6_500)!
    expect(restoreGame(stored, 20_000)!.board!.marked[79]).toBe(1)
    const { marked: _, ...older } = stored
    expect(restoreGame(older, 20_000)!.board!.marked.every((bit) => bit === 0)).toBe(true)
  })

  it('keeps a finished game at the time it ended', () => {
    const state = reducer(playing(), { type: 'reveal', index: 70, now: 9_000 })
    expect(state.phase).toBe('lost')
    const restored = restoreGame(snapshotGame(state, 30_000), 40_000)
    expect(restored!.phase).toBe('lost')
    expect(restored!.board!.hit).toBe(70)
    expect(restored!.endedAt! - restored!.startedAt!).toBe(8_000)
  })

  it('rejects a damaged save', () => {
    const stored = snapshotGame(playing(), 2_000)!
    stored.mine[0] = 2
    expect(restoreGame(stored, 3_000)).toBeNull()
    expect(restoreGame({ width: 9 }, 3_000)).toBeNull()
  })

  it('restores the move before a death so undo still works', () => {
    const state = playing()
    const died = reducer(state, { type: 'reveal', index: 70, now: 9_000 })
    const restored = restoreGame(snapshotGame(died, 30_000), 40_000)
    expect(restored!.phase).toBe('lost')
    const back = reducer(restored!, { type: 'undo' })
    expect(back.phase).toBe('playing')
    // 29 s had passed when it was saved, 21 of them since the loss. The time closed is left out.
    expect(back.startedAt).toBe(40_000 - 29_000)
    expect(back.board!.hit).toBe(-1)
    expect(back.board!.revealed).toEqual(state.board!.revealed)
    expect(back.endedAt).toBeNull()
  })

  it('round-trips through storage and drops a board that has not started', () => {
    const store = memory()
    writeGame(playing(), store, 4_000)
    const restored = loadGame(store, 9_000)
    expect(restored!.board!.flagged[80]).toBe(1)
    expect(restored!.startedAt).toBe(9_000 - 3_000)
    writeGame(initialState(configFromPreset('beginner')), store, 9_000)
    expect(loadGame(store, 9_000)).toBeNull()
  })
})

describe('saving the clock between moves', () => {
  it('keeps the time of a page that never got to save', () => {
    const store = memory()
    writeGame(playing(), store, 2_000)
    writeClock(playing(), store, 91_000)
    expect(loadGame(store, 200_000)!.startedAt).toBe(200_000 - 90_000)
  })

  it('leaves alone a game another tab has saved since', () => {
    const store = memory()
    writeGame(playing(), store, 2_000)
    store.setItem('minesweeper-zen.game', 'theirs')
    writeClock(playing(), store, 91_000)
    expect(store.getItem('minesweeper-zen.game')).toBe('theirs')
  })
})
