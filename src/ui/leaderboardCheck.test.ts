import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler from '../../api/leaderboard'
import { neighborTable } from '../engine/board'
import { generate } from '../engine/generator'
import { mulberry32 } from '../engine/rng'
import { configFromPreset, type PresetName } from '../presets'
import { initialState, reducer, type GameState } from './reducer'

type Reply = { run: string; seconds: number; qualifies: boolean; elapsed: number; error?: string }

let store: Map<string, string>
let added: string[]

beforeEach(() => {
  store = new Map()
  added = []
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-03-01T00:00:00Z') })
  vi.stubEnv('KV_REST_API_URL', 'http://store.invalid')
  vi.stubEnv('KV_REST_API_TOKEN', 'token')
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const [command, key, value, member] = JSON.parse(init.body) as string[]
    if (command === 'SET') store.set(key!, value!)
    if (command === 'ZADD') added.push(`${value} ${member}`)
    return new Response(JSON.stringify({ result: command === 'GET' ? (store.get(key!) ?? null) : command === 'ZRANGE' ? [] : 'OK' }))
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function call(body: unknown): Promise<Reply> {
  let out: unknown
  const res = { status: () => res, setHeader: () => {}, json: (value: unknown) => void (out = value) }
  await handler({ method: 'POST', query: {}, body }, res)
  return out as Reply
}

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)

/** Plays a real board to a win through the game itself, with flags, chords and wrong flags. */
function play(preset: PresetName, seed: number): { mines: number[]; moves: number[] } {
  const config = configFromPreset(preset)
  const rng = mulberry32(seed)
  const total = config.width * config.height
  const pick = <T,>(list: T[]) => list[Math.floor(rng() * list.length)]!
  const firstClick = Math.floor(rng() * total)
  vi.useRealTimers()
  const made = generate({ width: config.width, height: config.height, mineCount: config.mines, firstClick, seed, budgetMs: 20_000 })
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-03-01T00:00:00Z') })
  if (!made.ok) throw new Error('no board')
  let state: GameState = reducer(initialState(config), { type: 'begin', index: firstClick })
  state = reducer(state, { type: 'generated', mines: made.mines, now: 0 })
  const table = neighborTable(config.width, config.height)
  for (let step = 0; state.phase === 'playing' && step < 20_000; step++) {
    const board = state.board!
    const index = Math.floor(rng() * total)
    const act = (type: 'reveal' | 'flag' | 'chord', at: number) => (state = reducer(state, { type, index: at, now: step }))
    if (board.revealed[index]) {
      const around = table[index]!
      const wrong = around.some((n) => board.flagged[n] && !board.mines[n])
      const flags = around.filter((n) => board.flagged[n]).length
      if (!wrong && flags === board.counts[index]) act('chord', index)
    } else if (board.mines[index]) {
      if (!board.flagged[index]) act('flag', index)
    } else if (board.flagged[index] || rng() < 0.1) act('flag', index)
    else act('reveal', pick([index]))
  }
  expect(state.phase).toBe('won')
  return { mines: [...state.board!.mines].flatMap((mine, i) => (mine ? [i] : [])), moves: state.moves! }
}

async function submit(preset: PresetName, game: object, ms = 60_000) {
  const { run } = await call({ action: 'start', preset })
  wait(ms)
  const end = await call({ action: 'finish', run, seconds: Math.floor(ms / 1000), ...game })
  await call({ action: 'submit', run, name: 'Me' })
  return { ranked: end.qualifies, seconds: end.seconds, saved: added.length }
}

describe('checking a finished game', () => {
  it('accepts every honest game', async () => {
    let chords = 0
    for (const [preset, games] of [['beginner', 150], ['intermediate', 40], ['expert', 5]] as const) {
      for (let seed = 1; seed <= games; seed++) {
        const game = play(preset, seed)
        chords += game.moves.filter((move) => move < 0).length
        added = []
        expect(await submit(preset, game), `${preset} ${seed}`).toEqual({ ranked: true, seconds: 60, saved: 1 })
      }
    }
    expect(chords).toBeGreaterThan(200)
  }, 60_000)

  it('turns away games that were not played', async () => {
    const real = play('intermediate', 7)
    const corner = Array.from({ length: 40 }, (_, i) => i)
    const fakes: Record<string, object> = {
      'no moves': {},
      'nonsense': { mines: 'x', moves: [null] },
      'unfinished': { ...real, moves: real.moves.slice(0, 2) },
      'opens a mine': { ...real, moves: [...real.moves, real.mines[0]!] },
      'too few mines': { ...real, mines: real.mines.slice(1) },
      'the same mine twice': { ...real, mines: [real.mines[1]!, ...real.mines.slice(1)] },
      'a board made to open at once': { mines: corner, moves: [255] },
    }
    for (const [name, game] of Object.entries(fakes)) {
      expect(await submit('intermediate', game), name).toEqual({ ranked: false, seconds: 60, saved: 0 })
    }
  })

  it('turns away clicks no person could make, but allows a quick burst', async () => {
    const game = play('intermediate', 7)
    expect((await submit('intermediate', game, 1_000)).ranked).toBe(false)
    expect((await submit('intermediate', game, 12_000)).ranked).toBe(true)
  })
})

describe('time away', () => {
  async function away(moves: [number, number]) {
    const { run } = await call({ action: 'start', preset: 'beginner' })
    wait(5_000)
    await call({ action: 'pause', run, moves: moves[0] })
    wait(60_000)
    return Math.round((await call({ action: 'resume', run, moves: moves[1] })).elapsed / 1000)
  }

  it('is left out only when nothing was played meanwhile', async () => {
    expect(await away([4, 4])).toBe(5)
    expect(await away([4, 9])).toBe(65)
  })

  it('stops being left out after many pauses', async () => {
    const { run } = await call({ action: 'start', preset: 'beginner' })
    let elapsed = 0
    for (let i = 0; i < 25; i++) {
      await call({ action: 'pause', run, moves: 1 })
      wait(10_000)
      elapsed = (await call({ action: 'resume', run, moves: 1 })).elapsed
    }
    expect(elapsed).toBe(50_000)
  })

  it('notices a game solved while paused and then clicked out at once', async () => {
    const game = play('intermediate', 7)
    const { run } = await call({ action: 'start', preset: 'intermediate' })
    wait(3_000)
    await call({ action: 'pause', run, moves: 2 })
    wait(300_000)
    await call({ action: 'resume', run, moves: 2 })
    wait(1_000)
    expect((await call({ action: 'finish', run, seconds: 4, ...game })).qualifies).toBe(false)
  })

  it('survives a pause that arrives after its resume', async () => {
    const { run } = await call({ action: 'start', preset: 'beginner' })
    wait(5_000)
    await call({ action: 'resume', run, moves: 3 })
    await call({ action: 'pause', run, moves: 3 })
    wait(20_000)
    await call({ action: 'pause', run, moves: 8 })
    wait(60_000)
    expect((await call({ action: 'resume', run, moves: 8 })).elapsed).toBe(25_000)
  })
})

describe('undo', () => {
  /** Loses after 10s, waits on the loss screen, takes it back, and wins 10s later. */
  async function undone(undo: object, { sent = true, repeat = 1, finish = {} } = {}) {
    const game = play('intermediate', 7)
    const { run } = await call({ action: 'start', preset: 'intermediate' })
    wait(10_000)
    await call({ action: 'pause', run, moves: 5 })
    wait(300_000)
    let elapsed = 0
    if (sent) for (let i = 0; i < repeat; i++) elapsed = (await call({ action: 'undo', run, moves: 5, ...undo })).elapsed
    wait(10_000)
    const end = await call({ action: 'finish', run, seconds: 40, ...game, ...finish })
    await call({ action: 'submit', run, name: 'Me' })
    return { elapsed, seconds: end.seconds, ranked: end.qualifies, saved: added.length }
  }

  it('adds 20 seconds each, leaves the loss screen off the clock, and stays ranked', async () => {
    expect(await undone({ undos: 1 })).toEqual({ elapsed: 30_000, seconds: 40, ranked: true, saved: 1 })
    added = []
    expect(await undone({ undos: 1 }, { repeat: 3 })).toEqual({ elapsed: 30_000, seconds: 40, ranked: true, saved: 1 })
    added = []
    expect(await undone({ undos: 2 }, { finish: { seconds: 60 } })).toEqual({ elapsed: 50_000, seconds: 60, ranked: true, saved: 1 })
  })

  it('cannot be hidden by claiming the time without it', async () => {
    expect((await undone({ undos: 1 }, { finish: { seconds: 20 } })).seconds).toBe(40)
  })

  it('still counts when only the finish mentions it', async () => {
    expect((await undone({}, { sent: false, finish: { undos: 1 } })).seconds).toBe(340)
  })

  it('is not ranked after the board was shown, or from a page that predates the cost', async () => {
    expect(await undone({ undos: 1, seen: true })).toMatchObject({ ranked: false, saved: 0 })
    expect(await undone({})).toMatchObject({ ranked: false, saved: 0 })
  })
})
