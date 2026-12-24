import { neighborTable, type Board } from './board'

export type SolveResult = {
  solved: boolean
  revealed: Uint8Array
}

/** Bigger connected groups of hidden cells are not searched for every layout. */
const COMPONENT_CAP = 20
const NODE_CAP = 80_000
const DERIVED_CAP = 120

/**
 * Lists every position shares, since only one board is solved at a time. A cell opens
 * or becomes a known mine once, and each time adds itself and at most 8 neighbors.
 */
let buffers: [Uint16Array, Uint16Array] = [new Uint16Array(0), new Uint16Array(0)]
function buffersFor(cells: number): [Uint16Array, Uint16Array] {
  if (buffers[0].length < cells * 9) buffers = [new Uint16Array(cells * 9), new Uint16Array(cells * 9)]
  return buffers
}

/**
 * A board part way through being solved. For every cell it keeps how many hidden
 * neighbors are unsettled and how many mines are still among them, so no rule has
 * to count neighbors again.
 */
class Position {
  readonly board: Board
  readonly table: number[][]
  readonly revealed: Uint8Array
  readonly known: Uint8Array
  /** Mines still to find around each cell. */
  readonly need: Int8Array
  /** Neighbors that are neither open nor known mines. */
  readonly loose: Uint8Array
  hidden: number
  minesLeft: number
  /** Numbers that may settle their neighbors, since `settleSingles` last looked. */
  private readonly changed: Uint16Array
  clicks = 0
  private changes = 0
  /** Cells waiting to be opened. */
  private readonly stack: Uint16Array
  /** Scratch marks for one deduction, all zero in between. */
  readonly marks: Uint8Array

  constructor(board: Board, revealed?: Uint8Array, known?: Uint8Array) {
    const n = board.width * board.height
    this.board = board
    this.table = neighborTable(board.width, board.height)
    this.revealed = new Uint8Array(n)
    this.known = new Uint8Array(n)
    this.need = Int8Array.from(board.counts)
    this.loose = new Uint8Array(n)
    this.marks = new Uint8Array(n)
    ;[this.changed, this.stack] = buffersFor(n)
    for (let i = 0; i < n; i++) this.loose[i] = this.table[i]!.length
    this.hidden = n
    this.minesLeft = board.mineCount
    for (let i = 0; i < n; i++) {
      if (revealed?.[i]) this.show(i)
      else if (known?.[i]) this.markMine(i)
    }
  }

  get solved(): boolean {
    return this.hidden === this.board.mineCount
  }

  private show(index: number): void {
    this.revealed[index] = 1
    this.hidden--
    this.note(index)
    for (const next of this.table[index]!) {
      this.loose[next]!--
      this.note(next)
    }
  }

  markMine(index: number): void {
    this.known[index] = 1
    this.minesLeft--
    for (const next of this.table[index]!) {
      this.loose[next]!--
      this.need[next]!--
      this.note(next)
    }
  }

  /** Remembers a number that may now settle its neighbors on its own. */
  private note(index: number): void {
    if (!this.revealed[index]) return
    const free = this.loose[index]!
    const mines = this.need[index]!
    if (free !== 0 && (mines === 0 || mines === free)) this.changed[this.changes++] = index
  }

  /**
   * Plays every number that settles its neighbors on its own until none is left,
   * looking only at numbers something changed around. False when it hit a mine.
   * Counts in `clicks` the cells this surely had to name: mines, and safe cells
   * that no blank next to them could have opened.
   */
  settleSingles(): boolean {
    const { changed, revealed, known, need, loose, table } = this
    while (this.changes) {
      const number = changed[--this.changes]!
      const free = loose[number]!
      if (free === 0) continue
      const mines = need[number]!
      if (mines !== 0 && mines !== free) continue
      for (const next of table[number]!) {
        if (revealed[next] || known[next]) continue
        if (mines !== 0) {
          this.markMine(next)
          this.clicks++
        } else {
          if (!this.nearBlank(next)) this.clicks++
          if (!this.open(next)) return false
        }
      }
    }
    return true
  }

  private nearBlank(index: number): boolean {
    const { counts, mines } = this.board
    if (counts[index] === 0) return true
    for (const next of this.table[index]!) if (counts[next] === 0 && !mines[next]) return true
    return false
  }

  /** Clicks a cell. False when that was a mine, which a sound deduction never allows. */
  open(index: number): boolean {
    const { stack } = this
    let waiting = 0
    stack[waiting++] = index
    while (waiting) {
      const current = stack[--waiting]!
      if (this.revealed[current] || this.known[current]) continue
      if (this.board.mines[current]) return false
      this.show(current)
      if (this.board.counts[current] !== 0) continue
      for (const next of this.table[current]!) {
        if (this.known[next]) return false
        if (!this.revealed[next]) stack[waiting++] = next
      }
    }
    return true
  }

  apply(step: Deduction): boolean {
    for (const mine of step.mine) {
      if (this.revealed[mine]) return false
      if (!this.known[mine]) this.markMine(mine)
    }
    for (const safe of step.safe) if (this.known[safe] || !this.open(safe)) return false
    return true
  }
}

type Deduction = {
  /** `trivial` is one number on its own. `count` takes every number and the mines left. */
  kind: 'trivial' | 'pattern' | 'count'
  safe: number[]
  mine: number[]
  /** Set when some of it could only be settled by the number of mines left. */
  lesson: boolean
}

/** Collects cells once each, in the order they are found. */
class Findings {
  readonly safe: number[] = []
  readonly mine: number[] = []
  private readonly marks: Uint8Array

  constructor(position: Position) {
    this.marks = position.marks
  }

  add(cell: number, isMine: boolean): void {
    if (this.marks[cell]) return
    this.marks[cell] = 1
    if (isMine) this.mine.push(cell)
    else this.safe.push(cell)
  }

  as(kind: Deduction['kind'], lesson = false): Deduction | null {
    if (this.safe.length + this.mine.length === 0) return null
    for (const cell of this.safe) this.marks[cell] = 0
    for (const cell of this.mine) this.marks[cell] = 0
    return { kind, safe: this.safe, mine: this.mine, lesson }
  }
}

/** The simplest thing that can be worked out next, or null when only a guess is left. */
function nextDeduction(position: Position): Deduction | null {
  return singles(position) ?? overlaps(position) ?? layouts(position)
}

/** Numbers that settle all their hidden neighbors on their own. */
function singles(position: Position): Deduction | null {
  const { revealed, known, need, loose, table } = position
  let found: Findings | null = null
  for (let i = 0; i < revealed.length; i++) {
    const free = loose[i]!
    if (free === 0 || revealed[i] === 0) continue
    const mines = need[i]!
    if (mines !== 0 && mines !== free) continue
    found ??= new Findings(position)
    for (const next of table[i]!) if (!revealed[next] && !known[next]) found.add(next, mines !== 0)
  }
  return found && found.as('trivial')
}

/**
 * Groups of cells are kept as nine bits: the 3x3 block around an anchor cell. This
 * moves a group from one anchor to another up to two cells away, or gives -1 when
 * part of it falls outside that block.
 */
const SHIFTED = (() => {
  const out = new Int16Array(25 * 512)
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      for (let mask = 0; mask < 512; mask++) {
        let moved = 0
        for (let bit = 0; bit < 9 && moved >= 0; bit++) {
          if (!(mask & (1 << bit))) continue
          const x = (bit % 3) + dx
          const y = Math.floor(bit / 3) + dy
          moved = x < 0 || y < 0 || x > 2 || y > 2 ? -1 : moved | (1 << (y * 3 + x))
        }
        out[((dy + 2) * 5 + dx + 2) * 512 + mask] = moved
      }
    }
  }
  return out
})()

const BITS = Uint8Array.from({ length: 512 }, (_, mask) => {
  let bits = 0
  for (let rest = mask; rest; rest &= rest - 1) bits++
  return bits
})

/** Numbers whose hidden neighbors sit inside another's, and what that leaves for the rest. */
function overlaps(position: Position): Deduction | null {
  const { board, revealed, known, need, loose } = position
  const { width, height } = board
  const xs: number[] = []
  const ys: number[] = []
  const masks: number[] = []
  const mines: number[] = []
  for (let i = 0; i < revealed.length; i++) {
    if (revealed[i] === 0 || loose[i] === 0) continue
    const x = i % width
    const y = (i - x) / width
    let mask = 0
    for (let dy = -1; dy <= 1; dy++) {
      if (y + dy < 0 || y + dy >= height) continue
      for (let dx = -1; dx <= 1; dx++) {
        if (x + dx < 0 || x + dx >= width) continue
        const next = i + dy * width + dx
        if (!revealed[next] && !known[next]) mask |= 1 << ((dy + 1) * 3 + dx + 1)
      }
    }
    xs.push(x)
    ys.push(y)
    masks.push(mask)
    mines.push(need[i]!)
  }

  const found = new Findings(position)
  for (let a = 0; a < masks.length; a++) {
    const ax = xs[a]!
    const ay = ys[a]!
    const size = BITS[masks[a]!]!
    for (let b = 0; b < masks.length; b++) {
      const dy = ay - ys[b]!
      if (dy > 2 || dy < -2) continue
      const dx = ax - xs[b]!
      if (dx > 2 || dx < -2 || a === b) continue
      const big = masks[b]!
      const inner = SHIFTED[((dy + 2) * 5 + dx + 2) * 512 + masks[a]!]!
      if (inner < 0 || (inner & ~big) !== 0 || inner === big) continue
      const rest = big & ~inner
      const restMines = mines[b]! - mines[a]!
      if (restMines === 0 || restMines === BITS[big]! - size) {
        for (let bit = 0; bit < 9; bit++) {
          if (rest & (1 << bit)) {
            found.add((ys[b]! + Math.floor(bit / 3) - 1) * width + xs[b]! + (bit % 3) - 1, restMines !== 0)
          }
        }
        continue
      }
      if (masks.length >= DERIVED_CAP) continue
      if (has(xs[b]!, ys[b]!, rest, restMines)) continue
      xs.push(xs[b]!)
      ys.push(ys[b]!)
      masks.push(rest)
      mines.push(restMines)
    }
  }
  return found.as('pattern')

  function has(x: number, y: number, mask: number, k: number): boolean {
    for (let i = 0; i < masks.length; i++) {
      if (mines[i] !== k) continue
      const dy = ys[i]! - y
      const dx = xs[i]! - x
      if (dy > 2 || dy < -2 || dx > 2 || dx < -2) continue
      if (SHIFTED[((dy + 2) * 5 + dx + 2) * 512 + masks[i]!] === mask) return true
    }
    return false
  }
}

/** Hidden cells that touch exactly the same numbers. Only how many are mines matters. */
type Twins = {
  cells: number[]
  numbers: number[]
  /** Totals of mines in the group, as bits, for layouts where some twin is a mine, or is safe. */
  mineAt: number
  safeAt: number
}

/** Hidden cells tied together by the numbers they touch. */
type Group = {
  size: number
  twins: Twins[]
  /** The numbers of mines it can hold: exactly, as bits, or only as a range. */
  totals: number
  exact: boolean
  min: number
  max: number
}

/** Every layout that fits the numbers and the mines left. */
function layouts(position: Position): Deduction | null {
  const { revealed, known, minesLeft } = position
  if (minesLeft < 0) return null
  const { groups, inside } = groupHidden(position)
  const exact = groups.every((group) => group.exact)

  const found = new Findings(position)
  let ambiguous = false
  let lesson = false
  const all = reachable(groups, -1, minesLeft)
  let least = Infinity
  let most = -1
  for (let mines = Math.max(0, minesLeft - inside); mines <= minesLeft; mines++) {
    if (!all[mines]) continue
    least = Math.min(least, minesLeft - mines)
    most = Math.max(most, minesLeft - mines)
  }
  if (inside > 0 && least === most && (least === 0 || least === inside)) {
    const near = new Uint8Array(revealed.length)
    for (const group of groups) for (const { cells } of group.twins) for (const cell of cells) near[cell] = 1
    for (let i = 0; i < revealed.length; i++) if (!revealed[i] && !known[i] && !near[i]) found.add(i, least !== 0)
    lesson = true
  }
  const insideSettled = lesson
  lesson = false

  groups.forEach((group, at) => {
    if (!group.exact) return
    const others = reachable(groups, at, minesLeft)
    let fits = 0
    for (let total = 0; total <= group.size; total++) {
      if (group.totals & (1 << total) && canHold(total, others, minesLeft, inside)) fits |= 1 << total
    }
    if (fits === 0) return
    for (const { cells, mineAt, safeAt } of group.twins) {
      const open = mineAt !== 0 && safeAt !== 0
      if (open) ambiguous = true
      const mine = (safeAt & fits) === 0
      if (!mine && (mineAt & fits) !== 0) continue
      if (open) lesson = true
      for (const cell of cells) found.add(cell, mine)
    }
  })
  lesson = exact && (lesson || (ambiguous && insideSettled))

  // Groups too big to search still end when no mines, or nothing but mines, are left.
  if (found.safe.length + found.mine.length === 0) {
    const left = position.hidden - (position.board.mineCount - minesLeft)
    if (minesLeft === 0 || minesLeft === left) {
      for (let i = 0; i < revealed.length; i++) if (!revealed[i] && !known[i]) found.add(i, minesLeft !== 0)
    }
  }
  return found.as('count', lesson)
}

/** Splits the hidden cells next to numbers into groups, and counts the ones that touch none. */
function groupHidden({ revealed, known, need, loose, table }: Position): { groups: Group[]; inside: number } {
  const groups: Group[] = []
  const seen = new Uint8Array(revealed.length)
  let inside = 0
  for (let start = 0; start < revealed.length; start++) {
    if (revealed[start] || known[start] || seen[start]) continue
    seen[start] = 1
    const cells = [start]
    const numbers: number[] = []
    for (let at = 0; at < cells.length; at++) {
      for (const number of table[cells[at]!]!) {
        if (!revealed[number] || seen[number]) continue
        seen[number] = 1
        numbers.push(number)
        for (const next of table[number]!) {
          if (revealed[next] || known[next] || seen[next]) continue
          seen[next] = 1
          cells.push(next)
        }
      }
    }
    if (numbers.length === 0) {
      inside++
      continue
    }
    groups.push(searchGroup(cells, numbers, revealed, need, loose, table))
  }
  return { groups, inside }
}

function searchGroup(
  cells: number[],
  numbers: number[],
  revealed: Uint8Array,
  need: Int8Array,
  loose: Uint8Array,
  table: number[][],
): Group {
  const size = cells.length
  let min = 0
  let max = size
  for (const number of numbers) {
    min = Math.max(min, need[number]!)
    max = Math.min(max, size - (loose[number]! - need[number]!))
  }
  if (min > max) {
    min = 0
    max = size
  }
  const group: Group = { size, twins: [], totals: 0, exact: false, min, max }
  if (size > COMPONENT_CAP) return group

  const twins: Twins[] = []
  for (const cell of cells) {
    const touching: number[] = []
    for (const next of table[cell]!) if (revealed[next]) touching.push(numbers.indexOf(next))
    const same = twins.find((each) => sameNumbers(each.numbers, touching))
    if (same) same.cells.push(cell)
    else twins.push({ cells: [cell], numbers: touching, mineAt: 0, safeAt: 0 })
  }
  const left = numbers.map((number) => need[number]!)
  const free = numbers.map((number) => loose[number]!)
  const placed = new Array<number>(twins.length).fill(0)
  let nodes = 0

  const place = (at: number, total: number): boolean => {
    if (++nodes > NODE_CAP) return false
    if (at === twins.length) {
      const bit = 1 << total
      group.totals |= bit
      for (let i = 0; i < twins.length; i++) {
        const each = twins[i]!
        if (placed[i]! > 0) each.mineAt |= bit
        if (placed[i]! < each.cells.length) each.safeAt |= bit
      }
      return true
    }
    const { numbers: touching, cells: same } = twins[at]!
    let low = 0
    let high = same.length
    for (const number of touching) {
      free[number]! -= same.length
      low = Math.max(low, left[number]! - free[number]!)
      high = Math.min(high, left[number]!)
    }
    let finished = true
    for (let mines = low; mines <= high && finished; mines++) {
      placed[at] = mines
      for (const number of touching) left[number]! -= mines
      finished = place(at + 1, total + mines)
      for (const number of touching) left[number]! += mines
    }
    for (const number of touching) free[number]! += same.length
    return finished
  }
  if (!place(0, 0) || group.totals === 0) return group
  group.twins = twins
  group.exact = true
  return group
}

function sameNumbers(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Which totals of mines the groups can add up to, leaving out the one at `skip`. */
function reachable(groups: Group[], skip: number, most: number): Uint8Array {
  let sums = new Uint8Array(most + 1)
  sums[0] = 1
  for (let at = 0; at < groups.length; at++) {
    if (at === skip) continue
    const { exact, totals, min, max } = groups[at]!
    const next = new Uint8Array(most + 1)
    for (let sum = 0; sum <= most; sum++) {
      if (!sums[sum]) continue
      for (let total = min; total <= max && sum + total <= most; total++) {
        if (!exact || totals & (1 << total)) next[sum + total] = 1
      }
    }
    sums = next
  }
  return sums
}

/** Whether the other groups and the cells touching no number can take the rest of the mines. */
function canHold(total: number, others: Uint8Array, minesLeft: number, inside: number): boolean {
  const rest = minesLeft - total
  for (let sum = Math.max(0, rest - inside); sum <= rest; sum++) if (others[sum]) return true
  return false
}

/**
 * Can every safe cell be opened by logic, starting by opening `starts`?
 * The solver reads mine positions only as the result of "clicking" a cell
 * it has already proved safe. A solved board is one a player can finish
 * with no guesses.
 */
export function solveFrom(board: Board, starts: readonly number[]): SolveResult {
  const position = new Position(board)
  const { revealed } = position
  for (const start of starts) {
    if (start < 0 || start >= revealed.length || !position.open(start)) return { solved: false, revealed }
  }
  for (;;) {
    if (!position.settleSingles()) return { solved: false, revealed }
    if (position.solved) return { solved: true, revealed }
    const step = overlaps(position) ?? layouts(position)
    if (!step || !position.apply(step)) return { solved: false, revealed }
  }
}

/** A step that takes more than one number. */
export type HardStep = {
  cells: number[]
  count: boolean
  /** Cells open before it. */
  open: number
  /** At least this many cells are settled by single numbers before the next hard step. */
  easyAfter: number
}

/**
 * Only the hard steps of `solvePath`, or null if the board needs a guess. Much
 * faster, since single numbers lead to the same place in whatever order they are read.
 */
export function solveHard(board: Board, start: number): HardStep[] | null {
  const position = new Position(board)
  if (!position.open(start)) return null
  const steps: HardStep[] = []
  for (;;) {
    position.clicks = 0
    if (!position.settleSingles()) return null
    if (steps.length > 0) steps[steps.length - 1]!.easyAfter = position.clicks
    if (position.solved) return steps
    const open = position.revealed.length - position.hidden
    const step = overlaps(position) ?? layouts(position)
    if (!step || !position.apply(step)) return null
    steps.push({ cells: step.safe.concat(step.mine), count: step.lesson, open, easyAfter: 0 })
  }
}

export type SolveStepKind = 'easy' | 'pattern' | 'count'

export type SolveStep = {
  /** `easy` is one number on its own. `count` needs the mines left. `pattern` is everything in between. */
  kind: SolveStepKind
  safe: number[]
  mine: number[]
  /** The position just before this step. */
  revealed: Uint8Array
  flagged: Uint8Array
}

/** Every step a player takes to clear the board from `start`, or null if it needs a guess. */
export function solvePath(board: Board, start: number): SolveStep[] | null {
  const position = new Position(board)
  if (start < 0 || start >= position.revealed.length || !position.open(start)) return null
  return stepsFrom(position)
}

/** The steps left from the board's current position, or null if it needs a guess. */
export function solveRest(board: Board): SolveStep[] | null {
  return stepsFrom(new Position(board, board.revealed, board.flagged))
}

function stepsFrom(position: Position): SolveStep[] | null {
  const steps: SolveStep[] = []
  while (!position.solved) {
    const step = nextDeduction(position)
    if (!step) return null
    const kind = step.kind === 'trivial' ? 'easy' : step.lesson ? 'count' : 'pattern'
    steps.push({ kind, safe: step.safe, mine: step.mine, revealed: position.revealed.slice(), flagged: position.known.slice() })
    if (!position.apply(step)) return null
  }
  return steps
}
