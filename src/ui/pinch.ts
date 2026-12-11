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
