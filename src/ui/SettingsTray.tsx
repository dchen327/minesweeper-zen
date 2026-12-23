import { PRESETS, type PresetName } from '../presets'
import { ZOOM_MAX, ZOOM_MIN } from '../storage'

const ORDER: PresetName[] = ['beginner', 'intermediate', 'expert']

type Props = {
  preset: PresetName
  zoom: number
  training: boolean
  sound: boolean
  marks: boolean
  onPreset: (name: PresetName) => void
  onZoom: (zoom: number) => void
  onTraining: () => void
  onSound: () => void
  onMarks: () => void
  onLeaderboard: () => void
}

export function SettingsTray({
  preset,
  zoom,
  training,
  sound,
  marks,
  onPreset,
  onZoom,
  onTraining,
  onSound,
  onMarks,
  onLeaderboard,
}: Props) {
  return (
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
      <label className="zoom">
        Zoom
        <input
          type="range"
          min={ZOOM_MIN}
          max={ZOOM_MAX}
          step={2}
          value={zoom}
          aria-label="Zoom"
          onChange={(event) => onZoom(Number(event.target.value))}
        />
        <span>{Math.round(zoom)}px</span>
      </label>
    </div>
  )
}
