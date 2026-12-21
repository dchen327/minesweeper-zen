import type { PresetName } from '../presets'

export type LeaderEntry = { id: string; name: string; seconds: number }

export const NAME_MAX = 12

async function read(response: Response) {
  const body = (await response.json()) as { error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Leaderboard unavailable')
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
  const body = (await read(await fetch(`/api/leaderboard?preset=${preset}`, { cache: 'no-store' }))) as { entries: LeaderEntry[] }
  return body.entries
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
