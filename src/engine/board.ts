export type Status = 'playing' | 'won' | 'lost'

export type Board = {
  width: number
  height: number
  mineCount: number
  mines: Uint8Array
  counts: Uint8Array
  revealed: Uint8Array
  flagged: Uint8Array
  /** Question marks: notes only, ignored by reveal, chord and the mine counter. */
  marked: Uint8Array
  status: Status
  /** Mine that ended the game, or -1. */
  hit: number
}

const neighborCache = new Map<string, number[][]>()

export function neighborTable(width: number, height: number): number[][] {
  const key = `${width}x${height}`
  const cached = neighborCache.get(key)
  if (cached) return cached
  const table: number[][] = new Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const list: number[] = []
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          list.push(ny * width + nx)
        }
      }
      table[y * width + x] = list
    }
  }
  neighborCache.set(key, table)
  return table
}

/** First click plus every in-bounds neighbor. All of these stay mine-free. */
export function openingCells(width: number, height: number, index: number): number[] {
  return [index, ...neighborTable(width, height)[index]!]
}

export function computeCounts(width: number, height: number, mines: Uint8Array): Uint8Array {
  const counts = new Uint8Array(width * height)
  const table = neighborTable(width, height)
  for (let i = 0; i < mines.length; i++) {
    if (!mines[i]) continue
    for (const n of table[i]!) counts[n]!++
  }
  return counts
}

export function createBoard(width: number, height: number, mines: Uint8Array): Board {
  if (mines.length !== width * height) {
    throw new Error(`expected ${width * height} mine flags, got ${mines.length}`)
  }
  const copy = mines.slice()
  let mineCount = 0
  for (let i = 0; i < copy.length; i++) if (copy[i]) mineCount++
  return {
    width,
    height,
    mineCount,
    mines: copy,
    counts: computeCounts(width, height, copy),
    revealed: new Uint8Array(copy.length),
    flagged: new Uint8Array(copy.length),
    marked: new Uint8Array(copy.length),
    status: 'playing',
    hit: -1,
  }
}

function finish(board: Board): Board {
  for (let i = 0; i < board.mines.length; i++) {
    if (!board.mines[i] && !board.revealed[i]) return board
  }
  const flagged = board.flagged.slice()
  for (let i = 0; i < board.mines.length; i++) if (board.mines[i]) flagged[i] = 1
  return { ...board, flagged, status: 'won' }
}

export function revealCell(board: Board, index: number): Board {
  if (board.status !== 'playing') return board
  if (board.revealed[index] || board.flagged[index]) return board
  if (board.mines[index]) return { ...board, status: 'lost', hit: index }

  const revealed = board.revealed.slice()
  const table = neighborTable(board.width, board.height)
  const stack = [index]
  while (stack.length) {
    const current = stack.pop()!
    if (revealed[current] || board.flagged[current] || board.mines[current]) continue
    revealed[current] = 1
    if (board.counts[current] === 0) {
      for (const n of table[current]!) stack.push(n)
    }
  }
  return finish({ ...board, revealed })
}

/** Hidden → flag → question mark (when `marks` is on) → hidden. */
export function toggleFlag(board: Board, index: number, marks = false): Board {
  if (board.status !== 'playing') return board
  if (board.revealed[index]) return board
  const flagged = board.flagged.slice()
  const marked = board.marked.slice()
  if (flagged[index]) {
    flagged[index] = 0
    marked[index] = marks ? 1 : 0
  } else if (marked[index]) {
    marked[index] = 0
  } else {
    flagged[index] = 1
  }
  return { ...board, flagged, marked }
}

export function chord(board: Board, index: number): Board {
  if (board.status !== 'playing') return board
  if (!board.revealed[index] || board.counts[index] === 0) return board

  const neighbors = neighborTable(board.width, board.height)[index]!
  let flags = 0
  for (const n of neighbors) if (board.flagged[n]) flags++
  if (flags !== board.counts[index]) return board

  let mineHit = -1
  for (const n of neighbors) {
    if (board.flagged[n] || board.revealed[n]) continue
    if (board.mines[n] && mineHit < 0) mineHit = n
  }

  let next = board
  for (const n of neighbors) {
    if (board.flagged[n] || board.revealed[n] || board.mines[n]) continue
    next = revealCell(next, n)
  }

  if (mineHit >= 0) {
    return { ...next, status: 'lost', hit: mineHit, flagged: board.flagged }
  }
  return next
}

export function flagCount(board: Board): number {
  let n = 0
  for (let i = 0; i < board.flagged.length; i++) n += board.flagged[i]!
  return n
}
