import { afterEach, describe, expect, it, vi } from 'vitest'
import handler from '../../api/leaderboard'
import { NotTopError, confirmWin, looksTop } from './leaderboard'

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('confirming a win', () => {
  it('survives a failed request instead of dropping the score', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockResolvedValueOnce(answer({}, 500)).mockResolvedValueOnce(answer({ seconds: 9, qualifies: true }))
    vi.stubGlobal('fetch', fetch)
    const confirmed = confirmWin('run', 9)
    await vi.runAllTimersAsync()
    expect(await confirmed).toEqual({ run: 'run', seconds: 9 })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not ask again once the server says the time is not a top 10', async () => {
    const fetch = vi.fn().mockResolvedValue(answer({ seconds: 9, qualifies: false }))
    vi.stubGlobal('fetch', fetch)
    await expect(confirmWin('run', 9)).rejects.toBeInstanceOf(NotTopError)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('looksTop', () => {
  const full = Array.from({ length: 10 }, (_, i) => ({ id: `${i}`, name: 'A', seconds: 10 + i }))

  it('compares with the last place on a full board', () => {
    expect(looksTop(full, 18)).toBe(true)
    expect(looksTop(full, 19)).toBe(false)
  })

  it('takes any time on a board with room, and none on a board never loaded', () => {
    expect(looksTop(full.slice(1), 500)).toBe(true)
    expect(looksTop(undefined, 1)).toBe(false)
  })
})

describe('the time that is ranked', () => {
  /** Plays one run on the real API with an in-memory store, finishing after `ms`. */
  async function finish(ms: number, claimed?: unknown, between: { at: number; action: string }[] = []) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.stubEnv('KV_REST_API_URL', 'http://store.invalid')
    vi.stubEnv('KV_REST_API_TOKEN', 'token')
    const store = new Map<string, string>()
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const [command, key, value] = JSON.parse(init.body) as string[]
      if (command === 'SET') store.set(key!, value!)
      return answer({ result: command === 'GET' ? (store.get(key!) ?? null) : command === 'ZRANGE' ? [] : 'OK' })
    })
    const call = async (body: unknown) => {
      let out: unknown
      const res = { status: () => res, setHeader: () => {}, json: (value: unknown) => void (out = value) }
      await handler({ method: 'POST', query: {}, body }, res)
      return out as { run: string; seconds: number }
    }
    const { run } = await call({ action: 'start', preset: 'beginner' })
    const started = Date.now()
    for (const { at, action } of between) {
      vi.setSystemTime(started + at)
      await call({ action, run, moves: 1 })
    }
    vi.setSystemTime(started + ms)
    const { seconds } = await call({ action: 'finish', run, seconds: claimed })
    vi.unstubAllEnvs()
    return seconds
  }

  it('matches the game when the finish arrives a little late', async () => {
    expect(await finish(14_352, 12)).toBe(12)
  })

  it('leaves out time away, but not a pause that never ended', async () => {
    const away = [
      { at: 5_000, action: 'pause' },
      { at: 35_000, action: 'resume' },
    ]
    expect(await finish(50_000, 20, away)).toBe(20)
    expect(await finish(50_000, 5, away.slice(0, 1))).toBe(50)
  })

  it('stays on the server clock when the page claims far less, or nothing sensible', async () => {
    expect(await finish(60_000, 5)).toBe(60)
    expect(await finish(14_000)).toBe(14)
    expect(await finish(14_000, 'fast')).toBe(14)
    expect(await finish(2_000, -1)).toBe(1)
  })
})
