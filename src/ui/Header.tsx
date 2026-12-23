import { useEffect, useState } from 'react'
import { MAX_SECONDS } from '../storage'
import { Counter } from './Counter'
import { Face, type Mood } from './Face'
import { FitIcon, GearIcon, LightbulbIcon } from './icons'

type Props = {
  minesLeft: number
  mood: Mood
  startedAt: number | null
  endedAt: number | null
  running: boolean
  settingsOpen: boolean
  onNewGame: () => void
  onFacePress: (pressed: boolean) => void
  onToggleSettings: () => void
  fit: boolean
  onFit: () => void
  canHint: boolean
  onHint: () => void
  hintMines: boolean
  training: boolean
}

export function Header({
  minesLeft,
  mood,
  startedAt,
  endedAt,
  running,
  settingsOpen,
  onNewGame,
  onFacePress,
  onToggleSettings,
  fit,
  onFit,
  canHint,
  onHint,
  hintMines,
  training,
}: Props) {
  return (
    <div className="header well">
      <div className={`header-side${training ? '' : ' balanced'}`}>
        <Counter value={minesLeft} label="Mines left" highlighted={hintMines} />
        {/* Invisible copy of the timer keeps both sides the same width, so the face stays centered past 999. */}
        {!training && (
          <div className="header-balance" aria-hidden>
            <Timer startedAt={startedAt} endedAt={endedAt} running={running} />
          </div>
        )}
      </div>
      <div className="header-center">
        <button
          type="button"
          className="fit"
          aria-label="Fit board to window"
          aria-pressed={fit}
          title="Fit board to window"
          onClick={onFit}
        >
          <FitIcon />
        </button>
        <button
          type="button"
          className="gear"
          aria-label="Settings"
          aria-expanded={settingsOpen}
          title="Settings"
          onClick={onToggleSettings}
        >
          <GearIcon />
        </button>
        <Face mood={mood} onClick={onNewGame} onPressChange={onFacePress} />
        <button type="button" className="hint" aria-label="Hint" title="Hint" disabled={!canHint} onClick={onHint}>
          <LightbulbIcon />
        </button>
        {/* As wide as the fit button, so the face stays centered. */}
        <span className="fit-balance" aria-hidden />
      </div>
      {training ? <Counter label="Training" value={999} /> : <Timer startedAt={startedAt} endedAt={endedAt} running={running} />}
    </div>
  )
}

function Timer({
  startedAt,
  endedAt,
  running,
}: {
  startedAt: number | null
  endedAt: number | null
  running: boolean
}) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(id)
  }, [running])

  const end = endedAt ?? (running ? now : (startedAt ?? 0))
  // `now` lags a fresh start by up to one tick, which would read as negative.
  const seconds = startedAt == null ? 0 : Math.max(0, Math.min(MAX_SECONDS, Math.floor((end - startedAt) / 1000)))
  return <Counter value={seconds} label="Elapsed seconds" max={MAX_SECONDS} />
}
