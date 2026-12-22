import type { PresetName } from '../presets'

export type LeaderEntry = { id: string; name: string; seconds: number }

export const NAME_MAX = 12

async function read(response: Response) {
  const body = (await response.json()) as { error?: string }
  if (!response.ok) throw new Error('Leaderboard unavailable')
  return body
}

async function post(body: Record<string, unknown>) {
  return read(
    await fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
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

export function pauseRun(run: string): void {
  void post({ action: 'pause', run }).catch(() => {})
}

/** Tells the server this game used undo, so it can never be submitted. */
export function undoRun(run: string): Promise<void> {
  return post({ action: 'undo', run }).then(() => {})
}

export function resumeRun(run: string): void {
  void post({ action: 'resume', run }).catch(() => {})
}

export async function finishRun(run: string): Promise<{ seconds: number; qualifies: boolean }> {
  return (await post({ action: 'finish', run })) as { seconds: number; qualifies: boolean }
}

export async function submitScore(run: string, name: string): Promise<{ entries: LeaderEntry[]; placed: boolean; id?: string }> {
  return (await post({ action: 'submit', run, name })) as { entries: LeaderEntry[]; placed: boolean; id?: string }
}
