import { useEffect, useState } from 'react'
import { PRESETS, type PresetName } from '../presets'
import type { BestLists } from '../storage'
import { Dialog } from './Dialog'
import { cachedTop, loadTop, type LeaderEntry } from './leaderboard'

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

export function LeaderboardDialog({ initial, scores, onClose }: { initial: PresetName; scores: BestLists; onClose: () => void }) {
  const [preset, setPreset] = useState<PresetName>(initial)
  const [entries, setEntries] = useState<LeaderEntry[] | null>(cachedTop(preset) ?? null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setEntries(cachedTop(preset) ?? null)
    setError(null)
    loadTop(preset)
      .then((entries) => live && setEntries(entries))
      .catch((reason: Error) => {
        if (live && cachedTop(preset) == null) setError(reason.message)
      })
    return () => {
      live = false
    }
  }, [preset])

  function pick(name: PresetName) {
    setPreset(name)
  }

  return (
    <Dialog title="Leaderboard" onClose={onClose}>
      <div className="leader-tabs" role="group" aria-label="Difficulty">
        {ORDER.map((name) => (
          <button key={name} type="button" className="btn" aria-pressed={preset === name} onClick={() => pick(name)}>
            {PRESETS[name].label}
          </button>
        ))}
      </div>
      <div className="leader-columns">
        <div>
          <p className="leader-you">You</p>
          {scores[preset].length === 0 ? (
            <p className="dialog-note">No wins yet.</p>
          ) : (
            <ol className="leader-list">
              {scores[preset].map((seconds, index) => (
                <li key={index}>
                  <span className="leader-time">{seconds}s</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div>
          <p className="leader-you">Global</p>
          {error ? <p className="dialog-note warn">{error}</p> : entries == null ? <p className="dialog-note">Loading…</p> : <LeaderboardList entries={entries} />}
        </div>
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  )
}
