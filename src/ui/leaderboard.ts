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

export async function fetchTop(preset: PresetName): Promise<LeaderEntry[]> {
  // Give up rather than spin forever on a stalled request.
  let response: Response
  try {
    response = await fetch(`/api/leaderboard?preset=${preset}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new Error('Leaderboard unavailable')
  }
  const body = (await read(response)) as { entries: LeaderEntry[] }
  cache.set(preset, body.entries)
  return body.entries
}

const cache = new Map<PresetName, LeaderEntry[]>()
const pending = new Map<PresetName, Promise<LeaderEntry[]>>()

export function cachedTop(preset: PresetName): LeaderEntry[] | undefined {
  return cache.get(preset)
}

/** Loads a board once, sharing an in-flight request between callers. */
export function loadTop(preset: PresetName): Promise<LeaderEntry[]> {
  const running = pending.get(preset)
  if (running) return running
  const request = fetchTop(preset).finally(() => pending.delete(preset))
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

export function resumeRun(run: string): void {
  void post({ action: 'resume', run }).catch(() => {})
}

export async function finishRun(run: string): Promise<{ seconds: number; qualifies: boolean }> {
  return (await post({ action: 'finish', run })) as { seconds: number; qualifies: boolean }
}

export async function submitScore(run: string, name: string): Promise<{ entries: LeaderEntry[]; placed: boolean; id?: string }> {
  return (await post({ action: 'submit', run, name })) as { entries: LeaderEntry[]; placed: boolean; id?: string }
}
