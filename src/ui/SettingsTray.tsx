import { useState, type ReactNode } from 'react'
import type { Practice } from '../engine/focus'
import { PRESETS, type PresetName } from '../presets'
import { ZOOM_MIN, sizeFromPercent, zoomPercent } from '../storage'
import { THEMES, type Mode, type ThemeChoice } from '../themes/themes'
import { Dialog } from './Dialog'

const MODES: Record<Mode, string> = { light: 'Light', dark: 'Dark' }

export type TrainingChoice = 'off' | Practice

const TRAINING: Record<TrainingChoice, string> = {
  off: 'Off',
  mixed: 'Mixed',
  endgame: 'Endgame',
  tangles: 'Tangles',
  counting: 'Counting',
}

const ABOUT: Record<Practice, string> = {
  mixed: 'A whole board, from near the start, with lots of hard decisions. The best all-round practice.',
  endgame: 'Just the last part of a board. Good for a quick puzzle.',
  tangles: 'Only the trickiest spots, where you need three or more numbers together.',
  counting: 'Only spots where you need the number of mines left, shown at the top left.',
}

const ORDER: PresetName[] = ['beginner', 'intermediate', 'expert']

type Props = {
  preset: PresetName
  zoom: number
  /** The largest size that fits the window. */
  zoomLimit: number
  training: TrainingChoice
  sound: boolean
  marks: boolean
  /** Plays the easy moves, in training only. */
  autocomplete: boolean
  theme: ThemeChoice
  onPreset: (name: PresetName) => void
  onZoom: (zoom: number) => void
  onTraining: (choice: TrainingChoice) => void
  onSound: () => void
  onMarks: () => void
  onAutocomplete: () => void
  onTheme: (theme: ThemeChoice) => void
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
  autocomplete,
  theme,
  onPreset,
  onZoom,
  onTraining,
  onSound,
  onMarks,
  onAutocomplete,
  onTheme,
  onLeaderboard,
  onClose,
}: Props) {
  /** Once the size changes, the backdrop clears so the board can be seen. */
  const [sizing, setSizing] = useState(false)
  const [about, setAbout] = useState(false)
  const percent = zoomPercent(zoom)

  function resize(next: number) {
    setSizing(true)
    onZoom(Math.min(zoomLimit, sizeFromPercent(next)))
  }

  if (about) {
    return (
      <Dialog title="Training types" onClose={onClose} className="for-settings">
        <dl className="about">
          {(Object.keys(ABOUT) as Practice[]).map((kind) => (
            <div key={kind}>
              <dt>{TRAINING[kind]}</dt>
              <dd>{ABOUT[kind]}</dd>
            </div>
          ))}
          <div>
            <dt>Autocomplete</dt>
            <dd>Plays the easy moves for you, so you only stop at the decisions above. While training, you can turn it off in Options to play every move yourself.</dd>
          </div>
        </dl>
        <div className="dialog-actions">
          <button type="button" className="btn" autoFocus onClick={() => setAbout(false)}>
            Back
          </button>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog title="Settings" onClose={onClose} className={sizing ? 'for-settings sizing' : 'for-settings'}>
      <div className="settings">
        <Row label="Level">
          {ORDER.map((name) => (
            <Choice key={name} on={preset === name} onClick={() => onPreset(name)}>
              {PRESETS[name].label}
            </Choice>
          ))}
        </Row>
        <Row label="Training" className="training" onInfo={() => setAbout(true)}>
          {(Object.keys(TRAINING) as TrainingChoice[]).map((choice) => (
            <Choice key={choice} on={training === choice} onClick={() => onTraining(choice)}>
              {TRAINING[choice]}
            </Choice>
          ))}
        </Row>
        <Row label="Options">
          <Choice on={sound} onClick={onSound}>
            Sound
          </Choice>
          <Choice on={marks} onClick={onMarks}>
            Marks (?)
          </Choice>
          {training !== 'off' && (
            <Choice on={autocomplete} onClick={onAutocomplete}>
              Autocomplete
            </Choice>
          )}
        </Row>
        <Row label="Mode">
          {(Object.keys(MODES) as Mode[]).map((mode) => (
            <Choice key={mode} on={theme.mode === mode} onClick={() => onTheme({ ...theme, mode })}>
              {MODES[mode]}
            </Choice>
          ))}
        </Row>
        <Row label="Theme" className="themes">
          {Object.entries(THEMES[theme.mode]).map(([id, name]) => (
            <button
              key={id}
              type="button"
              className="swatch"
              aria-pressed={theme[theme.mode] === id}
              onClick={() => onTheme({ ...theme, [theme.mode]: id })}
            >
              {/* Carries the theme's own colors: an unopened cell beside an opened one. */}
              <span className="swatch-art" data-theme={id} aria-hidden>
                <span />
                <span>1</span>
              </span>
              {name}
            </button>
          ))}
        </Row>
        <Row label="Zoom" className="zoom">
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
          <span className="zoom-tip">Or pinch, or Ctrl + scroll</span>
        </Row>
      </div>
      <div className="dialog-actions settings-actions">
        <button type="button" className="btn" onClick={onLeaderboard}>
          Leaderboard
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  )
}

type RowProps = { label: string; className?: string; onInfo?: () => void; children: ReactNode }

function Row({ label, className, onInfo, children }: RowProps) {
  return (
    <div className={className ? `settings-row ${className}` : 'settings-row'} role="group" aria-label={label}>
      <div className="settings-label">
        <span aria-hidden>{label}</span>
        {onInfo && (
          <button type="button" className="info" aria-label={`About ${label.toLowerCase()}`} onClick={onInfo}>
            i
          </button>
        )}
      </div>
      <div className="settings-choices">{children}</div>
    </div>
  )
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="btn" aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  )
}
