import { useState } from 'react'
import { PRESETS, type PresetName } from '../presets'
import { ZOOM_MIN, sizeFromPercent, zoomPercent } from '../storage'
import { Dialog } from './Dialog'

const ORDER: PresetName[] = ['beginner', 'intermediate', 'expert']

type Props = {
  preset: PresetName
  zoom: number
  /** The largest size that fits the window. */
  zoomLimit: number
  training: boolean
  sound: boolean
  marks: boolean
  onPreset: (name: PresetName) => void
  onZoom: (zoom: number) => void
  onTraining: () => void
  onSound: () => void
  onMarks: () => void
  onLeaderboard: () => void
  onClose: () => void
}

export function SettingsTray({
  preset,
  zoom,
  zoomLimit,
  training,
  sound,
  marks,
  onPreset,
  onZoom,
  onTraining,
  onSound,
  onMarks,
  onLeaderboard,
  onClose,
}: Props) {
  /** Once the size changes, the backdrop clears so the board can be seen. */
  const [sizing, setSizing] = useState(false)
  const percent = zoomPercent(zoom)

  function resize(next: number) {
    setSizing(true)
    onZoom(Math.min(zoomLimit, sizeFromPercent(next)))
  }

  return (
    <Dialog title="Settings" onClose={onClose} className={sizing ? 'sizing' : undefined}>
      <div className="settings">
        <div className="settings-levels" role="group" aria-label="Level">
          {ORDER.map((name) => (
            <button
              key={name}
              type="button"
              className="btn"
              aria-pressed={preset === name}
              onClick={() => onPreset(name)}
            >
              {PRESETS[name].label}
            </button>
          ))}
          <button type="button" className="btn" aria-pressed={training} onClick={onTraining}>
            Training
          </button>
          <button type="button" className="btn" aria-pressed={sound} onClick={onSound}>
            Sound
          </button>
          <button type="button" className="btn" aria-pressed={marks} onClick={onMarks}>
            Marks (?)
          </button>
          <button type="button" className="btn" onClick={onLeaderboard}>
            Leaderboard
          </button>
        </div>
        <div className="zoom" role="group" aria-label="Zoom">
          <span>Zoom</span>
          <button
            type="button"
            className="btn"
            aria-label="Zoom out"
            disabled={zoom <= ZOOM_MIN}
            onClick={() => resize(Math.ceil(percent / 10 - 1) * 10)}
          >
            −
          </button>
          <span className="zoom-value">{percent}%</span>
          <button
            type="button"
            className="btn"
            aria-label="Zoom in"
            disabled={zoom >= zoomLimit}
            onClick={() => resize(Math.floor(percent / 10 + 1) * 10)}
          >
            +
          </button>
          <span className="zoom-tip">or pinch, or Ctrl + scroll</span>
        </div>
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  )
}
