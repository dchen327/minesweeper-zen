/** The header at its natural size, and the frame around the cells, in px. */
const HEADER_WIDTH = 408
const HEADER_HEIGHT = 68
const FRAME = 18

/**
 * How much to scale the header. It shrinks with a small board, since a header wider than
 * the board would leave gaps beside it, but never grows past its natural size.
 */
export function headerScale(cell: number, columns: number, baseCell: number): number {
  return Math.min(1, cell / baseCell, (cell * columns + FRAME) / HEADER_WIDTH)
}

/** The largest whole cell size at which the header and board both fit the given space. */
export function fitCell(
  width: number,
  height: number,
  columns: number,
  rows: number,
  min: number,
  baseCell: number,
): number {
  let cell = Math.floor(Math.min((width - FRAME) / columns, (height - FRAME) / rows))
  while (cell > min && cell * rows + FRAME + HEADER_HEIGHT * headerScale(cell, columns, baseCell) > height) cell--
  return Math.max(min, cell)
}

/** Unrounded size while the fingers are still moving. */
export function pinchVisualZoom(
  startZoom: number,
  startDist: number,
  dist: number,
  min: number,
  max: number,
): number {
  if (!(startDist > 0) || !(dist > 0)) return startZoom
  return Math.min(max, Math.max(min, startZoom * (dist / startDist)))
}

export function zoomFromPinch(
  startZoom: number,
  startDist: number,
  dist: number,
  min: number,
  max: number,
): number {
  if (!(startDist > 0) || !(dist > 0)) return startZoom
  const next = Math.round(startZoom * (dist / startDist))
  return Math.min(max, Math.max(min, next))
}

/** Keep the board point under a finger still while the cell size changes. */
export function scrollKeepingPoint(scroll: number, local: number, ratio: number): number {
  return (scroll + local) * ratio - local
}

/** Scroll so a point on the grid stays under the finger after the cells scale. */
export function scrollAfterZoom(
  scroll: number,
  gridOffset: number,
  origin: number,
  ratio: number,
  anchor: number,
): number {
  return scroll + gridOffset + origin * ratio - anchor
}
