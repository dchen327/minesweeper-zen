import { neighborTable, revealCell, type Board } from './board'
import { explainHint, findHint, settledByPairs, type Hint } from './hint'

/**
 * What training is for. `mixed` is a whole board of hard decisions, and `endgame`
 * only the end of one. `tangles` stops only where it takes three numbers or more,
 * and `counting` only where it takes the mine counter.
 */
export type Practice = 'mixed' | 'endgame' | 'tangles' | 'counting'

/** Plays up to the next decision worth practicing. */
export function playUpTo(board: Board, practice: Practice): { board: Board; cells: number[] } {
  let { board: next, cells } = playEasy(board)
  if (practice === 'mixed' || practice === 'endgame') return { board: next, cells }
  while (next.status === 'playing') {
    let { safe, mine } = settledByPairs(next)
    if (safe.length + mine.length === 0) {
      const hint = findHint(next)
      if (hint.mineCount === (practice === 'counting')) break
      safe = provenSafe(next, hint)
      mine = []
    }
    const flagged = next.flagged.slice()
    for (const cell of mine) flagged[cell] = 1
    let after: Board = { ...next, flagged }
    for (const cell of safe) after = revealCell(after, cell)
    after = playEasy(after).board
    const settled = changed(next, after)
    // A wrong flag can sit on the only cell left to open.
    if (settled.length === 0) break
    cells = cells.concat(settled)
    next = after
  }
  return { board: next, cells }
}

/** The cells a hint leads to. */
export function provenSafe(board: Board, hint: Hint): number[] {
  return explainHint(board, hint).at(-1)?.cells ?? []
}

function changed(before: Board, after: Board): number[] {
  const cells: number[] = []
  for (let i = 0; i < after.mines.length; i++) {
    if (before.revealed[i] !== after.revealed[i] || before.flagged[i] !== after.flagged[i]) cells.push(i)
  }
  return cells
}

/**
 * Plays every move that one number settles on its own, until none is left. Only
 * flags that are right count as mines, so this never opens a mine, and a wrong
 * flag stays where the player put it.
 */
export function playEasy(board: Board): { board: Board; cells: number[] } {
  const table = neighborTable(board.width, board.height)
  const cells: number[] = []
  let next = board
  for (let again = true; again && next.status === 'playing'; ) {
    again = false
    for (let at = 0; at < next.mines.length && next.status === 'playing'; at++) {
      if (!next.revealed[at] || next.counts[at] === 0) continue
      let need = next.counts[at]!
      const loose: number[] = []
      for (const cell of table[at]!) {
        if (next.revealed[cell]) continue
        if (next.flagged[cell] && next.mines[cell]) need--
        else loose.push(cell)
      }
      if (loose.length === 0 || (need !== 0 && need !== loose.length)) continue
      if (need !== 0) {
        const flagged = next.flagged.slice()
        const marked = next.marked.slice()
        for (const cell of loose) {
          flagged[cell] = 1
          marked[cell] = 0
        }
        cells.push(...loose)
        next = { ...next, flagged, marked }
        again = true
        continue
      }
      for (const cell of loose) {
        const before = next
        next = revealCell(next, cell)
        if (next === before) continue
        for (let i = 0; i < next.revealed.length; i++) if (next.revealed[i] && !before.revealed[i]) cells.push(i)
        again = true
      }
    }
  }
  return { board: next, cells }
}

/**
 * Marks the numbers with nothing left to decide around them, and the flags that
 * only touch such numbers. It goes by what the player can see, so it does not
 * tell a wrong flag from a right one.
 */
export function finishedCells(board: Board): Uint8Array {
  const table = neighborTable(board.width, board.height)
  const finished = new Uint8Array(board.mines.length)
  for (let at = 0; at < finished.length; at++) {
    if (!board.revealed[at]) continue
    let flags = 0
    let hidden = 0
    for (const cell of table[at]!) {
      if (board.flagged[cell]) flags++
      else if (!board.revealed[cell]) hidden++
    }
    if (hidden === 0 && flags === board.counts[at]) finished[at] = 1
  }
  for (let at = 0; at < finished.length; at++) {
    if (board.flagged[at] && table[at]!.every((cell) => !board.revealed[cell] || finished[cell])) finished[at] = 1
  }
  return finished
}
