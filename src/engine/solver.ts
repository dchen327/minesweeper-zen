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
): { kind: 'trivial' | 'pattern' | 'count'; safe: number[]; mine: number[] } | 'inconsistent' | null {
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
  const n = board.mines.length
  if (start < 0 || start >= n) return null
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
  return stepsFrom(board, revealed, knownMine, table)
}

/** The steps left from the board's current position, or null if it needs a guess. */
export function solveRest(board: Board): SolveStep[] | null {
  const table = neighborTable(board.width, board.height)
  return stepsFrom(board, board.revealed.slice(), board.flagged.slice(), table)
}

function stepsFrom(board: Board, revealed: Uint8Array, knownMine: Uint8Array, table: number[][]): SolveStep[] | null {
  const n = board.mines.length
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
  const steps: SolveStep[] = []
  for (let guard = 0; guard < n; guard++) {
    let hidden = 0
    for (let i = 0; i < n; i++) if (!revealed[i]) hidden++
    if (hidden === board.mineCount) return steps

    const step = nextStep(board, revealed, knownMine, table)
    if (step === 'inconsistent' || step == null) return null
    let kind: SolveStepKind = step.kind === 'trivial' ? 'easy' : 'pattern'
    if (step.kind === 'count' && mineCountLesson(board, revealed, knownMine, table)) kind = 'count'
    steps.push({ kind, safe: step.safe, mine: step.mine, revealed: revealed.slice(), flagged: knownMine.slice() })

    for (const mine of step.mine) {
      if (revealed[mine]) return null
      knownMine[mine] = 1
    }
    for (const safe of step.safe) {
      if (knownMine[safe] || !open(safe)) return null
    }
  }
  return null
}

type Clue = Constraint & { at: number }

/** Search limit per proof. Past it, a claim counts as unproven. */
const PROOF_NODES = 20_000

/** Proof attempts per hint, so an odd position can't freeze the page. */
const PROOF_TRIES = 6_000

export interface Hint {
  /** Opened numbers to look at. */
  numbers: number[]
  /** True when the deduction also needs the mines left. */
  mineCount: boolean
}

/**
 * The fewest opened numbers that together prove one hidden cell safe. The cell
 * itself is left for the player to find. Unflagged mines are never assumed, so
 * the numbers that prove them are included. The exception is a deduction that
 * needs the mines left: there, mines the numbers already give away are taken as
 * counted, otherwise it would point at numbers all over the board.
 */
export function findHint(board: Board): Hint {
  const n = board.mines.length
  const table = neighborTable(board.width, board.height)
  const known = Uint8Array.from(board.flagged, (flag, i) => (flag && board.mines[i] ? 1 : 0))

  const readClues = () => {
    const clues: Clue[] = []
    for (let at = 0; at < n; at++) {
      if (!board.revealed[at]) continue
      const cells = table[at]!.filter((next) => !board.revealed[next] && !known[next])
      if (cells.length === 0) continue
      clues.push({ at, cells, k: board.counts[at]! - table[at]!.filter((next) => known[next]).length })
    }
    return clues
  }

  const clues = readClues()
  const edge = [...new Set(clues.flatMap((clue) => clue.cells))]
  const local = smallestProof(clues, edge.filter((cell) => !board.mines[cell]), board.mines)
  if (local) return { numbers: local.map((clue) => clue.at), mineCount: false }

  for (const cell of edge) {
    if (board.mines[cell] && findLayout(clues, cell, false, board.mines) === null) known[cell] = 1
  }
  const hidden = [...known.keys()].filter((cell) => !board.revealed[cell] && !known[cell])
  const total = { cells: hidden, k: hidden.filter((cell) => board.mines[cell]).length }
  const counted = smallestProof(readClues(), hidden.filter((cell) => !board.mines[cell]), board.mines, total)
  return counted ? { numbers: counted.map((clue) => clue.at), mineCount: true } : { numbers: [], mineCount: false }
}

/**
 * The fewest clues that prove any one of `targets` safe. A layout with a mine on
 * the target that fits the clues so far must break some other clue, and any proof
 * has to include one of the broken ones, so only those are worth adding.
 */
function smallestProof(clues: Clue[], targets: number[], mines: Uint8Array, total?: Constraint): Clue[] | null {
  const provable = targets.filter((target) => findLayout(clues, target, true, mines, total) === null)
  if (provable.length === 0) return null
  const reach = (used: Clue[]) => new Set(used.flatMap((clue) => clue.cells)).size

  let tries = 0
  let open = provable.map((target) => ({ target, used: [] as Clue[] }))
  while (open.length > 0 && tries < PROOF_TRIES) {
    let best: Clue[] | null = null
    const larger = new Map<string, { target: number; used: Clue[] }>()
    for (const { target, used } of open) {
      if (++tries > PROOF_TRIES) break
      const layout = findLayout(used, target, true, mines, total)
      if (layout === null) {
        if (!best || reach(used) < reach(best)) best = used
        continue
      }
      if (best || layout === 'unknown') continue
      const isMine = (cell: number) => layout.get(cell) ?? mines[cell] === 1
      for (const clue of clues) {
        if (clue.cells.filter(isMine).length === clue.k) continue
        const grown = [...used, clue].sort((x, y) => x.at - y.at)
        larger.set(`${target}:${grown.map(({ at }) => at).join()}`, { target, used: grown })
      }
    }
    if (best) return best
    open = [...larger.values()]
  }

  // Too long to search in full: start from every clue and drop what the proof can do without.
  let best: Clue[] | null = null
  for (const target of provable) {
    let used = clues
    for (const clue of clues) {
      const without = used.filter((other) => other !== clue)
      if (findLayout(without, target, true, mines, total) === null) used = without
    }
    if (!best || used.length < best.length) best = used
  }
  return best
}

/**
 * A mine layout that fits the clues with `target` set to `value`, or null when
 * there is none. Cells it leaves out keep their real value, and it stays close
 * to the real layout so few other clues break.
 */
function findLayout(
  clues: Constraint[],
  target: number,
  value: boolean,
  mines: Uint8Array,
  total?: Constraint,
): Map<number, boolean> | null | 'unknown' {
  const all = total ? [...clues, total] : clues
  let nodes = 0

  const fill = (layout: Map<number, boolean>): Map<number, boolean> | null | 'unknown' => {
    if (++nodes > PROOF_NODES) return 'unknown'
    for (let changed = true; changed; ) {
      changed = false
      for (const { cells, k } of all) {
        const free = cells.filter((cell) => !layout.has(cell))
        const need = k - cells.filter((cell) => layout.get(cell)).length
        if (need < 0 || need > free.length) return null
        if (free.length === 0 || (need !== 0 && need !== free.length)) continue
        for (const cell of free) layout.set(cell, need !== 0)
        changed = true
      }
    }
    for (const { cells } of clues) {
      const cell = cells.find((next) => !layout.has(next))
      if (cell == null) continue
      const real = mines[cell] === 1
      return fill(new Map(layout).set(cell, real)) ?? fill(new Map(layout).set(cell, !real))
    }
    if (total) {
      let need = total.k - total.cells.filter((cell) => layout.get(cell)).length
      const free = total.cells.filter((cell) => !layout.has(cell)).sort((x, y) => mines[y]! - mines[x]!)
      for (const cell of free) layout.set(cell, need-- > 0)
    }
    return layout
  }

  return fill(new Map([[target, value]]))
}

function countIsPossible(count: number, others: Uint8Array, remaining: number, interior: number): boolean {
  const need = remaining - count
  if (need < 0) return false
  const lo = Math.max(0, need - interior)
  const hi = Math.min(need, others.length - 1)
  for (let other = lo; other <= hi; other++) if (others[other]) return true
  return false
}
