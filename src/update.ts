/**
 * Moves the page onto a new version once one takes over. The new version has purged
 * the old one's cached files, so the page has to reload, but never during a game:
 * it waits until the board is between games.
 */
let waiting = false
let idle = false

function reloadIfReady() {
  if (waiting && idle) window.location.reload()
}

export function watchForUpdate(): void {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    waiting = true
    reloadIfReady()
  })
}

/** The game says whether a reload would interrupt anything. */
export function setIdle(value: boolean): void {
  idle = value
  reloadIfReady()
}
