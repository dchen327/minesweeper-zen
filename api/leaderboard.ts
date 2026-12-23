/**
 * Global leaderboard, top 10 per difficulty, in Upstash Redis sorted sets
 * (score = seconds, lower is better). Vercel injects the Upstash REST credentials.
 *
 * Basic anti-cheat: the server, not the browser, times each game.
 *  - "start" opens a run on the server clock and returns a signed run id.
 *  - "pause" stops and restarts the server clock while the page is hidden,
 *    matching the in-game timer.
 *  - "finish" stops the clock. The page's own time counts only when it is within a
 *    few seconds of the server's, which covers a slow request and little else.
 *  - "submit" saves a name only for a finished run, only once, and only with
 *    the time settled at the finish. Editing the page can gain no more than that slack.
 */

declare const process: { env: Record<string, string | undefined> }

type Preset = 'beginner' | 'intermediate' | 'expert'

const PRESETS: Preset[] = ['beginner', 'intermediate', 'expert']
const TOP = 10
const MAX_SECONDS = 9999
const NAME_MAX = 12
/** Runs expire after a day. */
const RUN_TTL = 86_400
/** A win must be claimed within this long after the game ends. */
const SUBMIT_WINDOW_MS = 10 * 60_000

/** How far the server's time may run past the page's before the server's is used. */
const SLACK_SECONDS = 3

type Run = {
  preset: Preset
  startedAt: number
  pausedAt: number | null
  pausedMs: number
  finishedAt: number | null
  seconds: number | null
  submitted: boolean
  /** Set once the player takes back a loss; such games never reach the leaderboard. */
  undone?: boolean
}

type Entry = { id: string; name: string; seconds: number }

function credentials(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN
  return url && token ? { url, token } : null
}

async function redis(command: (string | number)[]): Promise<unknown> {
  const creds = credentials()
  if (!creds) throw new Error('Leaderboard storage is not configured')
  const response = await fetch(creds.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  })
  if (!response.ok) throw new Error(`Storage error ${response.status}`)
  const body = (await response.json()) as { result?: unknown; error?: string }
  if (body.error) throw new Error(body.error)
  return body.result
}

const boardKey = (preset: Preset) => `leaderboard:${preset}`
const runKey = (id: string) => `run:${id}`

async function hmac(id: string): Promise<string> {
  const secret = process.env.LEADERBOARD_SECRET ?? credentials()?.token ?? ''
  const keyData = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', keyData, new TextEncoder().encode(id))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
}

async function validRun(value: unknown): Promise<string | null> {
  if (typeof value !== 'string') return null
  const [id, sig] = value.split('.')
  if (!id || !sig || !/^[a-f0-9]{24}$/.test(id)) return null
  return (await hmac(id)) === sig ? id : null
}

async function loadRun(id: string): Promise<Run | null> {
  const raw = (await redis(['GET', runKey(id)])) as string | null
  return raw ? (JSON.parse(raw) as Run) : null
}

async function saveRun(id: string, run: Run): Promise<void> {
  await redis(['SET', runKey(id), JSON.stringify(run), 'EX', RUN_TTL])
}

/** A pause still open at the finish does not count: nobody wins on a hidden page. */
function elapsedSeconds(run: Run, now: number): number {
  return Math.max(1, Math.min(MAX_SECONDS, Math.floor((now - run.startedAt - run.pausedMs) / 1000)))
}

/** A finish that travels slowly should not cost the player the seconds it took. */
function settledSeconds(measured: number, claimed: unknown): number {
  if (typeof claimed !== 'number' || !Number.isInteger(claimed)) return measured
  if (claimed > MAX_SECONDS || measured - claimed > SLACK_SECONDS) return measured
  return Math.max(1, claimed)
}

async function top(preset: Preset): Promise<Entry[]> {
  const flat = (await redis(['ZRANGE', boardKey(preset), 0, TOP - 1, 'WITHSCORES'])) as string[]
  const entries: Entry[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const member = flat[i]!
    const split = member.indexOf(':')
    entries.push({ id: member.slice(0, split), name: member.slice(split + 1), seconds: Number(flat[i + 1]) })
  }
  return entries
}

function qualifies(entries: Entry[], seconds: number): boolean {
  return entries.length < TOP || seconds < entries[entries.length - 1]!.seconds
}

function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, NAME_MAX)
  return name.length > 0 ? name : null
}

type Req = { method?: string; query: Record<string, string | string[] | undefined>; body?: unknown }
type Res = { status: (code: number) => Res; json: (body: unknown) => void; setHeader: (name: string, value: string) => void }

export default async function handler(req: Req, res: Res) {
  try {
    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate')
      res.setHeader('Vercel-CDN-Cache-Control', 'max-age=10, stale-while-revalidate=50')
      const preset = String(req.query.preset ?? '') as Preset
      if (!PRESETS.includes(preset)) return res.status(400).json({ error: 'Unknown difficulty' })
      return res.status(200).json({ entries: await top(preset) })
    }

    if (req.method !== 'POST') {
      res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Allow', 'GET, POST')
      return res.status(405).json({ error: 'Method not allowed' })
    }

    res.setHeader('Cache-Control', 'no-store')
    const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as Record<string, unknown>
    const now = Date.now()

    if (body.action === 'start') {
      const preset = String(body.preset ?? '') as Preset
      if (!PRESETS.includes(preset)) return res.status(400).json({ error: 'Unknown difficulty' })
      const id = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')
      const run: Run = { preset, startedAt: now, pausedAt: null, pausedMs: 0, finishedAt: null, seconds: null, submitted: false }
      await saveRun(id, run)
      return res.status(200).json({ run: `${id}.${await hmac(id)}` })
    }

    const id = await validRun(body.run)
    if (!id) return res.status(400).json({ error: 'Unknown game' })
    const run = await loadRun(id)
    if (!run) return res.status(400).json({ error: 'Game expired' })

    if (body.action === 'pause') {
      if (run.finishedAt == null && run.pausedAt == null) {
        run.pausedAt = now
        await saveRun(id, run)
      }
      return res.status(200).json({ ok: true })
    }

    if (body.action === 'resume') {
      if (run.finishedAt == null && run.pausedAt != null) {
        run.pausedMs += now - run.pausedAt
        run.pausedAt = null
        await saveRun(id, run)
      }
      // The page corrects its timer with this, so the two never drift apart unseen.
      return res.status(200).json({ ok: true, elapsed: now - run.startedAt - run.pausedMs })
    }

    if (body.action === 'undo') {
      // One-way: a run marked undone can never qualify, whatever the page does later.
      if (!run.undone) {
        run.undone = true
        await saveRun(id, run)
      }
      return res.status(200).json({ ok: true })
    }

    if (body.action === 'finish') {
      if (run.undone) return res.status(200).json({ seconds: null, qualifies: false })
      if (run.finishedAt == null) {
        run.seconds = settledSeconds(elapsedSeconds(run, now), body.seconds)
        run.finishedAt = now
        await saveRun(id, run)
      }
      const entries = await top(run.preset)
      return res.status(200).json({ seconds: run.seconds, qualifies: !run.submitted && qualifies(entries, run.seconds!) })
    }

    if (body.action === 'submit') {
      const name = cleanName(body.name)
      if (!name) return res.status(400).json({ error: 'Enter a name' })
      if (run.undone) return res.status(400).json({ error: 'Games with undo cannot be saved' })
      if (run.finishedAt == null || run.seconds == null) return res.status(400).json({ error: 'Game not finished' })
      if (run.submitted) return res.status(400).json({ error: 'Score already saved' })
      if (now - run.finishedAt > SUBMIT_WINDOW_MS) return res.status(400).json({ error: 'Too late to save this score' })

      const before = await top(run.preset)
      if (!qualifies(before, run.seconds)) return res.status(200).json({ entries: before, placed: false })

      run.submitted = true
      await saveRun(id, run)
      await redis(['ZADD', boardKey(run.preset), run.seconds, `${id.slice(0, 8)}:${name}`])
      await redis(['ZREMRANGEBYRANK', boardKey(run.preset), TOP, -1])
      const entries = await top(run.preset)
      return res.status(200).json({ entries, placed: entries.some((entry) => entry.id === id.slice(0, 8)), id: id.slice(0, 8) })
    }

    return res.status(400).json({ error: 'Unknown action' })
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Leaderboard unavailable' })
  }
}
