import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Board } from '../engine/board'
import type { Hint, HintStep } from '../engine/hint'

/** What the explanation says about a cell so far. */
export type Trial = 'mine' | 'safe' | 'share' | 'answer'

/** The marks on the board once the last of `steps` is reached. */
export function trialsOf(steps: HintStep[]): Map<number, Trial> {
  const trials = new Map<number, Trial>()
  const last = steps[steps.length - 1]
  // By then the supposed mine is disproved, so only the answer is left to show.
  const shown = last?.kind === 'answer' && steps[0]!.kind !== 'overlap' ? [last] : steps
  for (const { kind, cells, need, free } of shown) {
    const share = kind === 'count' || (kind === 'overlap' && need < free)
    const trial = kind === 'answer' || kind === 'safe' ? kind : share ? 'share' : 'mine'
    for (const cell of cells) trials.set(cell, trial)
  }
  return trials
}

const mines = (count: number) => `${count} more ${count === 1 ? 'mine' : 'mines'}`
const tiles = (count: number) => (count === 0 ? 'no tiles' : count === 1 ? 'only 1 tile' : `only ${count} tiles`)

export function introText(hint: Hint): string {
  if (hint.numbers.length === 0) return 'The mine counter gives you a safe tile. Press hint again to see how.'
  const one = hint.numbers.length === 1
  const who = `${one ? 'This number' : 'These numbers'}${hint.mineCount ? ' and the mine counter' : ''}`
  return `${who} ${one && !hint.mineCount ? 'gives' : 'give'} you a safe tile. Press hint again to see how.`
}

export function stepText(board: Board, steps: HintStep[]): string {
  const step = steps[steps.length - 1]!
  const { kind, at, need, free, cells } = step
  const name = at == null ? 'The board' : `This ${board.counts[at]}`
  const many = cells.length > 1
  if (kind === 'known') return many ? 'These tiles have to be mines already.' : 'This tile has to be a mine already.'
  if (kind === 'count') {
    if (need === 0) return 'Every mine is accounted for.'
    const left = need === 1 ? 'Only 1 mine is left' : `Only ${need} mines are left`
    return step.numbers!.length === 1 ? `${left}, and this number needs ${need === 1 ? 'it' : 'them all'}.` : `${left}, and these numbers need them all.`
  }
  if (kind === 'overlap') {
    if (need === free) return `${name} needs ${mines(need)} with ${tiles(free)} left, so ${many ? 'these are mines' : 'this is a mine'}.`
    const outside = free - cells.length
    if (outside === 0) return `${name} needs ${mines(need)}, and ${need === 1 ? 'it has' : 'they have'} to be in these ${cells.length} tiles.`
    return `${name} needs ${mines(need)}. Only ${outside} can go elsewhere, so ${many ? `these ${cells.length} tiles hold` : 'this tile holds'} at least ${need - outside}.`
  }
  if (kind === 'suppose') return 'What if this were a mine?'
  if (kind === 'safe') {
    if (at == null) return 'That would be the last mine, so every other tile would be safe.'
    return `${name} would have all its mines, so ${many ? 'these tiles' : 'this tile'} would be safe.`
  }
  if (kind === 'mine') return `${name} would need ${mines(need)} with ${tiles(free)} left, so ${many ? 'these would be mines' : 'this would be a mine'}.`
  if (kind === 'broken') {
    if (need < 0) return `${name} would have too many mines. That's impossible!`
    return `${name} would need ${mines(need)} with ${tiles(free)} left. That's impossible!`
  }
  if (kind === 'stuck') return "However you go on from here, the yellow numbers can't all be right."
  if (at != null) {
    const safe = many ? 'these tiles are safe' : board.flagged[cells[0]!] ? 'this flag is wrong' : 'this tile is safe'
    return steps.length > 1 ? `That gives this ${board.counts[at]} all its mines, so ${safe}.` : `${name} already has all its mines, so ${safe}.`
  }
  if (steps[steps.length - 2]?.kind === 'count') return many ? 'So these tiles are safe.' : 'So this tile is safe.'
  return board.flagged[cells[0]!] ? "So it can't be a mine: this flag is wrong." : "So it can't be a mine: this tile is safe."
}

type Props = { text: string; progress: string; gridRef: RefObject<HTMLDivElement | null> }

/** Sits below or above the game when there is room, and otherwise over the end of the board that matters less. */
export function HintNote({ text, progress, gridRef }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState<number | null>(null)

  useLayoutEffect(() => {
    const place = () => {
      const note = ref.current
      const field = gridRef.current?.closest('.field')
      const panel = gridRef.current?.closest('.panel')?.getBoundingClientRect()
      if (!note || !field || !panel) return
      const height = note.offsetHeight
      const gap = 6
      const view = field.getBoundingClientRect()
      if (window.innerHeight - panel.bottom >= height + gap * 2) return setTop(panel.bottom + gap)
      if (panel.top >= height + gap * 2) return setTop(panel.top - gap - height)
      const box = note.getBoundingClientRect()
      const low = Math.min(view.bottom, window.innerHeight) - gap - height
      const high = view.top + gap
      const hides = (from: number) =>
        [...field.querySelectorAll('.cell.pattern, .cell.trial')].filter((cell) => {
          const at = cell.getBoundingClientRect()
          return at.bottom > from && at.top < from + height && at.right > box.left && at.left < box.right
        }).length
      setTop(hides(high) < hides(low) ? high : low)
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [text, progress, gridRef])

  return (
    <div ref={ref} className="hint-note" role="status" style={{ top: top ?? 0, visibility: top == null ? 'hidden' : undefined }}>
      {text}
      {progress && <span className="hint-progress">{progress}</span>}
    </div>
  )
}
