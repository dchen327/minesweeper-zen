import type { PresetName } from '../presets'

export type LeaderEntry = { id: string; name: string; seconds: number }

export const NAME_MAX = 12

async function read(response: Response) {
  const body = (await response.json().catch(() => ({}))) as { error?: string }
  // A 400 says what is wrong with this score. Anything else is the server's own trouble.
  if (!response.ok) throw new Error((response.status === 400 && body.error) || 'Leaderboard unavailable')
  return body
}

async function post(body: Record<string, unknown>, timeoutMs?: number) {
  return read(
    await fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
      signal: timeoutMs == null ? undefined : AbortSignal.timeout(timeoutMs),
    }),
  )
}

const STORE_KEY = 'minesweeper-zen.leaderboard'
const cache = new Map<PresetName, LeaderEntry[]>()
const pending = new Map<PresetName, Promise<LeaderEntry[]>>()

// Start from the last boards this device saw, so the dialog is never empty while loading.
try {
  const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Partial<Record<PresetName, LeaderEntry[]>>
  for (const preset of ['beginner', 'intermediate', 'expert'] as const) {
    if (Array.isArray(saved[preset])) cache.set(preset, saved[preset]!)
  }
} catch {
  // Start empty.
}

function remember(preset: PresetName, entries: LeaderEntry[]) {
  cache.set(preset, entries)
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(cache)))
  } catch {
    // The in-memory copy still works.
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function fetchTop(preset: PresetName): Promise<LeaderEntry[]> {
  const response = await fetch(`/api/leaderboard?preset=${preset}`, { signal: AbortSignal.timeout(8_000) })
  const body = (await read(response)) as { entries: LeaderEntry[] }
  remember(preset, body.entries)
  return body.entries
}

/** Retries with backoff, since a cold or dropped request usually succeeds right after. */
async function fetchWithRetry(preset: PresetName): Promise<LeaderEntry[]> {
  let lastError: unknown
  for (const wait of [0, 600, 1500, 3000]) {
    if (wait) await sleep(wait)
    try {
      return await fetchTop(preset)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

export function cachedTop(preset: PresetName): LeaderEntry[] | undefined {
  return cache.get(preset)
}

/** Loads a board once, sharing an in-flight request between callers. */
export function loadTop(preset: PresetName): Promise<LeaderEntry[]> {
  const running = pending.get(preset)
  if (running) return running
  const request = fetchWithRetry(preset).finally(() => pending.delete(preset))
  pending.set(preset, request)
  return request
}

/** Warms every board, and the serverless function, as soon as the page opens. */
export function prefetchLeaderboards(): void {
  for (const preset of ['beginner', 'intermediate', 'expert'] as const) loadTop(preset).catch(() => {})
}

/** Opens a server-timed run. The server, not the page, decides the final time. */
export async function startRun(preset: PresetName): Promise<string> {
  return ((await post({ action: 'start', preset })) as { run: string }).run
}

/** `moves` is how many have been made, so the server can tell the game really stood still. */
export function pauseRun(run: string, moves: number): void {
  void post({ action: 'pause', run, moves }).catch(() => {})
}

/** What each undo adds to the clock. The server adds the same. */
export const UNDO_SECONDS = 20

export type Undo = {
  /** Every undo in this game so far, so a request that repeats is not counted twice. */
  undos: number
  /** The whole board was shown first, which takes the game off the leaderboard. */
  seen: boolean
  moves: number
}

/** Puts the server's clock back in step after a loss is taken back. */
export function undoRun(run: string, undo: () => Undo, onElapsed: (ms: number) => void): void {
  restartClock(() => ({ action: 'undo', run, ...undo() }), onElapsed)
}

/**
 * Retried, since the time away counts as playing until the server hears of the return.
 * Reports how long the server has timed the game for, in ms.
 */
export function resumeRun(run: string, moves: () => number, onElapsed?: (ms: number) => void): void {
  restartClock(() => ({ action: 'resume', run, moves: moves() }), onElapsed)
}

function restartClock(body: () => Record<string, unknown>, onElapsed?: (ms: number) => void): void {
  void (async () => {
    for (const wait of [0, 1000, 3000]) {
      if (wait) await sleep(wait)
      try {
        const { elapsed } = (await post(body())) as { elapsed?: number }
        if (typeof elapsed === 'number') onElapsed?.(elapsed)
        return
      } catch {
        // Try again.
      }
    }
  })()
}

/** The board and every move, so the server can replay the game. */
export type Proof = { mines: number[]; moves: number[]; undos: number }

type Finish = { seconds: number | null; qualifies: boolean; verified?: boolean }

export async function finishRun(run: string, seconds: number, proof: Proof | null): Promise<Finish> {
  return (await post({ action: 'finish', run, seconds, ...proof }, 8_000)) as Finish
}

/** The server answered, and the time is not in the top 10. */
export class NotTopError extends Error {
  /** The server's time for the game, when it gave one. */
  seconds: number | null

  /** Set when the moves did not add up, rather than the time being too slow. */
  unverified: boolean

  constructor(message: string, seconds: number | null = null, unverified = false) {
    super(message)
    this.seconds = seconds
    this.unverified = unverified
  }
}

/** A win the server accepted, with the time that will go on the board. */
export type ConfirmedWin = { run: string; seconds: number }

/**
 * Stops the server clock and resolves once the time is confirmed as a
 * top 10. Retrying is safe, since the server keeps the first finish it receives.
 */
export async function confirmWin(run: string, seconds: number, proof: Proof | null = null): Promise<ConfirmedWin> {
  let lastError: unknown
  for (const wait of [0, 600, 1500, 3000]) {
    if (wait) await sleep(wait)
    let result: Finish
    try {
      result = await finishRun(run, seconds, proof)
      if (result.qualifies) return { run, seconds: result.seconds! }
    } catch (error) {
      lastError = error
      continue
    }
    throw new NotTopError('Not a top 10 time', result.seconds, result.verified === false)
  }
  throw lastError
}

/** Whether a time would make the last board this device saw. */
export function looksTop(entries: LeaderEntry[] | undefined, seconds: number): boolean {
  return entries != null && (entries.length < 10 || seconds < entries[entries.length - 1]!.seconds)
}

/** The server-timed run of the game in progress, stored so a reload keeps the game ranked. */
export type OpenRun = {
  run: string | null
  /** The game can no longer be ranked. */
  undone: boolean
  undos: number
}

const RUN_KEY = 'minesweeper-zen.run'

export function saveOpenRun(open: OpenRun | null): void {
  try {
    if (open) localStorage.setItem(RUN_KEY, JSON.stringify(open))
    else localStorage.removeItem(RUN_KEY)
  } catch {
    // The run still works until the page is closed.
  }
}

export function loadOpenRun(): OpenRun | null {
  try {
    const open = JSON.parse(localStorage.getItem(RUN_KEY) ?? 'null') as OpenRun | null
    if (!open) return null
    return { run: typeof open.run === 'string' ? open.run : null, undone: open.undone === true, undos: Number.isInteger(open.undos) ? open.undos : 0 }
  } catch {
    return null
  }
}

/** A win waiting for a name. It is stored so a page reload does not lose it. */
export type Claim = { run: string; preset: PresetName; seconds: number; at: number }

const CLAIM_KEY = 'minesweeper-zen.claim'
/** The server takes a name for this long after the win. */
const CLAIM_MS = 10 * 60_000

export function saveClaim(claim: Claim | null): void {
  try {
    if (claim) localStorage.setItem(CLAIM_KEY, JSON.stringify(claim))
    else localStorage.removeItem(CLAIM_KEY)
  } catch {
    // The claim still works until the page is closed.
  }
}

export function loadClaim(now = Date.now()): Claim | null {
  try {
    const claim = JSON.parse(localStorage.getItem(CLAIM_KEY) ?? 'null') as Claim | null
    if (!claim || typeof claim.run !== 'string' || typeof claim.seconds !== 'number') return null
    if (!['beginner', 'intermediate', 'expert'].includes(claim.preset)) return null
    return now - claim.at < CLAIM_MS ? claim : null
  } catch {
    return null
  }
}

export async function submitScore(run: string, name: string): Promise<{ entries: LeaderEntry[]; placed: boolean; id?: string }> {
  return (await post({ action: 'submit', run, name })) as { entries: LeaderEntry[]; placed: boolean; id?: string }
}
