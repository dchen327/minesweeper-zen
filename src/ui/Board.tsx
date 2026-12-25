import type { MouseEvent, Ref } from 'react'
import type { Board as BoardState } from '../engine/board'
import { Cell } from './Cell'
import type { Trial } from './HintNote'

type Props = {
  width: number
  height: number
  board: BoardState | null
  pressed: ReadonlySet<number>
  waiting: boolean
  onMouseDown: (event: MouseEvent) => void
  onMouseUp: (event: MouseEvent) => void
  onMouseOver: (event: MouseEvent) => void
  onMouseLeave: () => void
  gridRef: Ref<HTMLDivElement>
  solved: boolean
  onNext: () => void
  pattern: ReadonlySet<number>
  finished: Uint8Array | null
  auto: ReadonlySet<number> | null
  trials: ReadonlyMap<number, Trial>
  current: number | null
  undo: boolean
  /** Whether the clock is running, which training has none of. */
  timed: boolean
  ranked: boolean
  onUndo: () => void
  /** Loss is covered until the player asks to see the mines. */
  covered: boolean
  onShowBoard: () => void
}

export function Board({
  width,
  height,
  board,
  pressed,
  waiting,
  onMouseDown,
  onMouseUp,
  onMouseOver,
  onMouseLeave,
  gridRef,
  solved,
  onNext,
  pattern,
  finished,
  auto,
  trials,
  current,
  undo,
  timed,
  ranked,
  onUndo,
  covered,
  onShowBoard,
}: Props) {
  const total = width * height
  const cells = []
  for (let index = 0; index < total; index++) {
    const revealed = board ? board.revealed[index] === 1 : false
    const flagged = board ? board.flagged[index] === 1 : false
    const mine = board ? board.mines[index] === 1 : false
    const lost = board?.status === 'lost' && !covered
    cells.push(
      <Cell
        key={index}
        index={index}
        revealed={revealed}
        flagged={flagged}
        marked={board ? board.marked[index] === 1 : false}
        pressed={pressed.has(index)}
        count={board ? board.counts[index]! : 0}
        mine={covered ? false : mine}
        exploded={lost && board!.hit === index}
        wrong={lost && flagged && !mine}
        lost={lost}
        pattern={pattern.has(index)}
        finished={finished?.[index] === 1}
        auto={auto?.has(index) ?? false}
        trial={trials.get(index)}
        current={current === index}
      />,
    )
  }

  return (
    <div className="field well">
      <div
        ref={gridRef}
        className="grid"
        role="grid"
        aria-label="Minefield"
        style={{ gridTemplateColumns: `repeat(${width}, var(--cell))` }}
        onMouseDown={onMouseDown}
        onMouseUp={onMouseUp}
        onMouseOver={onMouseOver}
        onMouseLeave={onMouseLeave}
        onContextMenu={(event) => event.preventDefault()}
      >
        {cells}
      </div>
      {covered && (
        <div className="lost-cover" role="dialog" aria-label="Game over">
          <div>
            <p className="lost-title">You lost</p>
            {undo && timed && (
              <p className="lost-note">
                The clock is still running.
                <br />
                {ranked ? 'Showing the board ends your leaderboard attempt.' : 'This game is no longer ranked.'}
              </p>
            )}
            <div className="lost-actions">
            {undo && (
              <button type="button" className="btn" onClick={onUndo}>
                Undo
              </button>
            )}
            <button type="button" className="btn" onClick={onShowBoard}>
              Show board
            </button>
            </div>
          </div>
        </div>
      )}
      {undo && !covered && (
        <button type="button" className="undo-mid" onClick={onUndo}>
          {timed ? 'Undo (not ranked)' : 'Undo'}
        </button>
      )}
      {solved && (
        <div className="solved" role="status">
          <div className="solved-card">
            <p className="solved-title">Solved</p>
            <button type="button" className="btn" onClick={onNext}>
              Next
            </button>
          </div>
        </div>
      )}
      {waiting && <div className="wait">Arranging…</div>}
    </div>
  )
}
