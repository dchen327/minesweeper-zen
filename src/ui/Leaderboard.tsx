import { useEffect, useState } from 'react'
import { PRESETS, type PresetName } from '../presets'
import { Dialog } from './Dialog'
import { fetchTop, type LeaderEntry } from './leaderboard'

const ORDER: PresetName[] = ['beginner', 'intermediate', 'expert']

export function LeaderboardList({ entries, highlightId }: { entries: LeaderEntry[]; highlightId?: string }) {
  if (entries.length === 0) return <p className="dialog-note">No scores yet. Be the first.</p>
  return (
    <ol className="leader-list">
      {entries.map((entry) => (
        <li key={entry.id} className={entry.id === highlightId ? 'me' : ''}>
          <span className="leader-name">{entry.name}</span>
          <span className="leader-time">{entry.seconds}s</span>
        </li>
      ))}
    </ol>
  )
}

export function LeaderboardDialog({ initial, onClose }: { initial: PresetName; onClose: () => void }) {
  const [preset, setPreset] = useState<PresetName>(initial)
  const [entries, setEntries] = useState<LeaderEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setEntries(null)
    setError(null)
    fetchTop(preset)
      .then((entries) => live && setEntries(entries))
      .catch((reason: Error) => live && setError(reason.message))
    return () => {
      live = false
    }
  }, [preset])

  return (
    <Dialog title="Leaderboard" onClose={onClose}>
      <div className="leader-tabs" role="group" aria-label="Difficulty">
        {ORDER.map((name) => (
          <button key={name} type="button" className="btn" aria-pressed={preset === name} onClick={() => setPreset(name)}>
            {PRESETS[name].label}
          </button>
        ))}
      </div>
      {error ? <p className="dialog-note warn">{error}</p> : entries == null ? <p className="dialog-note">Loading…</p> : <LeaderboardList entries={entries} />}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  )
}
