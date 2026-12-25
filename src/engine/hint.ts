import { neighborTable, type Board } from './board'

/** An opened number, with the hidden cells around it and how many are mines. */
type Clue = {
  at: number
  /** Place in the list of clues, for keeping the search in a fixed order. */
  order: number
  cells: number[]
  k: number
}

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
  const clues = readClues(board, rightFlags(board))
  const edge = edgeOf(clues)
  const search = new LayoutSearch(clues, board.mines)
  const local = smallestProof(clues, edge.filter((cell) => !board.mines[cell]), search)
  if (local) return { numbers: local.map((clue) => clue.at), mineCount: false }

  const known = withProvenMines(board, clues, search)
  const hidden = hiddenCells(board, known)
  const left = readClues(board, known)
  const counted = smallestProof(left, hidden.filter((cell) => !board.mines[cell]), new LayoutSearch(left, board.mines, hidden))
  return counted ? { numbers: counted.map((clue) => clue.at), mineCount: true } : { numbers: [], mineCount: false }
}

/** Every cell that a pair of numbers settles through the cells they share, flagged mines aside. */
export function settledByPairs(board: Board): { safe: number[]; mine: number[] } {
  const clues = readClues(board, rightFlags(board))
  const safe = new Set<number>()
  const mine = new Set<number>()
  const { width } = board
  for (const a of clues) {
    for (const b of clues) {
      if (a === b || Math.abs((a.at % width) - (b.at % width)) > 2 || Math.abs(a.at - b.at) > 2 * width + 2) continue
      const shared = a.cells.filter((cell) => b.cells.includes(cell))
      if (shared.length === 0) continue
      const rest = b.cells.filter((cell) => !shared.includes(cell))
      const outside = a.cells.length - shared.length
      // The fewest and the most mines the shared cells can hold.
      const low = Math.max(0, a.k - outside, b.k - rest.length)
      const high = Math.min(shared.length, a.k, b.k)
      if (high === 0) for (const cell of shared) safe.add(cell)
      if (low === shared.length) for (const cell of shared) mine.add(cell)
      if (low === b.k) for (const cell of rest) safe.add(cell)
      if (b.k - high === rest.length) for (const cell of rest) mine.add(cell)
    }
  }
  return { safe: [...safe], mine: [...mine] }
}

function rightFlags(board: Board): Uint8Array {
  return Uint8Array.from(board.flagged, (flag, i) => (flag && board.mines[i] ? 1 : 0))
}

function edgeOf(clues: Clue[]): number[] {
  return [...new Set(clues.flatMap((clue) => clue.cells))]
}

/** The right flags, plus every mine the numbers already give away. */
function withProvenMines(board: Board, clues: Clue[], search: LayoutSearch): Uint8Array {
  const known = rightFlags(board)
  for (const cell of edgeOf(clues)) {
    if (board.mines[cell] && search.find(clues, cell, false) === 'none') known[cell] = 1
  }
  return known
}

function hiddenCells(board: Board, known: Uint8Array): number[] {
  const hidden: number[] = []
  for (let cell = 0; cell < board.mines.length; cell++) if (!board.revealed[cell] && !known[cell]) hidden.push(cell)
  return hidden
}

function readClues(board: Board, known: Uint8Array): Clue[] {
  const table = neighborTable(board.width, board.height)
  const clues: Clue[] = []
  for (let at = 0; at < board.mines.length; at++) {
    if (!board.revealed[at]) continue
    const cells: number[] = []
    let k = board.counts[at]!
    for (const next of table[at]!) {
      if (known[next]) k--
      else if (!board.revealed[next]) cells.push(next)
    }
    if (cells.length > 0) clues.push({ at, order: clues.length, cells, k })
  }
  return clues
}

/**
 * One step of showing that a cell is safe, directly where two numbers are enough
 * and otherwise by supposing it is a mine:
 * - `known`: mines the numbers already give away, for a hint that counts mines
 * - `count`: numbers that share no cells and need every mine left between them
 * - `overlap`: cells shared by two numbers, which hold enough of one's mines to fill the other
 * - `suppose`: the cell to try a mine on
 * - `safe` and `mine`: what a number then says about the cells it has left
 * - `broken`: the number that can no longer be right
 * - `stuck`: something breaks whichever way it goes on, with no single line to follow
 * - `answer`: the cells are safe
 */
export type HintStep = {
  kind: 'known' | 'count' | 'overlap' | 'suppose' | 'safe' | 'mine' | 'broken' | 'stuck' | 'answer'
  /** The number it follows from, or null when it is the mines left on the board. */
  at: number | null
  cells: number[]
  /** Mines the number still needs just before this step, and the cells it has left for them. */
  need: number
  free: number
  /** The numbers behind a `count`. */
  numbers?: number[]
}

/** The reasoning behind a hint, a step at a time. Empty when there is no hint. */
export function explainHint(board: Board, hint: Hint): HintStep[] {
  const { mines } = board
  let known = rightFlags(board)
  let clues = readClues(board, known)
  const steps: HintStep[] = []
  let total: Clue | null = null
  if (hint.mineCount) {
    const before = known
    known = withProvenMines(board, clues, new LayoutSearch(clues, mines))
    const given = [...known.keys()].filter((cell) => known[cell] && !before[cell])
    if (given.length > 0) steps.push({ kind: 'known', at: null, cells: given, need: 0, free: 0 })
    clues = readClues(board, known)
    const hidden = hiddenCells(board, known)
    total = { at: -1, order: -1, cells: hidden, k: hidden.filter((cell) => mines[cell]).length }
  }

  const numbers = new Set(hint.numbers)
  const used = clues.filter((clue) => numbers.has(clue.at))
  if (used.length === 0 && !total) return []
  const targets = (total ? total.cells : edgeOf(used)).filter((cell) => !mines[cell])
  const last = (cell: number): HintStep => ({ kind: 'answer', at: null, cells: [cell], need: 0, free: 0 })

  if (total) {
    const share = shareOut(used, total.k) ?? shareOut(clues, total.k)
    const taken = new Set(share?.flatMap((clue) => clue.cells))
    const rest = total.cells.filter((cell) => !taken.has(cell))
    if (share && rest.length > 0) {
      const count: HintStep = { kind: 'count', at: null, cells: [...taken], need: total.k, free: 0, numbers: share.map((clue) => clue.at) }
      return [...steps, count, { ...last(rest[0]!), cells: rest }]
    }
  }

  if (!total) {
    const direct = directly(used)
    if (direct) return direct
  }

  // The hinted numbers are the fewest, but a line of reasoning may need a few more.
  for (const from of [used, clues]) {
    const all = total ? [...from, total] : from
    let best: HintStep[] | null = null
    let answer = -1
    for (const target of targets) {
      const line = contradiction(all, target)
      if (!line || (best && line.length >= best.length)) continue
      best = line
      answer = target
    }
    if (best) return [...steps, ...best, last(answer)]
  }

  const search = new LayoutSearch(clues, mines, total?.cells ?? null)
  const target = targets.find((cell) => search.find(used, cell, true) === 'none')
  if (target == null) return []
  return [...steps, { ...last(target), kind: 'suppose' }, { ...last(target), kind: 'stuck', cells: [] }, last(target)]
}

/** The way a player sees it: a number that is full, or that another number fills through the cells they share. */
function directly(clues: Clue[]): HintStep[] | null {
  const safe = (at: number, cells: number[]): HintStep => ({ kind: 'answer', at, cells, need: 0, free: cells.length })
  const full = clues.find((clue) => clue.k === 0)
  if (full) return [safe(full.at, full.cells)]
  let best: HintStep[] | null = null
  let fewest = Infinity
  for (const from of clues) {
    for (const to of clues) {
      const shared = from.cells.filter((cell) => to.cells.includes(cell))
      const rest = to.cells.filter((cell) => !shared.includes(cell))
      const outside = from.cells.length - shared.length
      if (from === to || rest.length === 0 || from.k - outside !== to.k || outside >= fewest) continue
      fewest = outside
      best = [{ kind: 'overlap', at: from.at, cells: shared, need: from.k, free: from.cells.length }, safe(to.at, rest)]
    }
  }
  return best
}

/** The fewest numbers that share no cells and need exactly `mines` between them. */
function shareOut(clues: Clue[], mines: number): Clue[] | null {
  const useful = clues.filter((clue) => clue.k > 0).sort((a, b) => b.k - a.k)
  const taken = new Set<number>()
  const picked: Clue[] = []
  let best: Clue[] | null = null
  let nodes = 0
  const pick = (from: number, left: number): void => {
    if (left === 0) {
      best = [...picked]
      return
    }
    for (let at = from; at < useful.length; at++) {
      const clue = useful[at]!
      // They are in order of need, so no later number can do better.
      if (++nodes > PROOF_NODES || (best && picked.length + Math.ceil(left / clue.k) >= best.length)) return
      if (clue.k > left || clue.cells.some((cell) => taken.has(cell))) continue
      for (const cell of clue.cells) taken.add(cell)
      picked.push(clue)
      pick(at + 1, left - clue.k)
      picked.pop()
      for (const cell of clue.cells) taken.delete(cell)
    }
  }
  pick(0, mines)
  return best
}

/** Follows a mine on `target` from number to number until one breaks, or null if none does. */
function contradiction(clues: Clue[], target: number): HintStep[] | null {
  const value = new Map([[target, true]])
  /** The number behind each step so far, and the earlier steps it rests on. */
  const line: { clue: Clue; causes: number[] }[] = []
  /** The step that settled each cell. The supposed mine came before them all. */
  const settledBy = new Map([[target, -1]])

  for (;;) {
    let next: { clue: Clue; causes: number[]; step: HintStep } | null = null
    for (const clue of clues) {
      const step = read(clue, value)
      if (!step) continue
      // Being full rests on the mines around a number, and running out of room on the safe cells.
      const full = step.need <= 0
      const causes = clue.cells.filter((cell) => value.get(cell) === full).map((cell) => settledBy.get(cell)!)
      if (step.kind === 'broken') return retell(clue, causes)
      // Few cells at a time are easier to follow.
      if (!next || step.free < next.step.free) next = { clue, causes, step }
    }
    if (!next) return null
    for (const cell of next.step.cells) {
      value.set(cell, next.step.kind === 'mine')
      settledBy.set(cell, line.length)
    }
    line.push(next)
  }

  /** Tells the line again with only the steps its ending rests on. */
  function retell(ending: Clue, causes: number[]): HintStep[] {
    const keep = new Set<number>()
    const open = [...causes]
    while (open.length) {
      const at = open.pop()!
      if (at < 0 || keep.has(at)) continue
      keep.add(at)
      open.push(...line[at]!.causes)
    }
    const steps: HintStep[] = [{ kind: 'suppose', at: null, cells: [target], need: 0, free: 0 }]
    const known = new Map([[target, true]])
    for (const clue of [...line.filter((_, at) => keep.has(at)).map((step) => step.clue), ending]) {
      const step = read(clue, known)
      if (!step) continue
      steps.push(step)
      if (step.kind === 'broken') break
      for (const cell of step.cells) known.set(cell, step.kind === 'mine')
    }
    return steps
  }
}

/** What a number says about the cells it has left, or null while it leaves a choice. */
function read({ at, cells, k }: Clue, value: ReadonlyMap<number, boolean>): HintStep | null {
  const left = cells.filter((cell) => !value.has(cell))
  const need = k - cells.filter((cell) => value.get(cell)).length
  const free = left.length
  const from = { at: at < 0 ? null : at, need, free }
  if (need < 0 || need > free) return { ...from, kind: 'broken', cells: [] }
  if (free === 0 || (need !== 0 && need !== free)) return null
  return { ...from, kind: need === 0 ? 'safe' : 'mine', cells: left }
}

/**
 * The fewest clues that prove any one of `targets` safe. A layout with a mine on
 * the target that fits the clues so far must break some other clue, and any proof
 * has to include one of the broken ones, so only those are worth adding.
 */
function smallestProof(clues: Clue[], targets: number[], search: LayoutSearch): Clue[] | null {
  const provable = targets.filter((target) => search.find(clues, target, true) === 'none')
  if (provable.length === 0) return null
  const reach = (used: Clue[]) => new Set(used.flatMap((clue) => clue.cells)).size

  let tries = 0
  let open = provable.map((target) => ({ target, used: [] as Clue[] }))
  while (open.length > 0 && tries < PROOF_TRIES) {
    let best: Clue[] | null = null
    const larger = new Map<string, { target: number; used: Clue[] }>()
    for (const { target, used } of open) {
      if (++tries > PROOF_TRIES) break
      const layout = search.find(used, target, true)
      if (layout === 'none') {
        if (!best || reach(used) < reach(best)) best = used
        continue
      }
      if (best || layout === 'unknown') continue
      for (const clue of search.broken()) {
        const grown = [...used, clue].sort((x, y) => x.order - y.order)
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
      if (search.find(without, target, true) === 'none') used = without
    }
    if (!best || used.length < best.length) best = used
  }
  return best
}

const UNSET = 2

/**
 * Looks for a mine layout that fits some of the clues with one cell set. Cells it
 * leaves out keep their real value, and it stays close to the real layout so few
 * other clues break. Only clues tied to that cell are looked at, since the real
 * layout always fits the rest. With `counted`, the mines among those cells must
 * also come out right, which ties everything together.
 */
class LayoutSearch {
  private readonly mines: Uint8Array
  private readonly counted: number[] | null
  private readonly around: Clue[][] = []
  /** 1 for a mine, 0 for safe, UNSET for cells not decided. */
  private readonly value: Uint8Array
  private readonly set: number[] = []
  private readonly inUse: Uint8Array
  /** Mines still to place and cells still to decide, for each clue in use. */
  private readonly need: Int32Array
  private readonly free: Int32Array
  /** How far a found layout is off each clue. Zero between uses. */
  private readonly extra: Int32Array
  private countedMines = 0
  private countedNeed = 0
  private countedFree = 0
  private readonly isCounted: Uint8Array
  private active: Clue[] = []
  private nodes = 0

  constructor(clues: Clue[], mines: Uint8Array, counted: number[] | null = null) {
    this.mines = mines
    this.counted = counted
    this.value = new Uint8Array(mines.length).fill(UNSET)
    this.isCounted = new Uint8Array(mines.length)
    for (const cell of counted ?? []) {
      this.isCounted[cell] = 1
      this.countedMines += mines[cell]!
    }
    for (let cell = 0; cell < mines.length; cell++) this.around.push([])
    for (const clue of clues) for (const cell of clue.cells) this.around[cell]!.push(clue)
    this.inUse = new Uint8Array(clues.length)
    this.need = new Int32Array(clues.length)
    this.extra = new Int32Array(clues.length)
    this.free = new Int32Array(clues.length)
  }

  find(used: Clue[], target: number, mine: boolean): 'found' | 'none' | 'unknown' {
    this.undo(0)
    for (const clue of this.active) this.inUse[clue.order] = 0
    this.nodes = 0
    this.active = this.counted ? used : this.tiedTo(used, target)
    for (const clue of this.active) {
      this.inUse[clue.order] = 1
      this.need[clue.order] = clue.k
      this.free[clue.order] = clue.cells.length
    }
    if (this.counted) {
      this.countedNeed = this.countedMines
      this.countedFree = this.counted.length
      if (!this.spread(0)) return 'none'
      for (const clue of used) if (!this.settle(clue)) return 'none'
    }
    if (this.value[target] !== UNSET) {
      if ((this.value[target] === 1) !== mine) return 'none'
    } else if (!this.decide(target, mine ? 1 : 0)) return 'none'
    return this.fill(0)
  }

  /** The clues the layout just found does not fit. */
  broken(): Clue[] {
    const { extra, value, mines } = this
    const touched: Clue[] = []
    for (const cell of this.set) {
      const change = value[cell]! - mines[cell]!
      if (change === 0) continue
      for (const clue of this.around[cell]!) {
        touched.push(clue)
        extra[clue.order]! += change
      }
    }
    const out: Clue[] = []
    for (const clue of touched) {
      if (extra[clue.order] === 0) continue
      extra[clue.order] = 0
      out.push(clue)
    }
    return out.sort((a, b) => a.order - b.order)
  }

  private tiedTo(used: Clue[], target: number): Clue[] {
    for (const clue of used) this.inUse[clue.order] = 1
    const tied: Clue[] = []
    const visit = (cell: number) => {
      for (const clue of this.around[cell]!) {
        if (!this.inUse[clue.order]) continue
        this.inUse[clue.order] = 0
        tied.push(clue)
      }
    }
    visit(target)
    for (let at = 0; at < tied.length; at++) for (const cell of tied[at]!.cells) visit(cell)
    for (const clue of used) this.inUse[clue.order] = 0
    return tied.sort((a, b) => a.order - b.order)
  }

  private fill(from: number): 'found' | 'none' | 'unknown' {
    if (++this.nodes > PROOF_NODES) return 'unknown'
    for (let at = from; at < this.active.length; at++) {
      const clue = this.active[at]!
      if (this.free[clue.order] === 0) continue
      const cell = clue.cells.find((next) => this.value[next] === UNSET)!
      const before = this.set.length
      const real = this.mines[cell]!
      for (const value of [real, 1 - real]) {
        const result = this.decide(cell, value) ? this.fill(at) : ++this.nodes > PROOF_NODES ? 'unknown' : 'none'
        if (result !== 'none') return result
        this.undo(before)
      }
      return 'none'
    }
    if (this.counted) {
      // Any cells will do for the mines that are left, so real mines come first.
      let need = this.countedNeed
      for (const real of [1, 0]) {
        for (const cell of this.counted) {
          if (this.value[cell] !== UNSET || this.mines[cell] !== real) continue
          const mine = need > 0 ? 1 : 0
          need -= mine
          // A cell that keeps its real value reads the same left out.
          if (mine === real) continue
          this.put(cell, mine)
        }
      }
    }
    return 'found'
  }

  /** Sets a cell and everything that follows from it. False when that breaks a clue. */
  private decide(cell: number, value: number): boolean {
    const from = this.set.length
    this.put(cell, value)
    return this.spread(from)
  }

  private spread(from: number): boolean {
    for (let at = from; ; at++) {
      if (this.counted && !this.settleCounted()) return false
      if (at >= this.set.length) return true
      for (const clue of this.around[this.set[at]!]!) if (this.inUse[clue.order] && !this.settle(clue)) return false
    }
  }

  private settle({ order, cells }: Clue): boolean {
    const need = this.need[order]!
    const free = this.free[order]!
    if (need < 0 || need > free) return false
    if (free === 0 || (need !== 0 && need !== free)) return true
    for (const cell of cells) if (this.value[cell] === UNSET) this.put(cell, need === 0 ? 0 : 1)
    return true
  }

  private settleCounted(): boolean {
    const { countedNeed: need, countedFree: free } = this
    if (need < 0 || need > free) return false
    if (free === 0 || (need !== 0 && need !== free)) return true
    for (const cell of this.counted!) if (this.value[cell] === UNSET) this.put(cell, need === 0 ? 0 : 1)
    return true
  }

  private put(cell: number, value: number): void {
    this.value[cell] = value
    this.set.push(cell)
    this.tally(cell, value, -1)
  }

  private undo(to: number): void {
    while (this.set.length > to) {
      const cell = this.set.pop()!
      this.tally(cell, this.value[cell]!, 1)
      this.value[cell] = UNSET
    }
  }

  private tally(cell: number, value: number, by: 1 | -1): void {
    for (const { order } of this.around[cell]!) {
      this.free[order]! += by
      this.need[order]! += by * value
    }
    if (this.isCounted[cell]) {
      this.countedFree += by
      this.countedNeed += by * value
    }
  }
}
