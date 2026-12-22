import { useEffect, useState } from 'react'
import { PRESETS, type PresetName } from '../presets'
import { Dialog } from './Dialog'
import { LeaderboardList } from './Leaderboard'
import { NAME_MAX, submitScore, type LeaderEntry } from './leaderboard'

type Props = {
  preset: PresetName
  seconds: number
  /** Resolves with the server run once the win is confirmed as a top-10 time. */
  run: Promise<string>
  onClose: () => void
  /** Called once the score is saved, so the offer to add it can go away. */
  onSaved: () => void
}

const NAME_KEY = 'minesweeper-zen.name'

export function TopScoreDialog({ preset, seconds, run, onClose, onSaved }: Props) {
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(NAME_KEY) ?? ''
    } catch {
      return ''
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<LeaderEntry[] | null>(null)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    let live = true
    run.then(() => live && setChecking(false)).catch(() => {})
    return () => {
      live = false
    }
  }, [run])
  const [myId, setMyId] = useState<string | undefined>()

  async function submit() {
    const trimmed = name.trim()
    if (!trimmed) return
    setBusy(true)
    setError(null)
    try {
      const response = await submitScore(await run, trimmed)
      try {
        localStorage.setItem(NAME_KEY, trimmed)
      } catch {
        // The name just won't be remembered.
      }
      setMyId(response.id)
      setResult(response.entries)
      onSaved()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title={result ? 'Leaderboard' : 'Top 10!'} onClose={onClose}>
      {result ? (
        <>
          <LeaderboardList entries={result} highlightId={myId} />
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <p className="dialog-note">
            {seconds}s on {PRESETS[preset].label} makes the global top 10. Enter your name:
          </p>
          <input
            className="leader-name-input"
            value={name}
            maxLength={NAME_MAX}
            autoFocus
            aria-label="Your name"
            onChange={(event) => setName(event.target.value)}
          />
          {error && <p className="dialog-note warn">{error}</p>}
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onClose}>
              Skip
            </button>
            <button type="submit" className="btn" disabled={busy || checking || !name.trim()}>
              {busy ? 'Saving…' : checking ? 'Checking…' : 'Save'}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  )
}
