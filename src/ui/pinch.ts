/** The largest whole cell size that fits a board in the given space. */
export function fitCell(width: number, height: number, columns: number, rows: number, min: number): number {
  return Math.max(min, Math.floor(Math.min(width / columns, height / rows)))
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
