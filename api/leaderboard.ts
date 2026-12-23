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
 *  - The finish carries the board and every move. The server replays them, and a game
 *    that does not add up, or was clicked faster than a person can, is never ranked.
 *  - Time away is only left out when no move was made during it, and only so often.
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

const SIZES: Record<Preset, { width: number; height: number; mines: number }> = {
  beginner: { width: 9, height: 9, mines: 10 },
  intermediate: { width: 16, height: 16, mines: 40 },
  expert: { width: 30, height: 16, mines: 99 },
}

/** Well under the fewest clicks seen on boards the game deals (1, 21 and 114). */
const FEWEST_CLICKS: Record<Preset, number> = { beginner: 1, intermediate: 12, expert: 70 }

/** Far beyond what anyone can keep up, plus some for a burst or a slow connection. */
const MOVES_PER_SECOND = 15
const MOVES_BURST = 15

/** How many times a game may leave time away off the clock. */
const MAX_PAUSES = 20

/** What each undo adds to the clock. Matches UNDO_SECONDS in the page. */
const UNDO_MS = 20_000

/** Pages opened before moves were sent stay ranked until then. */
const MOVES_REQUIRED_FROM = Date.parse('2026-12-26T12:00:00Z')

type Run = {
  preset: Preset
  startedAt: number
  pausedAt: number | null
  pausedMs: number
  finishedAt: number | null
  seconds: number | null
  submitted: boolean
  /** Moves made when the open pause began. */
  pausedMoves?: number | null
  pauses?: number
  /** Moves and time played at the last report, to check the pace since. */
  mark?: { moves: number; ms: number }
  /** Set when a report shows more moves than anyone could have made. */
  tooFast?: boolean
  /** Whether the finished game's moves added up. */
  verified?: boolean
  /** Set when a loss is taken back after seeing the board; such games are never ranked. */
  undone?: boolean
  /** Undos that cost time instead. */
  undos?: number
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
  return Math.max(1, Math.min(MAX_SECONDS, Math.floor(clockMs(run, now) / 1000)))
}

const playedMs = (run: Run, now: number) => now - run.startedAt - run.pausedMs

/** What the page's timer should show: the time played, plus the cost of each undo. */
const clockMs = (run: Run, now: number) => playedMs(run, now) + (run.undos ?? 0) * UNDO_MS

/** The page sends its total, so a repeated or lost request never miscounts. */
function noteUndos(run: Run, undos: number | null): void {
  if (undos != null) run.undos = Math.max(run.undos ?? 0, Math.min(MAX_SECONDS, undos))
}

/** Leaves the time away off the clock if no move was made during it. Otherwise it stays on. */
function endPause(run: Run, moves: number | null, now: number): void {
  if (run.pausedAt == null) return
  const same = moves === (run.pausedMoves ?? null) && (moves != null || run.startedAt < MOVES_REQUIRED_FROM)
  const pauses = run.pauses ?? 0
  if (same && pauses < MAX_PAUSES) {
    run.pausedMs += now - run.pausedAt
    run.pauses = pauses + 1
  }
  run.pausedAt = null
  run.pausedMoves = null
}

const count = (value: unknown): number | null => (Number.isInteger(value) && (value as number) >= 0 ? (value as number) : null)

/** Notes how many moves have been made so far, and whether that was humanly possible. */
function report(run: Run, moves: number, now: number): void {
  const last = run.mark ?? { moves: 0, ms: 0 }
  const ms = playedMs(run, now)
  if (moves < last.moves) return
  if (moves - last.moves > ((ms - last.ms) / 1000) * MOVES_PER_SECOND + MOVES_BURST) run.tooFast = true
  run.mark = { moves, ms }
}

function neighbors(width: number, height: number, index: number): number[] {
  const list: number[] = []
  const x = index % width
  const y = Math.floor(index / width)
  for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
    for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
      if (nx !== x || ny !== y) list.push(ny * width + nx)
    }
  }
  return list
}

/**
 * Replays a won game. A move is the index of an opened cell, or -1 - index for a chord.
 * Flags are left out: in a game that was won, a chord always opened every safe neighbor.
 */
function replayWins(preset: Preset, mineList: unknown, moves: unknown): boolean {
  const { width, height, mines: mineCount } = SIZES[preset]
  const total = width * height
  const cell = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < total
  if (!Array.isArray(mineList) || !Array.isArray(moves)) return false
  if (mineList.length !== mineCount || moves.length === 0 || moves.length > total * 2) return false
  if (!mineList.every(cell) || new Set(mineList).size !== mineCount) return false
  if (!moves.every((move) => cell(move) || (Number.isInteger(move) && cell(-1 - move)))) return false

  const mines = new Set<number>(mineList)
  const around = Array.from({ length: total }, (_, index) => neighbors(width, height, index))
  const counts = around.map((list) => list.filter((n) => mines.has(n)).length)

  const open = new Uint8Array(total)
  let opened = 0
  const reveal = (index: number) => {
    const stack = [index]
    while (stack.length) {
      const next = stack.pop()!
      if (open[next] || mines.has(next)) continue
      open[next] = 1
      opened++
      if (counts[next] === 0) stack.push(...around[next]!)
    }
  }

  // The game always deals a blank under the first click.
  if (moves[0] < 0 || mines.has(moves[0]) || counts[moves[0]] !== 0) return false
  for (const move of moves as number[]) {
    if (move >= 0) {
      if (mines.has(move)) return false
      reveal(move)
    } else {
      const index = -1 - move
      if (!open[index] || counts[index] === 0) return false
      for (const n of around[index]!) reveal(n)
    }
  }
  if (opened !== total - mineCount) return false

  // Clicks needed without chords: one for each blank area, and one for each number away from them.
  const seen = new Uint8Array(total)
  let clicks = 0
  for (let index = 0; index < total; index++) {
    if (mines.has(index) || counts[index] !== 0 || seen[index]) continue
    clicks++
    const stack = [index]
    while (stack.length) {
      const next = stack.pop()!
      if (seen[next]) continue
      seen[next] = 1
      if (counts[next] === 0) stack.push(...around[next]!)
    }
  }
  for (let index = 0; index < total; index++) if (!mines.has(index) && !seen[index]) clicks++
  return clicks >= FEWEST_CLICKS[preset]
}

function verify(run: Run, body: Record<string, unknown>, now: number): boolean {
  if (body.moves === undefined && run.startedAt < MOVES_REQUIRED_FROM) return true
  if (!replayWins(run.preset, body.mines, body.moves)) return false
  const moves = (body.moves as number[]).length
  if (moves < (run.mark?.moves ?? 0)) return false
  report(run, moves, now)
  return !run.tooFast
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
      const moves = count(body.moves)
      // A pause that is still open with moves made since was never a real one, or its
      // resume came first. Either way the clock has been running, so start over from here.
      if (run.finishedAt == null && (run.pausedAt == null || moves !== (run.pausedMoves ?? null))) {
        if (moves != null) report(run, moves, now)
        run.pausedAt = now
        run.pausedMoves = moves
        await saveRun(id, run)
      }
      return res.status(200).json({ ok: true })
    }

    if (body.action === 'resume') {
      if (run.finishedAt == null && run.pausedAt != null) {
        endPause(run, count(body.moves), now)
        await saveRun(id, run)
      }
      // The page corrects its timer with this, so the two never drift apart unseen.
      return res.status(200).json({ ok: true, elapsed: clockMs(run, now) })
    }

    if (body.action === 'undo') {
      const undos = count(body.undos)
      if (run.finishedAt == null) {
        // One-way: an undo after seeing the whole board can never qualify. Pages opened
        // before undo cost time send no count, and already say the game is not ranked.
        if (undos == null || body.seen === true) run.undone = true
        noteUndos(run, undos)
        endPause(run, count(body.moves), now)
        await saveRun(id, run)
      }
      return res.status(200).json({ ok: true, elapsed: clockMs(run, now) })
    }

    if (body.action === 'finish') {
      if (run.undone) return res.status(200).json({ seconds: null, qualifies: false })
      if (run.finishedAt == null) {
        noteUndos(run, count(body.undos))
        run.seconds = settledSeconds(elapsedSeconds(run, now), body.seconds)
        run.verified = verify(run, body, now)
        run.finishedAt = now
        await saveRun(id, run)
      }
      if (run.verified === false) return res.status(200).json({ seconds: run.seconds, qualifies: false, verified: false })
      const entries = await top(run.preset)
      return res.status(200).json({ seconds: run.seconds, qualifies: !run.submitted && qualifies(entries, run.seconds!) })
    }

    if (body.action === 'submit') {
      const name = cleanName(body.name)
      if (!name) return res.status(400).json({ error: 'Enter a name' })
      if (run.undone) return res.status(400).json({ error: 'This game used undo and cannot be saved' })
      if (run.finishedAt == null || run.seconds == null) return res.status(400).json({ error: 'Game not finished' })
      if (run.verified === false) return res.status(400).json({ error: 'This game could not be checked' })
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
