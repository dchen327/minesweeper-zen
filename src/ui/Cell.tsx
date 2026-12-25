import { memo } from 'react'
import type { Trial } from './HintNote'
import { FlagIcon, MineIcon } from './icons'

type Props = {
  index: number
  revealed: boolean
  flagged: boolean
  marked: boolean
  pressed: boolean
  count: number
  mine: boolean
  exploded: boolean
  wrong: boolean
  lost: boolean
  pattern: boolean
  /** Nothing is left to decide around it. */
  finished: boolean
  /** Settled for the player just now. */
  auto: boolean
  /** What the hint's explanation says about it. */
  trial: Trial | undefined
  /** The number the explanation is at. */
  current: boolean
}

const TRIAL_LABEL: Record<Trial, string> = { mine: 'Supposed mine', safe: 'Would be safe', share: 'Hidden, highlighted', answer: 'Safe' }

function label(props: Props): string {
  if (props.trial) return TRIAL_LABEL[props.trial]
  if (props.exploded || (props.lost && props.mine && !props.flagged)) return 'Mine'
  if (props.wrong) return 'Wrong flag'
  if (props.flagged) return 'Flag'
  if (props.marked && !props.revealed && !props.lost) return 'Question mark'
  if (props.revealed) {
    const name = props.count === 0 ? 'Empty' : String(props.count)
    return props.pattern ? `${name}, highlighted` : name
  }
  return 'Hidden'
}

export const Cell = memo(function Cell(props: Props) {
  const { index, revealed, flagged, pressed, count, exploded, wrong, pattern, trial } = props
  const showFlag = flagged && !wrong
  const showMine = exploded || wrong || (props.lost && props.mine && !flagged)
  const showMark = props.marked && !revealed && !flagged && !showMine
  const open = revealed
  const down = pressed && !open && !flagged
  const className = [
    'cell',
    open ? 'open' : '',
    down ? 'down' : '',
    exploded ? 'exploded' : '',
    open && count > 0 ? `n${count}` : '',
    pattern ? 'pattern' : '',
    props.finished && !pattern && !trial && !showMine ? 'finished' : '',
    props.auto ? 'auto' : '',
    props.current ? 'current' : '',
    trial ? `trial ${trial}` : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={className} data-i={index} role="gridcell" aria-label={label(props)}>
      <label className="cell-hit" htmlFor="ios-flag-switch" aria-hidden="true" />
      {trial === 'mine' ? <MineIcon /> : trial === 'safe' || trial === 'answer' ? <span className="tick">✓</span> : showMine ? <MineIcon crossed={wrong} /> : showFlag ? <FlagIcon /> : showMark ? <span className="mark">?</span> : open && count > 0 ? <span className="count">{count}</span> : null}
    </div>
  )
})
