import { neighborTable, revealCell, type Board } from './board'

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
