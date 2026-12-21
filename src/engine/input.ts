export type HoverCell = {
  revealed: boolean
  /** Adjacent mine count. Only meaningful when revealed. */
  count: number
}

/**
 * Space acts on the hovered cell.
 * Hidden → toggle flag. Revealed number → chord. Blank or key-repeat → nothing.
 */
export function spaceAction(cell: HoverCell | null, repeat: boolean): 'flag' | 'chord' | 'none' {
  if (repeat || cell == null) return 'none'
  if (!cell.revealed) return 'flag'
  if (cell.count === 0) return 'none'
  return 'chord'
}

export type TouchCell = {
  revealed: boolean
  flagged: boolean
  marked: boolean
  count: number
}

/**
 * Tap a hidden cell to reveal it. A flag or question mark cycles instead.
 * Tap a revealed number to chord. Long-press a hidden cell to cycle its mark.
 */
export function touchAction(cell: TouchCell, kind: 'tap' | 'long'): 'reveal' | 'flag' | 'chord' | 'none' {
  if (kind === 'long') return cell.revealed ? 'none' : 'flag'
  if (!cell.revealed) return cell.flagged || cell.marked ? 'flag' : 'reveal'
  if (cell.count === 0) return 'none'
  return 'chord'
}
