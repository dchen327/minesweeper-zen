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

/** A fingertip lands below the cell you are looking at. Aim this far above the contact. */
export const TOUCH_AIM_LIFT = 8

export function touchAim(x: number, y: number): { x: number; y: number } {
  return { x, y: y - TOUCH_AIM_LIFT }
}

export type TouchCell = {
  revealed: boolean
  flagged: boolean
  count: number
}

/**
 * Tap a hidden cell to reveal it, unless it is flagged.
 * Tap a revealed number to chord. Long-press a hidden cell to toggle its flag.
 */
export function touchAction(cell: TouchCell, kind: 'tap' | 'long'): 'reveal' | 'flag' | 'chord' | 'none' {
  if (kind === 'long') return cell.revealed ? 'none' : 'flag'
  if (!cell.revealed) return cell.flagged ? 'none' : 'reveal'
  if (cell.count === 0) return 'none'
  return 'chord'
}
