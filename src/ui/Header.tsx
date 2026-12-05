import { useEffect, useState } from 'react'
import { Counter } from './Counter'
import { Face, type Mood } from './Face'
import { GearIcon } from './icons'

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
}: Props) {
  return (
    <div className="header well">
      <Counter value={minesLeft} label="Mines left" />
      <Face mood={mood} onClick={onNewGame} onPressChange={onFacePress} />
      <div className="header-right">
        <Timer startedAt={startedAt} endedAt={endedAt} running={running} />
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
      </div>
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
  const seconds = startedAt == null ? 0 : Math.min(999, Math.floor((end - startedAt) / 1000))
  return <Counter value={seconds} label="Elapsed seconds" />
}
