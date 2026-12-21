import type { MouseEvent, Ref } from 'react'
import type { Board as BoardState } from '../engine/board'
import { Cell } from './Cell'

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
  undo: boolean
  onUndo: () => void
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
  undo,
  onUndo,
}: Props) {
  const total = width * height
  const cells = []
  for (let index = 0; index < total; index++) {
    const revealed = board ? board.revealed[index] === 1 : false
    const flagged = board ? board.flagged[index] === 1 : false
    const mine = board ? board.mines[index] === 1 : false
    const lost = board?.status === 'lost'
    cells.push(
      <Cell
        key={index}
        index={index}
        revealed={revealed}
        flagged={flagged}
        marked={board ? board.marked[index] === 1 : false}
        pressed={pressed.has(index)}
        count={board ? board.counts[index]! : 0}
        mine={mine}
        exploded={lost && board!.hit === index}
        wrong={lost && flagged && !mine}
        lost={lost}
        pattern={pattern.has(index)}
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
      {undo && (
        <button type="button" className="undo-mid" onClick={onUndo}>
          Undo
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
