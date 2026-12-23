import { useEffect, useState } from 'react'
import { PRESETS, type PresetName } from '../presets'
import { Dialog } from './Dialog'
import { LeaderboardList } from './Leaderboard'
import { NAME_MAX, NotTopError, submitScore, type ConfirmedWin, type LeaderEntry } from './leaderboard'

type Props = {
  preset: PresetName
  seconds: number
  /** Resolves with the server run once the win is confirmed as a top-10 time. */
  run: Promise<ConfirmedWin>
  onClose: () => void
  /** Asks the server again after it could not be reached. */
  onRetry: () => void
  /** Called once the score is saved, so the offer to add it can go away. */
  onSaved: () => void
}

const NAME_KEY = 'minesweeper-zen.name'

export function TopScoreDialog({ preset, seconds, run, onClose, onRetry, onSaved }: Props) {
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
  const [check, setCheck] = useState<'checking' | 'ok' | 'missed' | 'offline'>('checking')
  /** What the board will show, once the server has said so. */
  const [ranked, setRanked] = useState(seconds)
  const checking = check === 'checking'

  useEffect(() => {
    let live = true
    setCheck('checking')
    run.then(
      (win) => {
        if (!live) return
        setRanked(win.seconds)
        setCheck('ok')
      },
      (reason) => live && setCheck(reason instanceof NotTopError ? 'missed' : 'offline'),
    )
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
      const response = await submitScore((await run).run, trimmed)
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

  if (check === 'missed') {
    return (
      <Dialog title="So close" onClose={onClose}>
        <p className="dialog-note">By the server's clock, this game just missed the global top 10.</p>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </Dialog>
    )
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
            {ranked}s on {PRESETS[preset].label} makes the global top 10. Enter your name:
          </p>
          <input
            className="leader-name-input"
            value={name}
            maxLength={NAME_MAX}
            autoFocus
            aria-label="Your name"
            onChange={(event) => setName(event.target.value)}
          />
          {check === 'offline' && <p className="dialog-note warn">Couldn’t reach the leaderboard.</p>}
          {error && <p className="dialog-note warn">{error}</p>}
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onClose}>
              Skip
            </button>
            {check === 'offline' ? (
              <button type="button" className="btn" onClick={onRetry}>
                Try again
              </button>
            ) : (
              <button type="submit" className="btn" disabled={busy || checking || !name.trim()}>
                {busy ? 'Saving…' : checking ? 'Checking…' : 'Save'}
              </button>
            )}
          </div>
        </form>
      )}
    </Dialog>
  )
}
