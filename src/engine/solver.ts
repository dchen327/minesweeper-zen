import { neighborTable, type Board } from './board'

export type SolveResult = {
  solved: boolean
  revealed: Uint8Array
}

type Constraint = { cells: number[]; k: number }

const COMPONENT_CAP = 20
const NODE_CAP = 80_000
const DERIVED_CAP = 120

/**
 * Can every safe cell be opened by logic, starting by opening `starts`?
 * The solver reads mine positions only as the result of "clicking" a cell
 * it has already proved safe. A solved board is one a player can finish
 * with no guesses.
 */
export function solveFrom(board: Board, starts: readonly number[]): SolveResult {
  const n = board.width * board.height
  const revealed = new Uint8Array(n)
  const knownMine = new Uint8Array(n)
  const table = neighborTable(board.width, board.height)

  const open = (index: number): boolean => {
    const stack = [index]
    while (stack.length) {
      const current = stack.pop()!
      if (revealed[current] || knownMine[current]) continue
      if (board.mines[current]) return false
      revealed[current] = 1
      if (board.counts[current] === 0) {
        for (const next of table[current]!) {
          if (knownMine[next]) return false
          if (!revealed[next]) stack.push(next)
        }
      }
    }
    return true
  }

  for (const start of starts) {
    if (start < 0 || start >= n || !open(start)) return { solved: false, revealed }
  }

  const done = (): boolean => {
    let hidden = 0
    for (let i = 0; i < n; i++) if (!revealed[i]) hidden++
    return hidden === board.mineCount
  }

  for (let guard = 0; guard <= n; guard++) {
    if (done()) return { solved: true, revealed }

    const local = deduceLocal(board, revealed, knownMine, table)
    if (local === 'inconsistent') return { solved: false, revealed }
    const localStep = apply(local, knownMine, open)
    if (localStep === 'fail') return { solved: false, revealed }
    if (localStep === 'progress') continue

    const global = deduceFrontier(board, revealed, knownMine, table)
    if (global === 'inconsistent') return { solved: false, revealed }
    const globalStep = apply(global, knownMine, open)
    if (globalStep === 'fail') return { solved: false, revealed }
    if (globalStep === 'progress') continue

    break
  }

  return { solved: done(), revealed }
}

function apply(
  found: { safe: number[]; mine: number[] },
  knownMine: Uint8Array,
  open: (index: number) => boolean,
): 'progress' | 'stuck' | 'fail' {
  let progressed = false
  for (const mine of found.mine) {
    if (knownMine[mine]) continue
    knownMine[mine] = 1
    progressed = true
  }
  for (const safe of found.safe) {
    if (knownMine[safe]) return 'fail'
    if (!open(safe)) return 'fail'
    progressed = true
  }
  return progressed ? 'progress' : 'stuck'
}

function deduceLocal(
  board: Board,
  revealed: Uint8Array,
  knownMine: Uint8Array,
  table: number[][],
): { safe: number[]; mine: number[] } | 'inconsistent' {
  const n = revealed.length
  const extraSafe = new Uint8Array(n)
  const extraMine = knownMine.slice()
  const safe: number[] = []
  const mine: number[] = []

  const markSafe = (index: number): 'ok' | 'already' | 'inconsistent' => {
    if (extraMine[index] || knownMine[index]) return 'inconsistent'
    if (revealed[index] || extraSafe[index]) return 'already'
    extraSafe[index] = 1
    safe.push(index)
    return 'ok'
  }
  const markMine = (index: number): 'ok' | 'already' | 'inconsistent' => {
    if (revealed[index] || extraSafe[index]) return 'inconsistent'
    if (extraMine[index]) return 'already'
    extraMine[index] = 1
    mine.push(index)
    return 'ok'
  }

  for (let iter = 0; iter < n; iter++) {
    const globals = applyGlobalEasy(board, revealed, extraSafe, extraMine, markSafe, markMine)
    if (globals === 'inconsistent') return 'inconsistent'
    if (globals) continue

    const built = buildConstraints(board, revealed, extraSafe, extraMine, table)
    if (built === 'inconsistent') return 'inconsistent'

    let marked = false
    for (const constraint of built) {
      const result = applyTrivial(constraint, markSafe, markMine)
      if (result === 'inconsistent') return 'inconsistent'
      if (result) marked = true
    }
    if (marked) continue

    const subset = applySubsets(built, markSafe, markMine)
    if (subset === 'inconsistent') return 'inconsistent'
    if (subset) continue
    break
  }

  return { safe, mine }
}

function applyGlobalEasy(
  board: Board,
  revealed: Uint8Array,
  extraSafe: Uint8Array,
  extraMine: Uint8Array,
  markSafe: (index: number) => 'ok' | 'already' | 'inconsistent',
  markMine: (index: number) => 'ok' | 'already' | 'inconsistent',
): boolean | 'inconsistent' {
  const unknown: number[] = []
  let known = 0
  for (let i = 0; i < revealed.length; i++) {
    if (extraMine[i]) known++
    else if (!revealed[i] && !extraSafe[i]) unknown.push(i)
  }
  const remaining = board.mineCount - known
  if (remaining < 0 || remaining > unknown.length) return 'inconsistent'
  if (unknown.length === 0) return false
  const mark = remaining === 0 ? markSafe : remaining === unknown.length ? markMine : null
  if (!mark) return false
  let changed = false
  for (const cell of unknown) {
    const result = mark(cell)
    if (result === 'inconsistent') return 'inconsistent'
    if (result === 'ok') changed = true
  }
  return changed
}

function buildConstraints(
  board: Board,
  revealed: Uint8Array,
  extraSafe: Uint8Array,
  extraMine: Uint8Array,
  table: number[][],
): Constraint[] | 'inconsistent' {
  const constraints: Constraint[] = []
  for (let i = 0; i < revealed.length; i++) {
    if (!revealed[i]) continue
    const cells: number[] = []
    let k = board.counts[i]!
    for (const n of table[i]!) {
      if (extraMine[n]) k--
      else if (!revealed[n] && !extraSafe[n]) cells.push(n)
    }
    if (k < 0 || k > cells.length) return 'inconsistent'
    if (cells.length === 0) {
      if (k !== 0) return 'inconsistent'
      continue
    }
    cells.sort((a, b) => a - b)
    constraints.push({ cells, k })
  }
  return constraints
}

function applyTrivial(
  constraint: Constraint,
  markSafe: (index: number) => 'ok' | 'already' | 'inconsistent',
  markMine: (index: number) => 'ok' | 'already' | 'inconsistent',
): boolean | 'inconsistent' {
  if (constraint.k < 0 || constraint.k > constraint.cells.length) return 'inconsistent'
  if (constraint.k !== 0 && constraint.k !== constraint.cells.length) return false
  const mark = constraint.k === 0 ? markSafe : markMine
  let changed = false
  for (const cell of constraint.cells) {
    const result = mark(cell)
    if (result === 'inconsistent') return 'inconsistent'
    if (result === 'ok') changed = true
  }
  return changed
}

function applySubsets(
  base: Constraint[],
  markSafe: (index: number) => 'ok' | 'already' | 'inconsistent',
  markMine: (index: number) => 'ok' | 'already' | 'inconsistent',
): boolean | 'inconsistent' {
  const all = base.filter((c) => c.k > 0 && c.k < c.cells.length)
  const keys = new Set(all.map(constraintKey))
  let marked = false

  for (let i = 0; i < all.length; i++) {
    for (let j = 0; j < all.length; j++) {
      if (i === j) continue
      const a = all[i]!
      const b = all[j]!
      if (a.cells.length > b.cells.length) continue
      if (!isSubset(a.cells, b.cells)) continue
      if (a.cells.length === b.cells.length) {
        if (a.k !== b.k) return 'inconsistent'
        continue
      }
      const diffK = b.k - a.k
      const diff = difference(b.cells, a.cells)
      if (diffK < 0 || diffK > diff.length) return 'inconsistent'
      if (diffK === 0 || diffK === diff.length) {
        const mark = diffK === 0 ? markSafe : markMine
        for (const cell of diff) {
          const result = mark(cell)
          if (result === 'inconsistent') return 'inconsistent'
          if (result === 'ok') marked = true
        }
        continue
      }
      if (all.length >= DERIVED_CAP) continue
      const derived = { cells: diff, k: diffK }
      const key = constraintKey(derived)
      if (keys.has(key)) continue
      keys.add(key)
      all.push(derived)
    }
  }
  return marked
}

function constraintKey(constraint: Constraint): string {
  return `${constraint.k}:${constraint.cells.join(',')}`
}

function isSubset(small: number[], big: number[]): boolean {
  let j = 0
  for (const value of small) {
    while (j < big.length && big[j]! < value) j++
    if (j >= big.length || big[j] !== value) return false
    j++
  }
  return true
}

function difference(big: number[], small: number[]): number[] {
  const skip = new Set(small)
  return big.filter((cell) => !skip.has(cell))
}

type Component = {
  cells: number[]
  solAt: Uint32Array
  mineAt: Uint32Array[]
  exact: boolean
  counts: Set<number>
}

function deduceFrontier(
  board: Board,
  revealed: Uint8Array,
  knownMine: Uint8Array,
  table: number[][],
): { safe: number[]; mine: number[] } | 'inconsistent' {
  const n = revealed.length
  const unknown: number[] = []
  let known = 0
  for (let i = 0; i < n; i++) {
    if (knownMine[i]) known++
    else if (!revealed[i]) unknown.push(i)
  }
  const remaining = board.mineCount - known
  if (remaining < 0 || remaining > unknown.length) return 'inconsistent'
  if (unknown.length === 0) return { safe: [], mine: [] }

  const unknownSet = new Set(unknown)
  const frontier: number[] = []
  const frontierSet = new Set<number>()
  for (let i = 0; i < n; i++) {
    if (!revealed[i]) continue
    for (const next of table[i]!) {
      if (unknownSet.has(next) && !frontierSet.has(next)) {
        frontierSet.add(next)
        frontier.push(next)
      }
    }
  }
  const interior = unknown.filter((cell) => !frontierSet.has(cell))

  const built = buildConstraints(board, revealed, new Uint8Array(n), knownMine, table)
  if (built === 'inconsistent') return 'inconsistent'
  const components = splitComponents(frontier, built)
  const analyses = components.map((component) => analyzeComponent(component.cells, component.constraints))

  const allSums = reachableSums(analyses, -1, remaining)
  const possibleInterior = new Set<number>()
  for (let mines = 0; mines < allSums.length; mines++) {
    if (!allSums[mines]) continue
    const left = remaining - mines
    if (left >= 0 && left <= interior.length) possibleInterior.add(left)
  }
  const allExact = analyses.every((component) => component.exact)
  if (possibleInterior.size === 0 && allExact && analyses.length > 0) return 'inconsistent'
  if (analyses.length === 0 && remaining > interior.length) return 'inconsistent'

  const safe: number[] = []
  const mine: number[] = []
  if (possibleInterior.size === 1 && possibleInterior.has(0)) safe.push(...interior)
  else if (interior.length > 0 && possibleInterior.size === 1 && possibleInterior.has(interior.length)) {
    mine.push(...interior)
  }

  for (let i = 0; i < analyses.length; i++) {
    const component = analyses[i]!
    if (!component.exact) continue
    const others = reachableSums(analyses, i, remaining)
    let saw = false
    const alwaysMine = new Array<boolean>(component.cells.length).fill(true)
    const alwaysSafe = new Array<boolean>(component.cells.length).fill(true)
    for (let count = 0; count < component.solAt.length; count++) {
      const solutions = component.solAt[count]!
      if (solutions === 0) continue
      if (!countIsPossible(count, others, remaining, interior.length)) continue
      saw = true
      for (let local = 0; local < component.cells.length; local++) {
        const minesHere = component.mineAt[local]![count]!
        if (minesHere !== solutions) alwaysMine[local] = false
        if (minesHere !== 0) alwaysSafe[local] = false
      }
    }
    if (!saw) {
      if (allExact) return 'inconsistent'
      continue
    }
    for (let local = 0; local < component.cells.length; local++) {
      if (alwaysMine[local]) mine.push(component.cells[local]!)
      else if (alwaysSafe[local]) safe.push(component.cells[local]!)
    }
  }

  return { safe, mine }
}

function splitComponents(
  frontier: number[],
  constraints: Constraint[],
): { cells: number[]; constraints: Constraint[] }[] {
  const parent = new Map<number, number>()
  const find = (x: number): number => {
    let root = parent.get(x) ?? x
    if (!parent.has(x)) parent.set(x, x)
    while (parent.get(root) !== root) root = parent.get(root)!
    let cursor = x
    while (cursor !== root) {
      const next = parent.get(cursor)!
      parent.set(cursor, root)
      cursor = next
    }
    return root
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }
  for (const cell of frontier) find(cell)
  for (const constraint of constraints) {
    if (constraint.cells.length === 0) continue
    for (const cell of constraint.cells) union(constraint.cells[0]!, cell)
  }

  const groups = new Map<number, { cells: number[]; constraints: Constraint[] }>()
  for (const cell of frontier) {
    const root = find(cell)
    let group = groups.get(root)
    if (!group) {
      group = { cells: [], constraints: [] }
      groups.set(root, group)
    }
    group.cells.push(cell)
  }
  for (const constraint of constraints) {
    if (constraint.cells.length === 0 || constraint.k < 0 || constraint.k > constraint.cells.length) continue
    const root = find(constraint.cells[0]!)
    const group = groups.get(root)
    if (group) group.constraints.push(constraint)
  }
  return [...groups.values()]
}

function analyzeComponent(cells: number[], constraints: Constraint[]): Component {
  const bounds = countBounds(cells.length, constraints)
  if (cells.length > COMPONENT_CAP) {
    return inexact(cells, bounds)
  }
  const localOf = new Map(cells.map((cell, index) => [cell, index]))
  const localConstraints = constraints.map((constraint) => ({
    locals: constraint.cells.map((cell) => localOf.get(cell)!),
    k: constraint.k,
  }))
  const n = cells.length
  const solAt = new Uint32Array(n + 1)
  const mineAt = Array.from({ length: n }, () => new Uint32Array(n + 1))
  let nodes = 0
  let aborted = false

  const partial = (pos: number, mask: number): boolean => {
    for (const constraint of localConstraints) {
      let mines = 0
      let unknown = 0
      for (const local of constraint.locals) {
        if (local >= pos) unknown++
        else if (mask & (1 << local)) mines++
      }
      if (mines > constraint.k || mines + unknown < constraint.k) return false
    }
    return true
  }

  const walk = (pos: number, mask: number, placed: number) => {
    if (aborted) return
    if (++nodes > NODE_CAP) {
      aborted = true
      return
    }
    if (!partial(pos, mask)) return
    if (pos === n) {
      solAt[placed] = (solAt[placed] ?? 0) + 1
      for (let local = 0; local < n; local++) {
        if (mask & (1 << local)) mineAt[local]![placed] = (mineAt[local]![placed] ?? 0) + 1
      }
      return
    }
    walk(pos + 1, mask, placed)
    walk(pos + 1, mask | (1 << pos), placed + 1)
  }
  walk(0, 0, 0)

  if (aborted || solAt.every((count) => count === 0)) return inexact(cells, bounds)

  const counts = new Set<number>()
  for (let count = 0; count < solAt.length; count++) if (solAt[count]) counts.add(count)
  return { cells, solAt, mineAt, exact: true, counts }
}

function countBounds(cellCount: number, constraints: Constraint[]): { min: number; max: number } {
  let min = 0
  let max = cellCount
  for (const constraint of constraints) {
    if (constraint.k > min) min = constraint.k
    const upper = cellCount - (constraint.cells.length - constraint.k)
    if (upper < max) max = upper
  }
  if (min > max) return { min: 0, max: cellCount }
  return { min, max }
}

function inexact(cells: number[], bounds: { min: number; max: number }): Component {
  const counts = new Set<number>()
  for (let count = bounds.min; count <= bounds.max; count++) counts.add(count)
  return {
    cells,
    solAt: new Uint32Array(0),
    mineAt: [],
    exact: false,
    counts,
  }
}

function reachableSums(components: Component[], skip: number, remaining: number): Uint8Array {
  let sums = new Uint8Array(remaining + 1)
  sums[0] = 1
  components.forEach((component, index) => {
    if (index === skip) return
    const next = new Uint8Array(remaining + 1)
    for (let sum = 0; sum <= remaining; sum++) {
      if (!sums[sum]) continue
      for (const count of component.counts) {
        if (sum + count <= remaining) next[sum + count] = 1
      }
    }
    sums = next
  })
  return sums
}

export type TrainingLesson = 'pattern' | 'count'

export type TrainingPosition = {
  revealed: Uint8Array
  flagged: Uint8Array
  lesson: TrainingLesson
  /** Hidden cells this deduction proves safe. The drill is these, not the rest of the board. */
  goalSafe: Uint8Array
  /** Hidden cells this deduction proves are mines. */
  goalMine: Uint8Array
}

function goalMasks(cellCount: number, step: { safe: number[]; mine: number[] }) {
  const goalSafe = new Uint8Array(cellCount)
  const goalMine = new Uint8Array(cellCount)
  for (const index of step.safe) goalSafe[index] = 1
  for (const index of step.mine) goalMine[index] = 1
  return { goalSafe, goalMine }
}

const MIN_GOALS = 3
const MAX_GOALS = 8

/**
 * Play obvious singles, then build a drill of several cells.
 * `pattern` chains shared-neighbor deductions. `count` waits for a mine-count
 * tiebreak: several local setups, only one fits the mines still left.
 * The returned flags are mines the singles already proved.
 */
export function findTrainingPosition(
  board: Board,
  start: number,
  focus: TrainingLesson,
): TrainingPosition | null {
  if (start < 0 || start >= board.mines.length) return null
  if (!solveFrom(board, [start]).solved) return null

  const n = board.mines.length
  const revealed = new Uint8Array(n)
  const knownMine = new Uint8Array(n)
  const table = neighborTable(board.width, board.height)

  const open = (index: number): boolean => {
    const stack = [index]
    while (stack.length) {
      const current = stack.pop()!
      if (revealed[current] || knownMine[current]) continue
      if (board.mines[current]) return false
      revealed[current] = 1
      if (board.counts[current] === 0) {
        for (const next of table[current]!) {
          if (knownMine[next]) return false
          if (!revealed[next]) stack.push(next)
        }
      }
    }
    return true
  }

  if (!open(start)) return null

  const applyFound = (found: { safe: number[]; mine: number[] }): boolean => {
    for (const mine of found.mine) {
      if (revealed[mine]) return false
      knownMine[mine] = 1
    }
    for (const safe of found.safe) {
      if (knownMine[safe]) return false
      if (!revealed[safe] && !open(safe)) return false
    }
    return true
  }

  let origin: { revealed: Uint8Array; flagged: Uint8Array } | null = null
  const goalSafe: number[] = []
  const goalMine: number[] = []

  for (let guard = 0; guard < n; guard++) {
    let hidden = 0
    for (let i = 0; i < n; i++) if (!revealed[i]) hidden++
    if (hidden === board.mineCount) return null

    const step = nextStep(board, revealed, knownMine, table)
    if (step === 'inconsistent' || step == null) return null
    if (step.kind === 'trivial') {
      if (!applyFound(step)) return null
      continue
    }

    if (focus === 'count') {
      if (step.kind === 'count') {
        const lesson = mineCountLesson(board, revealed, knownMine, table)
        const size = lesson ? lesson.safe.length + lesson.mine.length : 0
        if (lesson && size >= MIN_GOALS && size <= MAX_GOALS) {
          return {
            revealed: revealed.slice(),
            flagged: knownMine.slice(),
            lesson: 'count',
            ...goalMasks(n, lesson),
          }
        }
      }
      if (!applyFound(step)) return null
      continue
    }

    const pattern = step.kind === 'pattern' ? firstPattern(board, revealed, knownMine, table) : null
    if (pattern === 'inconsistent') return null
    const piece = pattern ?? (step.kind === 'count' ? null : step)
    if (!piece || piece.safe.length + piece.mine.length === 0) {
      if (!applyFound(step)) return null
      continue
    }
    const have = goalSafe.length + goalMine.length
    const pieceSize = piece.safe.length + piece.mine.length
    if (pieceSize > MAX_GOALS || (have > 0 && have + pieceSize > MAX_GOALS)) {
      if (have >= MIN_GOALS) break
      origin = null
      goalSafe.length = 0
      goalMine.length = 0
      if (!applyFound(piece)) return null
      continue
    }
    if (origin == null) origin = { revealed: revealed.slice(), flagged: knownMine.slice() }
    goalSafe.push(...piece.safe)
    goalMine.push(...piece.mine)
    if (goalSafe.length + goalMine.length >= MIN_GOALS) break
    if (!applyFound(piece)) return null
  }

  if (focus === 'count' || origin == null) return null
  const size = goalSafe.length + goalMine.length
  if (size < MIN_GOALS || size > MAX_GOALS) return null
  return {
    revealed: origin.revealed,
    flagged: origin.flagged,
    lesson: 'pattern',
    ...goalMasks(n, { safe: goalSafe, mine: goalMine }),
  }
}

/** The first shared-neighbor difference, not every one on the board. */
function firstPattern(
  board: Board,
  revealed: Uint8Array,
  knownMine: Uint8Array,
  table: number[][],
): { safe: number[]; mine: number[] } | 'inconsistent' | null {
  const built = buildConstraints(board, revealed, new Uint8Array(revealed.length), knownMine, table)
  if (built === 'inconsistent') return 'inconsistent'
  const all = built.filter((constraint) => constraint.k > 0 && constraint.k < constraint.cells.length)
  for (let i = 0; i < all.length; i++) {
    for (let j = 0; j < all.length; j++) {
      if (i === j) continue
      const a = all[i]!
      const b = all[j]!
      if (a.cells.length > b.cells.length) continue
      if (!isSubset(a.cells, b.cells)) continue
      if (a.cells.length === b.cells.length) {
        if (a.k !== b.k) return 'inconsistent'
        continue
      }
      const diffK = b.k - a.k
      const diff = difference(b.cells, a.cells)
      if (diffK < 0 || diffK > diff.length) return 'inconsistent'
      if (diffK !== 0 && diffK !== diff.length) continue
      return diffK === 0 ? { safe: diff, mine: [] } : { safe: [], mine: diff }
    }
  }
  return null
}

/**
 * Cells that stay ambiguous across local setups and become safe or mined only
 * because of how many mines are left on the board.
 */
function mineCountLesson(
  board: Board,
  revealed: Uint8Array,
  knownMine: Uint8Array,
  table: number[][],
): { safe: number[]; mine: number[] } | null {
  const n = revealed.length
  const unknown: number[] = []
  let known = 0
  for (let i = 0; i < n; i++) {
    if (knownMine[i]) known++
    else if (!revealed[i]) unknown.push(i)
  }
  const remaining = board.mineCount - known
  if (remaining < 0 || remaining > unknown.length || unknown.length === 0) return null

  const unknownSet = new Set(unknown)
  const frontier: number[] = []
  const frontierSet = new Set<number>()
  for (let i = 0; i < n; i++) {
    if (!revealed[i]) continue
    for (const next of table[i]!) {
      if (unknownSet.has(next) && !frontierSet.has(next)) {
        frontierSet.add(next)
        frontier.push(next)
      }
    }
  }
  const interior = unknown.filter((cell) => !frontierSet.has(cell))
  const built = buildConstraints(board, revealed, new Uint8Array(n), knownMine, table)
  if (built === 'inconsistent') return null
  const components = splitComponents(frontier, built)
  const analyses = components.map((component) => analyzeComponent(component.cells, component.constraints))
  if (!analyses.every((component) => component.exact)) return null

  const safe: number[] = []
  const mine: number[] = []
  let ambiguous = false
  for (let i = 0; i < analyses.length; i++) {
    const component = analyses[i]!
    let localSols = 0
    let localCounts = 0
    for (let count = 0; count < component.solAt.length; count++) {
      const solutions = component.solAt[count]!
      if (!solutions) continue
      localSols += solutions
      localCounts++
    }
    if (localSols < 2) continue
    ambiguous = true
    const others = reachableSums(analyses, i, remaining)
    const localMine = new Array<boolean>(component.cells.length).fill(true)
    const localSafe = new Array<boolean>(component.cells.length).fill(true)
    const globalMine = new Array<boolean>(component.cells.length).fill(true)
    const globalSafe = new Array<boolean>(component.cells.length).fill(true)
    let globalSaw = false
    for (let count = 0; count < component.solAt.length; count++) {
      const solutions = component.solAt[count]!
      if (!solutions) continue
      for (let local = 0; local < component.cells.length; local++) {
        const minesHere = component.mineAt[local]![count]!
        if (minesHere !== solutions) localMine[local] = false
        if (minesHere !== 0) localSafe[local] = false
      }
      if (!countIsPossible(count, others, remaining, interior.length)) continue
      globalSaw = true
      for (let local = 0; local < component.cells.length; local++) {
        const minesHere = component.mineAt[local]![count]!
        if (minesHere !== solutions) globalMine[local] = false
        if (minesHere !== 0) globalSafe[local] = false
      }
    }
    if (!globalSaw || localCounts < 2) continue
    for (let local = 0; local < component.cells.length; local++) {
      if (localMine[local] || localSafe[local]) continue
      if (globalMine[local]) mine.push(component.cells[local]!)
      else if (globalSafe[local]) safe.push(component.cells[local]!)
    }
  }

  if (ambiguous && interior.length > 0) {
    const allSums = reachableSums(analyses, -1, remaining)
    const possibleInterior = new Set<number>()
    for (let mines = 0; mines < allSums.length; mines++) {
      if (!allSums[mines]) continue
      const left = remaining - mines
      if (left >= 0 && left <= interior.length) possibleInterior.add(left)
    }
    if (possibleInterior.size === 1 && possibleInterior.has(0)) safe.push(...interior)
    else if (possibleInterior.size === 1 && possibleInterior.has(interior.length)) mine.push(...interior)
  }

  if (safe.length + mine.length === 0) return null
  return { safe, mine }
}

function nextStep(
  board: Board,
  revealed: Uint8Array,
  knownMine: Uint8Array,
  table: number[][],
): { kind: 'trivial' | TrainingLesson; safe: number[]; mine: number[] } | 'inconsistent' | null {
  const n = revealed.length
  const probe = (): {
    safe: number[]
    mine: number[]
    extraSafe: Uint8Array
    extraMine: Uint8Array
    markSafe: (index: number) => 'ok' | 'already' | 'inconsistent'
    markMine: (index: number) => 'ok' | 'already' | 'inconsistent'
  } => {
    const extraSafe = new Uint8Array(n)
    const extraMine = knownMine.slice()
    const safe: number[] = []
    const mine: number[] = []
    const markSafe = (index: number): 'ok' | 'already' | 'inconsistent' => {
      if (extraMine[index] || knownMine[index]) return 'inconsistent'
      if (revealed[index] || extraSafe[index]) return 'already'
      extraSafe[index] = 1
      safe.push(index)
      return 'ok'
    }
    const markMine = (index: number): 'ok' | 'already' | 'inconsistent' => {
      if (revealed[index] || extraSafe[index]) return 'inconsistent'
      if (extraMine[index]) return 'already'
      extraMine[index] = 1
      mine.push(index)
      return 'ok'
    }
    return { safe, mine, extraSafe, extraMine, markSafe, markMine }
  }

  const trivial = probe()
  const built = buildConstraints(board, revealed, trivial.extraSafe, trivial.extraMine, table)
  if (built === 'inconsistent') return 'inconsistent'
  for (const constraint of built) {
    const result = applyTrivial(constraint, trivial.markSafe, trivial.markMine)
    if (result === 'inconsistent') return 'inconsistent'
  }
  if (trivial.safe.length > 0 || trivial.mine.length > 0) return { kind: 'trivial', safe: trivial.safe, mine: trivial.mine }

  const subset = probe()
  const subsetBuilt = buildConstraints(board, revealed, subset.extraSafe, subset.extraMine, table)
  if (subsetBuilt === 'inconsistent') return 'inconsistent'
  const marked = applySubsets(subsetBuilt, subset.markSafe, subset.markMine)
  if (marked === 'inconsistent') return 'inconsistent'
  if (subset.safe.length > 0 || subset.mine.length > 0) return { kind: 'pattern', safe: subset.safe, mine: subset.mine }

  const frontier = deduceFrontier(board, revealed, knownMine, table)
  if (frontier === 'inconsistent') return 'inconsistent'
  if (frontier.safe.length > 0 || frontier.mine.length > 0) return { kind: 'count', ...frontier }

  const global = probe()
  const counted = applyGlobalEasy(board, revealed, global.extraSafe, global.extraMine, global.markSafe, global.markMine)
  if (counted === 'inconsistent') return 'inconsistent'
  if (global.safe.length > 0 || global.mine.length > 0) return { kind: 'count', safe: global.safe, mine: global.mine }
  return null
}

type Sourced = { cells: number[]; k: number; sources: number[] }

/**
 * Revealed numbers that force the next move. The cells they force stay hidden,
 * so the hint shows where to look and not what to click.
 */
export function patternHint(board: Board): number[] {
  const table = neighborTable(board.width, board.height)
  const sourced = sourcedConstraints(board, table)
  if (sourced === 'inconsistent') return []

  const trivial = smallestTrivial(sourced)
  if (trivial) return trivial

  const paired = smallestPair(sourced)
  if (paired === 'inconsistent') return []
  if (paired) return paired

  const counted = deduceFrontier(board, board.revealed, board.flagged, table)
  if (counted === 'inconsistent') return []
  const forced = [...counted.safe, ...counted.mine]
  if (forced.length === 0) return []
  return numbersAround(board, forced, table)
}

function sourcedConstraints(board: Board, table: number[][]): Sourced[] | 'inconsistent' {
  const constraints: Sourced[] = []
  for (let i = 0; i < board.revealed.length; i++) {
    if (!board.revealed[i]) continue
    const cells: number[] = []
    let k = board.counts[i]!
    for (const n of table[i]!) {
      if (board.flagged[n]) k--
      else if (!board.revealed[n]) cells.push(n)
    }
    if (k < 0 || k > cells.length) return 'inconsistent'
    if (cells.length === 0) continue
    cells.sort((a, b) => a - b)
    constraints.push({ cells, k, sources: [i] })
  }
  return constraints
}

function smallestTrivial(constraints: Sourced[]): number[] | null {
  let best: number[] | null = null
  for (const constraint of constraints) {
    if (constraint.k !== 0 && constraint.k !== constraint.cells.length) continue
    best = prefer(constraint.sources, best)
  }
  return best
}

function smallestPair(base: Sourced[]): number[] | null | 'inconsistent' {
  const all = base
    .filter((constraint) => constraint.k > 0 && constraint.k < constraint.cells.length)
    .map((constraint) => ({ ...constraint, sources: [...constraint.sources] }))
  const keys = new Set(all.map(constraintKey))
  let best: number[] | null = null

  for (let i = 0; i < all.length; i++) {
    for (let j = 0; j < all.length; j++) {
      if (i === j) continue
      const a = all[i]!
      const b = all[j]!
      if (a.cells.length > b.cells.length) continue
      if (!isSubset(a.cells, b.cells)) continue
      if (a.cells.length === b.cells.length) {
        if (a.k !== b.k) return 'inconsistent'
        continue
      }
      const diffK = b.k - a.k
      const diff = difference(b.cells, a.cells)
      if (diffK < 0 || diffK > diff.length) return 'inconsistent'
      if (diffK === 0 || diffK === diff.length) {
        best = prefer([...a.sources, ...b.sources], best)
        continue
      }
      if (all.length >= DERIVED_CAP) continue
      const derived = {
        cells: diff,
        k: diffK,
        sources: [...new Set([...a.sources, ...b.sources])],
      }
      const key = constraintKey(derived)
      if (keys.has(key)) continue
      keys.add(key)
      all.push(derived)
    }
  }
  return best
}

function numbersAround(board: Board, forced: number[], table: number[][]): number[] {
  const near = new Set<number>()
  for (const cell of forced) {
    for (const n of table[cell]!) if (board.revealed[n]) near.add(n)
  }
  if (near.size > 0) return [...near].sort((a, b) => a - b)
  const edge: number[] = []
  for (let i = 0; i < board.revealed.length; i++) {
    if (!board.revealed[i]) continue
    for (const n of table[i]!) {
      if (!board.revealed[n] && !board.flagged[n]) {
        edge.push(i)
        break
      }
    }
  }
  return edge
}

function prefer(sources: number[], best: number[] | null): number[] {
  const sorted = [...new Set(sources)].sort((a, b) => a - b)
  if (!best || sorted.length < best.length) return sorted
  if (sorted.length > best.length) return best
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i] !== best[i]) return sorted[i]! < best[i]! ? sorted : best
  }
  return best
}

function countIsPossible(count: number, others: Uint8Array, remaining: number, interior: number): boolean {
  const need = remaining - count
  if (need < 0) return false
  const lo = Math.max(0, need - interior)
  const hi = Math.min(need, others.length - 1)
  for (let other = lo; other <= hi; other++) if (others[other]) return true
  return false
}
