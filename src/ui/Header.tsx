import { useEffect, useState } from 'react'
import { Counter } from './Counter'
import { Face, type Mood } from './Face'

type Props = {
  minesLeft: number
  mood: Mood
  startedAt: number | null
  endedAt: number | null
  running: boolean
  onNewGame: () => void
  onFacePress: (pressed: boolean) => void
}

export function Header({ minesLeft, mood, startedAt, endedAt, running, onNewGame, onFacePress }: Props) {
  return (
    <div className="header well">
      <Counter value={minesLeft} label="Mines left" />
      <Face mood={mood} onClick={onNewGame} onPressChange={onFacePress} />
      <Timer startedAt={startedAt} endedAt={endedAt} running={running} />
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
