import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { flagCount, neighborTable } from '../engine/board'
import { generate, type GenerateRequest, type GenerateResult } from '../engine/generator'
import type { TrainingRequest, TrainingResult } from '../engine/generator.worker'
import { findTraining, type TrainingKind } from '../engine/training'
import { spaceAction, touchAction } from '../engine/input'
import { finishedCells, type Practice } from '../engine/focus'
import { explainHint, findHint, type Hint, type HintStep } from '../engine/hint'
import { placeMines } from '../engine/placement'
import { mulberry32, randomSeed } from '../engine/rng'
import { configFromPreset, trainingConfig, type PresetName } from '../presets'
import { MAX_SECONDS, ZOOM_BASE, ZOOM_MAX_TOUCH, ZOOM_MIN, clampZoom, loadSave, recordBest, recordScore, writeSave, type BestLists, type BestTimes, type SaveData } from '../storage'
import { Board } from './Board'
import { Dialog } from './Dialog'
import { HintNote, introText, stepText, trialsOf } from './HintNote'
import { Header } from './Header'
import { LeaderboardDialog } from './Leaderboard'
import {
  NotTopError,
  cachedTop,
  confirmWin,
  loadClaim,
  loadOpenRun,
  looksTop,
  pauseRun,
  prefetchLeaderboards,
  resumeRun,
  saveClaim,
  saveOpenRun,
  startRun,
  type Proof,
  withdrawRun,
  type ConfirmedWin,
} from './leaderboard'
import { TopScoreDialog } from './TopScore'
import { loadGame, writeClock, writeGame } from './gameSave'
import { initialState, reducer, type Phase } from './reducer'
import { fitCell, headerScale, pinchVisualZoom, scrollAfterZoom } from './pinch'
import { SettingsTray, type TrainingChoice } from './SettingsTray'
import { playCue, unlockSound } from './sound'
import type { Mood } from './Face'
import { setIdle } from '../update'

/** Fit is for a mouse and a big window. On a phone it would make cells too small to tap. */
const FIT_MEDIA = '(hover: hover) and (pointer: fine)'
const LONG_PRESS_MS = 450
const TOUCH_SLOP = 12
/** Everything beside the board across a phone's screen. */
const PANEL_SIDES = 60
const TRAINING_BUDGET_MS = 1500
const GENERATE_BUDGET_MS = 1500
/** A board is nearly always found well within this, before a worker could even load. */
const QUICK_BUDGET_MS = 100
const GENERATE_WORKERS = 4
/** Training deals race this many searches, and the first one found wins. */
const TRAINING_WORKERS = 4
/** Kept short because it blocks the page. */
const FALLBACK_BUDGET_MS = 600
/** How long past its budget a worker may go before it counts as stalled. */
const WORKER_GRACE_MS = 2500

type Stoppable = { terminate: () => void }

type PrefetchSlot = {
  kind: TrainingKind
  race: Stoppable | null
  result: TrainingResult | null
  waiter: ((result: TrainingResult) => void) | null
}

/** Exactly one of `onResult` or `onFail` runs, and `onFail` covers load errors and stalls. */
function startWorker<T>(request: unknown, budgetMs: number, onResult: (data: T) => void, onFail: () => void): Stoppable {
  let worker: Worker
  try {
    worker = new Worker(new URL('../engine/generator.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    const timer = window.setTimeout(onFail, 0)
    return { terminate: () => window.clearTimeout(timer) }
  }
  let done = false
  const finish = (then: () => void) => {
    if (done) return
    done = true
    window.clearTimeout(timer)
    worker.terminate()
    then()
  }
  const timer = window.setTimeout(() => finish(onFail), budgetMs + WORKER_GRACE_MS)
  worker.onmessage = (event: MessageEvent<T>) => finish(() => onResult(event.data))
  worker.onerror = (event) => {
    event.preventDefault()
    finish(onFail)
  }
  worker.onmessageerror = () => finish(onFail)
  worker.postMessage(request)
  return worker
}

/** Training plays at Expert size when Expert was the last board picked, otherwise Intermediate. */
function trainingKindOf(save: SaveData): TrainingKind {
  const phone = !window.matchMedia(FIT_MEDIA).matches && window.innerWidth < 600 && window.innerHeight > window.innerWidth
  return {
    config: trainingConfig(save.last.preset === 'expert' ? 'expert' : 'intermediate', phone),
    practice: save.practice,
  }
}

function sameKind(a: TrainingKind, b: TrainingKind): boolean {
  return a.practice === b.practice && a.config.width === b.config.width && a.config.mines === b.config.mines
}

/** With question marks on, how long a flag in training waits for another click before it counts. */
const FLAG_HOLD_MS = 600

/** A loss keeps the clock running, since it can still be taken back. */
const clockRuns = (phase: Phase) => phase === 'playing' || phase === 'lost'

export function Game() {
  const saved = useRef(loadSave())
  const resumed = useRef(loadGame())
  const [state, dispatch] = useReducer(reducer, undefined, () => {
    if (resumed.current) return resumed.current
    return saved.current.training
      ? { ...initialState(trainingKindOf(saved.current).config), phase: 'generating' as const }
      : initialState(saved.current.last)
  })
  const [zoom, setZoom] = useState(saved.current.zoom)
  const zoomRef = useRef(zoom)
  const [fit, setFit] = useState(saved.current.fit)
  const [theme, setTheme] = useState(saved.current.theme)

  // On the root element, so the page behind the board and the phone's status bar match.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme[theme.mode]
    const page = getComputedStyle(document.documentElement).getPropertyValue('--page').trim()
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page)
  }, [theme])
  const trainingOn = resumed.current ? resumed.current.drill != null : saved.current.training
  const [training, setTraining] = useState(trainingOn)
  const trainingRef = useRef(trainingOn)
  const [sound, setSound] = useState(saved.current.sound)
  const [leaderboardOpen, setLeaderboardOpen] = useState(false)
  /** The leaderboard run of a game picked up again after a reload. */
  const openRun = useRef(resumed.current && !resumed.current.drill && resumed.current.phase !== 'won' ? loadOpenRun() : null)
  /** Set when a win makes the global top 10, so the player can add their name. */
  const [topScore, setTopScore] = useState<{ id: string; preset: PresetName; seconds: number; run: Promise<ConfirmedWin> } | null>(
    null,
  )
  /** The name form can be dismissed and reopened from the banner until the score is saved. */
  const [topScoreOpen, setTopScoreOpen] = useState(false)
  const [topScoreSaved, setTopScoreSaved] = useState(false)
  /** Why a win cannot go on the leaderboard, so a missing prompt is never a mystery. */
  const [unranked, setUnranked] = useState<string | null>(null)
  const undoneRef = useRef(openRun.current?.undone ?? false)
  /** Server-timed run for the current game; the leaderboard trusts only the server's clock. */
  const runRef = useRef<Promise<string> | null>(openRun.current?.run ? Promise.resolve(openRun.current.run) : null)
  const [marks, setMarks] = useState(saved.current.marks)
  const [autocomplete, setAutocomplete] = useState(saved.current.autocomplete)
  const [practice, setPractice] = useState(saved.current.practice)
  /** What to play for the player after each training move, if anything. */
  const playRef = useRef<Practice | undefined>(undefined)
  playRef.current = autocomplete ? practice : undefined
  const marksRef = useRef(marks)
  marksRef.current = marks
  const [best, setBest] = useState<BestTimes>(saved.current.best)
  const [scores, setScores] = useState<BestLists>(saved.current.scores)
  const [newBest, setNewBest] = useState<number | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** A new game waiting for the player to agree to give up the current one. */
  const [ask, setAsk] = useState<{ at: number; start: () => void } | null>(null)
  const asking = ask != null && state.phase === 'playing'
  const [faceDown, setFaceDown] = useState(false)
  const [surprised, setSurprised] = useState(false)
  const [pressed, setPressed] = useState<ReadonlySet<number>>(() => new Set())
  const [showWait, setShowWait] = useState(false)
  const [hint, setHint] = useState<Hint | null>(null)
  /** The hint's reasoning, in training, and how many of its steps are showing. */
  const [reasons, setReasons] = useState<{ steps: HintStep[]; shown: number } | null>(null)
  const told = useMemo(() => reasons?.steps.slice(0, reasons.shown) ?? [], [reasons])
  const step = told[told.length - 1]
  const pattern = useMemo(() => {
    const numbers = new Set(hint?.numbers)
    for (const { at, numbers: more } of told) {
      if (at != null) numbers.add(at)
      for (const number of more ?? []) numbers.add(number)
    }
    return numbers
  }, [hint, told])
  const trials = useMemo(() => trialsOf(told), [told])

  const stateRef = useRef(state)
  stateRef.current = state
  const saveRef = useRef<SaveData>(saved.current)
  const tokenRef = useRef(0)
  const workersRef = useRef<Stoppable[]>([])
  const prefetchRef = useRef<PrefetchSlot | null>(null)
  const hoverRef = useRef<number | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const touchLock = useRef(0)
  const gesture = useRef({ left: false, right: false, middle: false, chord: false, acted: false, fromBoard: false })
  // A win restored from storage was already scored before the page closed.
  const scored = useRef<number | null>(resumed.current?.phase === 'won' ? resumed.current.endedAt : null)
  /** The personal times from before this win, in case the server corrects its time. */
  const beforeWin = useRef<{ best: BestTimes; scores: BestLists } | null>(null)
  const bestRef = useRef(best)
  bestRef.current = best
  const modalRef = useRef(false)

  const { config, phase, board, startedAt, endedAt, pendingClick, failure } = state
  modalRef.current = settingsOpen || asking || failure || leaderboardOpen || (topScore != null && topScoreOpen)

  useEffect(() => {
    if (phase !== 'generating') {
      setShowWait(false)
      return
    }
    const id = window.setTimeout(() => setShowWait(true), 150)
    return () => window.clearTimeout(id)
  }, [phase])

  useEffect(() => {
    if (trainingRef.current) return
    if (phase !== 'won' || startedAt == null || endedAt == null) return
    if (scored.current != null) return
    scored.current = endedAt
    const seconds = Math.min(MAX_SECONDS, Math.floor((endedAt - startedAt) / 1000))
    const preset = config.preset
    const run = runRef.current
    runRef.current = null
    saveOpenRun(null)
    // Every mine had been seen, so the time says nothing and is kept nowhere.
    if (undoneRef.current) {
      beforeWin.current = null
      setUnranked('Time not saved: the board was shown')
      return
    }
    if (!run) setUnranked('Not ranked: the page was reloaded mid-game')
    else void offerTopScore(run, preset, seconds)
    beforeWin.current = { best: bestRef.current, scores: saveRef.current.scores }
    recordWin(preset, seconds)
  }, [phase, startedAt, endedAt, config.preset])

  useEffect(() => {
    writeGame(state)
  }, [state])

  useEffect(() => {
    if (!clockRuns(phase) || training) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') writeClock(stateRef.current)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [phase, training])

  // A new version may reload the page only between games. Training has no waiting
  // board, so there the moment is while the next one is being dealt.
  useEffect(() => {
    setIdle((phase === 'ready' || (training && phase === 'generating')) && !settingsOpen && !leaderboardOpen)
  }, [phase, training, settingsOpen, leaderboardOpen])

  useEffect(() => {
    setHint(null)
    setReasons(null)
  }, [board])

  useEffect(() => {
    if (!state.held) return
    const timer = window.setTimeout(
      () => dispatch({ type: 'release', now: Date.now(), play: playRef.current }),
      FLAG_HOLD_MS,
    )
    return () => window.clearTimeout(timer)
  }, [board, state.held])

  // On a phone the hinted numbers can be on a part of the board that is scrolled away.
  useEffect(() => {
    const field = gridRef.current?.closest('.field')
    if (!field || (pattern.size === 0 && trials.size === 0)) return
    const view = field.getBoundingClientRect()
    const now = field.querySelectorAll('.cell.current, .cell.trial.answer')
    const away = [...(now.length > 0 ? now : field.querySelectorAll('.cell.pattern, .cell.trial'))].find((cell) => {
      const box = cell.getBoundingClientRect()
      return box.left < view.left || box.right > view.right || box.top < view.top || box.bottom > view.bottom
    })
    away?.scrollIntoView({ block: 'center', inline: 'center' })
  }, [pattern, trials])

  useEffect(() => {
    prefetchLeaderboards()
    const claim = loadClaim()
    if (claim && resumed.current?.phase === 'won') showTopScore(claim.run, claim.preset, claim.seconds, confirmTime(claim.run, claim.preset, claim.seconds))
    else saveClaim(null)
    if (!openRun.current) {
      saveOpenRun(null)
      return
    }
    const run = openRun.current.run
    if (!run || !resumed.current || !clockRuns(resumed.current.phase)) return
    // Closing the page paused the server clock. That request can land after this one,
    // so ask again shortly, or the clock would stay stopped for the rest of the game.
    // Reloaded in a background tab, the game is still paused: say so, in case the old page
    // could not, and leave the return to the visibility handler.
    if (document.visibilityState === 'hidden') pauseRun(run, movesMade())
    else resumeRun(run, movesMade, syncClock())
    const timer = window.setTimeout(() => {
      if (clockRuns(stateRef.current.phase) && document.visibilityState === 'visible') resumeRun(run, movesMade, syncClock())
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!resumed.current) {
      if (trainingRef.current) dealTraining()
      return
    }
    const trainingOn = resumed.current.drill != null
    if (trainingOn !== saved.current.training) persist({ training: trainingOn })
    if (trainingOn) prefetchTraining(trainingKindOf(saveRef.current))
  }, [])

  useEffect(() => {
    // A page can load in a background tab, where the game waits until it is looked at.
    let hiddenAt: number | null = document.visibilityState === 'hidden' ? Date.now() : null
    function onHide() {
      // Closing a tab that was already hidden must not count the time away as played.
      if (hiddenAt == null) {
        hiddenAt = Date.now()
        writeGame(stateRef.current)
      }
      if (runRef.current && clockRuns(stateRef.current.phase)) {
        const moves = movesMade()
        void runRef.current.then((run) => pauseRun(run, moves))
      }
    }
    function onShow() {
      if (hiddenAt == null) return
      const away = Date.now() - hiddenAt
      hiddenAt = null
      if (away > 0 && clockRuns(stateRef.current.phase)) dispatch({ type: 'pause', ms: away })
      if (runRef.current && clockRuns(stateRef.current.phase)) {
        const sync = syncClock()
        void runRef.current.then((run) => resumeRun(run, movesMade, sync))
      }
    }
    function onVisibility() {
      if (document.visibilityState === 'hidden') onHide()
      else onShow()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onHide)
    }
  }, [])

  useEffect(() => {
    if (!sound) return
    const unlock = () => unlockSound()
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('touchend', unlock, true)
    return () => {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('touchend', unlock, true)
    }
  }, [sound])

  const heard = useRef({ phase, open: 0, flags: 0 })
  useEffect(() => {
    const before = heard.current
    let open = 0
    if (board) for (let i = 0; i < board.revealed.length; i++) open += board.revealed[i]!
    const flags = board ? flagCount(board) : 0
    heard.current = { phase, open, flags }
    if (!sound) return
    if (phase === 'won' && before.phase === 'playing') playCue('win')
    else if (phase === 'lost' && before.phase === 'playing') playCue('lose')
    else if (phase === 'playing' && before.phase === 'playing') {
      if (open > before.open) playCue(open - before.open > 1 ? 'flood' : 'reveal')
      else if (flags !== before.flags) playCue('flag')
    }
  }, [board, phase, sound])

  const drillSolved = training && phase === 'won'
  const canUndo = phase === 'lost' && state.previous != null
  const [boardShown, setBoardShown] = useState(false)
  const covered = phase === 'lost' && !boardShown
  /** The question after a loss is open, and the timer runs on until it is answered. */
  const undoOpen = covered && canUndo

  useEffect(() => {
    if (phase !== 'lost') setBoardShown(false)
  }, [phase])

  useLayoutEffect(() => {
    if (!canUndo || covered) return
    const grid = gridRef.current
    const field = grid?.closest('.field')
    const button = field?.querySelector(':scope > .undo-mid')
    if (!(field instanceof HTMLElement) || !(button instanceof HTMLElement)) return
    const pin = () => {
      const box = field.getBoundingClientRect()
      button.style.left = `${box.left + box.width / 2}px`
      button.style.top = `${box.top + box.height / 2}px`
    }
    pin()
    const observer = new ResizeObserver(pin)
    observer.observe(field)
    if (field.parentElement) observer.observe(field.parentElement)
    window.addEventListener('resize', pin)
    field.addEventListener('scroll', pin, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', pin)
      field.removeEventListener('scroll', pin)
    }
  }, [canUndo, covered])

  useLayoutEffect(() => {
    if (!drillSolved && !covered) return
    const grid = gridRef.current
    const field = grid?.closest('.field')
    const cover = field?.querySelector(covered ? ':scope > .lost-cover' : ':scope > .solved')
    if (!(field instanceof HTMLElement) || !(cover instanceof HTMLElement)) return
    const pin = () => {
      const box = field.getBoundingClientRect()
      cover.style.left = `${box.left}px`
      cover.style.top = `${box.top}px`
      cover.style.width = `${box.width}px`
      cover.style.height = `${box.height}px`
    }
    pin()
    const observer = new ResizeObserver(pin)
    observer.observe(field)
    if (field.parentElement) observer.observe(field.parentElement)
    window.addEventListener('resize', pin)
    field.addEventListener('scroll', pin, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', pin)
      field.removeEventListener('scroll', pin)
    }
  }, [drillSolved, covered])

  useEffect(() => {
    function isSpace(event: KeyboardEvent) {
      return event.code === 'Space' || event.key === ' '
    }

    // Capture phase, before a focused button can treat Space as a click.
    function claimSpace(event: KeyboardEvent) {
      if (isTyping(event.target) || !isSpace(event)) return
      event.preventDefault()
      event.stopPropagation()
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      const control = target.closest('button, a, [role="button"]')
      if (control instanceof HTMLElement) control.blur()
    }

    function onKeyDown(event: KeyboardEvent) {
      if (isTyping(event.target)) return
      if (event.key === 'Escape') {
        setSettingsOpen(false)
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault()
        undoRef.current()
        return
      }
      if (event.key === 'F2') {
        event.preventDefault()
        setSettingsOpen(false)
        newGame()
        return
      }
      if (!isSpace(event)) return
      claimSpace(event)
      if (event.repeat || modalRef.current || stateRef.current.phase !== 'playing') return
      const index = hoverRef.current
      if (index == null) return
      const action = spaceAction(cellInfo(index), false)
      if (action === 'flag') doFlag(index)
      else if (action === 'chord') doChord(index)
    }

    function onKeyUp(event: KeyboardEvent) {
      claimSpace(event)
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
    }
  }, [hoverRef])

  useEffect(
    () => () => {
      stopWorkers()
      stopPrefetch()
    },
    [],
  )

  const showBanner = phase === 'won' && (newBest != null || unranked != null || (topScore != null && !topScoreOpen && !topScoreSaved))
  const [fitSize, setFitSize] = useState<number | null>(null)

  // The largest size at which the whole game fits the window. Fit uses it, and on a desktop
  // it is also the limit for zooming, so the game is always all in view. Null on phones.
  useLayoutEffect(() => {
    const desktop = window.matchMedia(FIT_MEDIA)
    const measure = () => {
      const field = gridRef.current?.closest('.field')
      const panel = field?.closest('.panel')
      const header = panel?.querySelector('.header')
      const app = panel?.closest('.app')
      if (!field || !panel || !header || !app || !desktop.matches) {
        setFitSize(null)
        return
      }
      const around = getComputedStyle(app)
      const px = (...values: string[]) => values.reduce((sum, value) => sum + parseFloat(value), 0)
      const box = (element: Element) => element.getBoundingClientRect()
      setFitSize(
        fitCell(
          app.clientWidth - px(around.paddingLeft, around.paddingRight) - (box(panel).width - box(field).width),
          app.clientHeight - px(around.paddingTop, around.paddingBottom) -
            (box(panel).height - box(field).height - box(header).height),
          config.width,
          config.height,
          ZOOM_MIN,
          ZOOM_BASE,
        ),
      )
    }
    measure()
    window.addEventListener('resize', measure)
    desktop.addEventListener('change', measure)
    return () => {
      window.removeEventListener('resize', measure)
      desktop.removeEventListener('change', measure)
    }
  }, [config.width, config.height, showBanner])

  const zoomLimit = fitSize ?? ZOOM_MAX_TOUCH
  const zoomLimitRef = useRef(zoomLimit)
  zoomLimitRef.current = zoomLimit
  // Until the player zooms, a phone's training board shrinks a little where 28 px cells would run off the side.
  const phoneBoard = fitSize == null && config.width === trainingConfig('expert', true).width
  const wanted = phoneBoard && zoom === ZOOM_BASE ? Math.min(zoom, Math.floor((window.innerWidth - PANEL_SIDES) / config.width)) : zoom
  const cellSize = fit && fitSize != null ? fitSize : Math.min(zoomLimit, Math.max(ZOOM_MIN, wanted))
  const headScale = (size: number) => (fitSize == null ? 1 : headerScale(size, config.width, ZOOM_BASE))
  const headScaleRef = useRef(headScale)
  headScaleRef.current = headScale
  zoomRef.current = cellSize

  const trainingChoice: TrainingChoice = training ? practice : 'off'
  const finished = useMemo(
    () => (training && board && phase !== 'lost' ? finishedCells(board) : null),
    [training, board, phase],
  )

  const displayPressed = useMemo(() => {
    if (phase === 'generating' && pendingClick != null) {
      const next = new Set(pressed)
      next.add(pendingClick)
      return next
    }
    return pressed
  }, [pressed, phase, pendingClick])

  const minesLeft = (board?.mineCount ?? config.mines) - (board ? flagCount(board) : 0)
  const mood: Mood = faceDown || surprised ? 'wow' : phase === 'won' ? 'cool' : phase === 'lost' ? 'dead' : 'happy'

  function persist(patch: Partial<SaveData>) {
    const next = { ...saveRef.current, ...patch }
    saveRef.current = next
    writeSave(next)
  }

  /** One slip on the face or in settings must not wipe a game in progress. */
  function askFirst(start: () => void) {
    if (stateRef.current.phase === 'playing') setAsk({ at: Date.now(), start })
    else start()
  }

  function newGame(next = stateRef.current.config) {
    setAsk(null)
    tokenRef.current += 1
    dropRun()
    stopWorkers()
    scored.current = null
    setNewBest(null)
    clearGesture()
    if (trainingRef.current) {
      dealTraining()
      return
    }
    dispatch({ type: 'new', config: next })
  }

  /** Forgets the finished or abandoned game's leaderboard entry. */
  function dropRun() {
    runRef.current = null
    undoneRef.current = false
    saveOpenRun(null)
    setUnranked(null)
    setTopScore(null)
    setTopScoreOpen(false)
    saveClaim(null)
  }

  /**
   * Offers the name form for a win. It opens at once when the time beats the last
   * board seen, and otherwise only after the server confirms it, so it never
   * appears just to vanish.
   */
  async function offerTopScore(run: Promise<string>, preset: PresetName, seconds: number) {
    const token = tokenRef.current
    const current = () => token === tokenRef.current
    let id: string | null = null
    try {
      id = await run
      if (!current()) return
      const confirmed = confirmTime(id, preset, seconds)
      if (looksTop(cachedTop(preset), seconds)) {
        showTopScore(id, preset, seconds, confirmed)
        return
      }
      const win = await confirmed
      if (current()) showTopScore(id, preset, win.seconds, confirmed)
    } catch (error) {
      if (current() && !(error instanceof NotTopError)) setUnranked('Couldn’t reach the leaderboard')
    }
  }

  /** Adds a win to the personal times, replacing what this game added before. */
  function recordWin(preset: PresetName, seconds: number) {
    const before = beforeWin.current
    if (!before) return
    const nextScores = recordScore(before.scores, preset, seconds)
    const result = recordBest(before.best, preset, seconds)
    setScores(nextScores)
    setBest(result.best)
    setNewBest(result.improved ? seconds : null)
    persist({ scores: nextScores, best: result.best })
  }

  /** A losing move does not count, since undo removes it. */
  function movesMade() {
    const { moves, phase } = stateRef.current
    const made = moves?.length ?? 0
    return phase === 'lost' ? Math.max(0, made - 1) : made
  }

  function proofOfWin(): Proof | null {
    const { board, moves } = stateRef.current
    if (!board || !moves) return null
    return { mines: [...board.mines].flatMap((mine, index) => (mine ? [index] : [])), moves }
  }

  /** Moves the timer forward if the server has timed this game for noticeably longer. */
  function syncClock() {
    const token = tokenRef.current
    return (ms: number) => {
      const { phase, startedAt } = stateRef.current
      if (token !== tokenRef.current || !clockRuns(phase) || startedAt == null) return
      const now = Date.now()
      if (ms - (now - startedAt) > 1500) dispatch({ type: 'clock', ms, now })
    }
  }

  /** Shows the leaderboard's time everywhere, so one win never has two different times. */
  function settleTime(token: number, preset: PresetName, seconds: number) {
    const { phase, startedAt, endedAt } = stateRef.current
    if (token !== tokenRef.current || phase !== 'won' || startedAt == null || endedAt == null) return
    if (Math.floor((endedAt - startedAt) / 1000) === seconds) return
    dispatch({ type: 'clock', ms: seconds * 1000, now: endedAt })
    recordWin(preset, seconds)
    setTopScore((offer) => offer && { ...offer, seconds })
    const claim = loadClaim()
    if (claim) saveClaim({ ...claim, seconds })
  }

  /** Stops the server's clock and takes over the time it gives, whether or not it ranks. */
  function confirmTime(id: string, preset: PresetName, seconds: number): Promise<ConfirmedWin> {
    const token = tokenRef.current
    const confirmed = confirmWin(id, seconds, proofOfWin())
    confirmed.then(
      (win) => settleTime(token, preset, win.seconds),
      (error) => {
        if (!(error instanceof NotTopError)) return
        if (error.seconds != null) settleTime(token, preset, error.seconds)
        if (!error.unverified || token !== tokenRef.current) return
        setTopScore(null)
        setTopScoreOpen(false)
        saveClaim(null)
        setUnranked('Not ranked: this game couldn’t be checked')
      },
    )
    return confirmed
  }

  function showTopScore(id: string, preset: PresetName, seconds: number, confirmed: Promise<ConfirmedWin>) {
    const token = tokenRef.current
    confirmed.catch((error) => {
      // Nothing left to add. An open form explains why; a network failure keeps the offer.
      if (token !== tokenRef.current || !(error instanceof NotTopError)) return
      setTopScoreSaved(true)
      saveClaim(null)
    })
    setTopScore({ id, preset, seconds, run: confirmed })
    setTopScoreSaved(false)
    setTopScoreOpen(true)
    const claim = loadClaim()
    if (claim?.run !== id) saveClaim({ run: id, preset, seconds, at: Date.now() })
  }

  function stopWorkers() {
    for (const worker of workersRef.current) worker.terminate()
    workersRef.current = []
  }

  /**
   * Several workers each search for a training deal, and the first deal found wins,
   * so a slow search never holds up the board. If every search fails, the deal is
   * made on this thread.
   */
  function requestTraining(wanted: TrainingKind, onResult: (result: TrainingResult) => void): Stoppable {
    let done = false
    let failed = 0
    const workers: Stoppable[] = []
    const finish = (result: TrainingResult) => {
      if (done) return
      done = true
      for (const worker of workers) worker.terminate()
      onResult(result)
    }
    const race: Stoppable = {
      terminate: () => {
        done = true
        for (const worker of workers) worker.terminate()
      },
    }
    for (let i = 0; i < TRAINING_WORKERS; i++) {
      const request: TrainingRequest = { kind: 'training', seed: randomSeed(), budgetMs: TRAINING_BUDGET_MS, wanted }
      workers.push(
        startWorker<TrainingResult>(request, TRAINING_BUDGET_MS, (result) => {
          if (result.ok) finish(result)
          else miss()
        }, miss),
      )
      if (done) workers[workers.length - 1]!.terminate()
    }
    function miss() {
      if (done) return
      failed += 1
      if (failed < TRAINING_WORKERS) return
      const deal = findTraining(randomSeed(), FALLBACK_BUDGET_MS, wanted)
      finish(deal ? { ok: true, kind: 'training', ...deal } : { ok: false, kind: 'training' })
    }
    return race
  }

  /** The next board is searched while this one is played, so Next does not wait. */
  function prefetchTraining(kind: TrainingKind) {
    stopPrefetch()
    const slot: PrefetchSlot = { kind, race: null, result: null, waiter: null }
    slot.race = requestTraining(kind, (result) => {
      slot.race = null
      slot.result = result
      slot.waiter?.(result)
    })
    prefetchRef.current = slot
  }

  function stopPrefetch() {
    prefetchRef.current?.race?.terminate()
    prefetchRef.current = null
  }

  function takeTraining(token: number, kind: TrainingKind, result: TrainingResult) {
    if (token !== tokenRef.current) return
    stopWorkers()
    if (!result.ok) {
      dispatch({ type: 'failed' })
      return
    }
    dispatch({
      type: 'dealt',
      mines: result.mines,
      revealed: result.revealed,
      flagged: result.flagged,
      goalSafe: result.goalSafe,
      goalMine: result.goalMine,
    })
    prefetchTraining(kind)
  }

  function dealTraining() {
    const token = ++tokenRef.current
    stopWorkers()
    scored.current = null
    setNewBest(null)
    clearGesture()
    const kind = trainingKindOf(saveRef.current)
    dispatch({ type: 'search', config: kind.config })
    const ready = prefetchRef.current
    if (ready && sameKind(ready.kind, kind) && ready.result?.ok) {
      prefetchRef.current = null
      takeTraining(token, kind, ready.result)
      return
    }
    if (ready && sameKind(ready.kind, kind) && ready.race) {
      prefetchRef.current = null
      workersRef.current = [ready.race]
      ready.waiter = (result) => takeTraining(token, kind, result)
      return
    }
    stopPrefetch()
    workersRef.current = [requestTraining(kind, (result) => takeTraining(token, kind, result))]
  }

  function choosePreset(name: PresetName) {
    const next = configFromPreset(name)
    trainingRef.current = false
    setTraining(false)
    stopPrefetch()
    persist({ last: next, training: false })
    newGame(next)
  }

  function toggleTraining() {
    const next = !trainingRef.current
    trainingRef.current = next
    setTraining(next)
    persist({ training: next })
    dropRun()
    if (next) dealTraining()
    else {
      stopPrefetch()
      newGame(saveRef.current.last)
    }
  }

  function chooseTraining(choice: TrainingChoice) {
    if (choice === trainingChoice) return
    setSettingsOpen(false)
    askFirst(() => {
      if (choice !== 'off') {
        setPractice(choice)
        persist({ practice: choice })
      }
      if (training && choice !== 'off') newGame()
      else toggleTraining()
    })
  }

  /**
   * The page looks for a board itself first. If that takes too long, several
   * workers search with different seeds and the first board found wins.
   * A worker that cannot load or stalls hands its search to this thread, so the
   * game never waits on a worker forever.
   */
  function runGenerate(token: number, index: number, attempt: number) {
    stopWorkers()
    const current = stateRef.current.config
    const request = (budgetMs: number): GenerateRequest => ({
      width: current.width,
      height: current.height,
      mineCount: current.mines,
      firstClick: index,
      seed: randomSeed(),
      budgetMs,
    })
    const begin = (mines: Uint8Array) => {
      dispatch({ type: 'generated', mines, now: Date.now() })
      beginRun()
    }
    const quick = generate(request(QUICK_BUDGET_MS))
    if (quick.ok) {
      begin(quick.mines)
      return
    }
    let pending = GENERATE_WORKERS
    let settled = false
    const accept = (result: GenerateResult) => {
      if (settled || token !== tokenRef.current) return
      if (result.ok) {
        settled = true
        stopWorkers()
        begin(result.mines)
        return
      }
      pending -= 1
      if (pending > 0) return
      settled = true
      if (attempt === 0) runGenerate(token, index, 1)
      else dispatch({ type: 'failed' })
    }
    workersRef.current = Array.from({ length: GENERATE_WORKERS }, () =>
      startWorker<GenerateResult>(request(GENERATE_BUDGET_MS), GENERATE_BUDGET_MS, accept, () =>
        accept(generate(request(FALLBACK_BUDGET_MS))),
      ),
    )
  }

  function doFirstClick(index: number) {
    const token = ++tokenRef.current
    dispatch({ type: 'begin', index })
    runGenerate(token, index, 0)
  }

  function showHint() {
    const current = stateRef.current
    if (current.phase !== 'playing' || !current.board) return
    if (!hint || !training) {
      setHint(findHint(current.board))
      return
    }
    // Again in training explains the hint, a step at a time.
    const steps = reasons?.steps ?? explainHint(current.board, hint)
    setReasons({ steps, shown: Math.min((reasons?.shown ?? 0) + 1, steps.length) })
  }

  function doReveal(index: number) {
    dispatch({ type: 'reveal', index, now: Date.now(), play: playRef.current })
  }

  function doFlag(index: number) {
    if (stateRef.current.phase !== 'playing') return
    dispatch({ type: 'flag', index, now: Date.now(), marks: marksRef.current, play: playRef.current })
  }

  function doChord(index: number) {
    dispatch({ type: 'chord', index, now: Date.now(), play: playRef.current })
  }

  function playAnyway() {
    const current = stateRef.current
    if (current.pendingClick == null) return
    const mines = placeMines(
      current.config.width,
      current.config.height,
      current.config.mines,
      current.pendingClick,
      mulberry32(randomSeed()),
    )
    dispatch({ type: 'generated', mines, now: Date.now() })
    beginRun()
  }

  /** Showing the board gives every mine away, so it ends the leaderboard attempt. */
  function showBoard() {
    setBoardShown(true)
    if (trainingRef.current) return
    undoneRef.current = true
    keepRun(loadOpenRun()?.run ?? null)
    runRef.current?.then((run) => withdrawRun(run, movesMade)).catch(() => {})
    dispatch({ type: 'stop', now: Date.now() })
  }

  function keepRun(run: string | null) {
    saveOpenRun({ run, undone: undoneRef.current })
  }

  /** Takes back a loss. The clock never stopped, so it costs the time it took. */
  function undoLoss() {
    if (stateRef.current.phase !== 'lost' || !stateRef.current.previous) return
    const sync = syncClock()
    runRef.current?.then((run) => resumeRun(run, movesMade, sync)).catch(() => {})
    dispatch({ type: 'undo' })
  }

  const undoRef = useRef<() => void>(() => {})
  undoRef.current = undoLoss

  /** Starts the server clock for leaderboard timing. Failure just means no leaderboard entry. */
  function beginRun() {
    const run = trainingRef.current ? null : startRun(stateRef.current.config.preset)
    runRef.current = run
    run?.then(
      (id) => {
        // Skipped when this game was finished or replaced before the server answered.
        if (runRef.current === run) keepRun(id)
      },
      () => {},
    )
  }

  function cellInfo(index: number) {
    const current = stateRef.current.board
    if (!current) return { revealed: false, count: 0 }
    return { revealed: current.revealed[index] === 1, count: current.counts[index]! }
  }

  function markedOrFlagged(index: number) {
    const board = stateRef.current.board
    return board != null && (board.flagged[index] === 1 || board.marked[index] === 1)
  }

  function neighborPress(index: number): Set<number> {
    const current = stateRef.current
    const table = neighborTable(current.config.width, current.config.height)
    const next = new Set<number>()
    for (const neighbor of table[index]!) {
      const revealed = current.board ? current.board.revealed[neighbor] === 1 : false
      const flagged = current.board ? current.board.flagged[neighbor] === 1 : false
      if (!revealed && !flagged) next.add(neighbor)
    }
    return next
  }

  function preview(): Set<number> {
    const g = gesture.current
    if (g.acted) return new Set()
    const index = hoverRef.current
    if (index == null || (!g.left && !g.middle)) return new Set()
    const info = cellInfo(index)
    const chording = g.middle || g.chord || (g.left && info.revealed && info.count > 0)
    if (chording && info.revealed && info.count > 0) return neighborPress(index)
    if (g.left && !info.revealed && !markedOrFlagged(index)) return new Set([index])
    return new Set()
  }

  function clearGesture() {
    gesture.current = { left: false, right: false, middle: false, chord: false, acted: false, fromBoard: false }
    setSurprised(false)
    setPressed(new Set())
  }

  function onBoardMouseDown(event: ReactMouseEvent) {
    if (Date.now() < touchLock.current) return
    if (event.button === 1 || event.button === 2) event.preventDefault()
    const index = indexFrom(event.target)
    if (index == null) return
    hoverRef.current = index
    const g = gesture.current
    if (!g.left && !g.right && !g.middle) g.acted = false
    if (event.button === 0) g.left = true
    if (event.button === 1) g.middle = true
    if (event.button === 2) {
      g.right = true
      if (!g.left && !g.middle) doFlag(index)
    }
    if ((g.left && g.right) || g.middle) g.chord = true
    g.fromBoard = true
    setSurprised(true)
    setPressed(preview())
  }

  function onBoardMouseUp(event: ReactMouseEvent) {
    if (Date.now() < touchLock.current) return
    release(event.button)
  }

  function onBoardMouseOver(event: ReactMouseEvent) {
    if (Date.now() < touchLock.current) return
    const index = indexFrom(event.target)
    hoverRef.current = index
    const g = gesture.current
    if (g.left || g.right || g.middle) setPressed(preview())
  }

  function release(button: number) {
    const g = gesture.current
    const index = hoverRef.current
    if (button === 0) g.left = false
    if (button === 1) g.middle = false
    if (button === 2) g.right = false

    const phaseNow = stateRef.current.phase
    if (!g.acted && g.fromBoard && index != null && phaseNow !== 'generating') {
      const info = cellInfo(index)
      const chording = g.chord || button === 1
      if (chording && info.revealed && info.count > 0 && phaseNow === 'playing') {
        g.acted = true
        doChord(index)
        g.left = false
        g.right = false
        g.middle = false
      } else if (button === 0 && !g.chord && !info.revealed && markedOrFlagged(index)) {
        g.acted = true
        if (phaseNow === 'playing') doFlag(index)
      } else if (button === 0 && !g.chord && !info.revealed) {
        g.acted = true
        if (phaseNow === 'ready') doFirstClick(index)
        else if (phaseNow === 'playing') doReveal(index)
      } else if (button === 0 && !g.chord && info.revealed && info.count > 0 && phaseNow === 'playing') {
        g.acted = true
        doChord(index)
      }
    }

    if (!g.left && !g.right && !g.middle) {
      g.chord = false
      g.acted = false
      g.fromBoard = false
      setSurprised(false)
      setPressed(new Set())
    } else {
      setPressed(preview())
    }
  }

  useEffect(() => {
    function onUp(event: MouseEvent) {
      if (Date.now() < touchLock.current) return
      if (event.target instanceof Element && event.target.closest('.grid')) return
      release(event.button)
    }
    window.addEventListener('mouseup', onUp)
    return () => window.removeEventListener('mouseup', onUp)
  }, [])

  const touchApi = useRef({ doFirstClick, doReveal, doFlag, doChord, neighborPress })
  touchApi.current = { doFirstClick, doReveal, doFlag, doChord, neighborPress }
  const zoomApi = useRef({ setZoom, persistZoom: (_next: number) => {} })
  zoomApi.current.setZoom = (next) => {
    setZoom(next)
    setFit(false)
  }
  zoomApi.current.persistZoom = (next) => persist({ zoom: clampZoom(next), fit: false })

  useEffect(() => {
    const grid = gridRef.current
    if (!grid) return
    const root: HTMLDivElement = grid
    let live: { id: number; index: number | null; x: number; y: number; moved: boolean; held: boolean } | null = null
    let timer = 0
    let pinching = false
    let pinchFrame = 0
    let pinch: {
      dist: number
      zoom: number
      key: string
      ox: number
      oy: number
      scrollLeft: number
      scrollTop: number
      gridOffsetX: number
      gridOffsetY: number
      visual: number
      pending: [Touch, Touch] | null
    } | null = null
    // iOS Safari ignores navigator.vibrate. A real tap on a switch label is the tick it will play.
    let flagHaptic = false
    const appleTouch =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))

    function cellAt(index: number) {
      const board = stateRef.current.board
      return {
        revealed: board ? board.revealed[index] === 1 : false,
        flagged: board ? board.flagged[index] === 1 : false,
        marked: board ? board.marked[index] === 1 : false,
        count: board ? board.counts[index]! : 0,
      }
    }

    function showPress(index: number) {
      const cell = cellAt(index)
      if (cell.revealed && cell.count > 0) {
        setPressed(touchApi.current.neighborPress(index))
        return
      }
      if (!cell.revealed && !cell.flagged && !cell.marked) {
        setPressed(new Set([index]))
        return
      }
      setPressed(new Set())
    }

    function finishPress() {
      window.clearTimeout(timer)
      live = null
      setSurprised(false)
      setPressed(new Set())
    }

    function fieldOf(): HTMLElement | null {
      const field = root.closest('.field')
      return field instanceof HTMLElement ? field : null
    }

    function fingersOnBoard(event: TouchEvent): Touch[] {
      const field = fieldOf()
      if (!field) return []
      return Array.from(event.touches).filter((touch) => touch.target instanceof Node && field.contains(touch.target))
    }

    function pinchPair(points: Touch[]): [Touch, Touch] | null {
      if (points.length < 2) return null
      const sorted = [...points].sort((a, b) => a.identifier - b.identifier)
      return [sorted[0]!, sorted[1]!]
    }

    function pairKey(pair: [Touch, Touch]): string {
      return `${pair[0].identifier},${pair[1].identifier}`
    }

    function pairDistance(pair: [Touch, Touch]): number {
      return Math.hypot(pair[0].clientX - pair[1].clientX, pair[0].clientY - pair[1].clientY)
    }

    function clearPinchTransform() {
      root.style.transform = ''
      root.style.transformOrigin = ''
      root.style.willChange = ''
    }

    function capturePinch(points: Touch[]) {
      const pair = pinchPair(points)
      const field = fieldOf()
      if (!pair || !field) return null
      const rect = root.getBoundingClientRect()
      const fieldRect = field.getBoundingClientRect()
      const midX = (pair[0].clientX + pair[1].clientX) / 2
      const midY = (pair[0].clientY + pair[1].clientY) / 2
      return {
        dist: pairDistance(pair),
        zoom: zoomRef.current,
        key: pairKey(pair),
        ox: midX - rect.left,
        oy: midY - rect.top,
        scrollLeft: field.scrollLeft,
        scrollTop: field.scrollTop,
        gridOffsetX: rect.left - fieldRect.left,
        gridOffsetY: rect.top - fieldRect.top,
        visual: zoomRef.current,
        pending: null,
      }
    }

    /** Resizes the whole game right away. React catches up when the gesture ends. */
    function showSize(app: HTMLElement, size: number) {
      app.style.setProperty('--cell', `${size}px`)
      app.style.setProperty('--head', `${headScaleRef.current(size)}`)
    }

    function applyPinch(pair: [Touch, Touch]) {
      if (!pinch || pinch.dist <= 0 || pinch.zoom <= 0) return
      const field = fieldOf()
      const app = root.closest('.app')
      if (!field || !(app instanceof HTMLElement)) return
      const visual = pinchVisualZoom(pinch.zoom, pinch.dist, pairDistance(pair), ZOOM_MIN, zoomLimitRef.current)
      const ratio = visual / pinch.zoom
      const midX = (pair[0].clientX + pair[1].clientX) / 2
      const midY = (pair[0].clientY + pair[1].clientY) / 2
      pinch.visual = visual
      showSize(app, visual)
      const fieldRect = field.getBoundingClientRect()
      field.scrollLeft = scrollAfterZoom(pinch.scrollLeft, pinch.gridOffsetX, pinch.ox, ratio, midX - fieldRect.left)
      field.scrollTop = scrollAfterZoom(pinch.scrollTop, pinch.gridOffsetY, pinch.oy, ratio, midY - fieldRect.top)
    }

    function paintPinch(pair: [Touch, Touch]) {
      if (!pinch) return
      pinch.pending = pair
      if (pinchFrame) return
      pinchFrame = window.requestAnimationFrame(() => {
        pinchFrame = 0
        if (!pinch?.pending) return
        const pair = pinch.pending
        pinch.pending = null
        applyPinch(pair)
      })
    }

    function commitPinch() {
      if (pinchFrame) {
        window.cancelAnimationFrame(pinchFrame)
        pinchFrame = 0
      }
      if (pinch?.pending) {
        const pair = pinch.pending
        pinch.pending = null
        applyPinch(pair)
      }
      const next = pinch ? Math.min(zoomLimitRef.current, Math.max(ZOOM_MIN, pinch.visual)) : zoomRef.current
      pinch = null
      clearPinchTransform()
      if (Math.abs(next - zoomRef.current) > 0.05) {
        zoomRef.current = next
        zoomApi.current.setZoom(next)
        zoomApi.current.persistZoom(next)
      }
    }

    // Desktop zoom. A trackpad pinch reaches the page as a wheel event with Ctrl held,
    // the same as Ctrl + scroll, and would otherwise zoom the whole page.
    let wheelSize: number | null = null
    let wheelTimer = 0
    let wheelFrame = 0

    function zoomTo(next: number) {
      const size = Math.min(zoomLimitRef.current, Math.max(ZOOM_MIN, next))
      wheelSize = size
      // A pinch sends events faster than the screen draws, so draw only the latest.
      if (!wheelFrame) {
        wheelFrame = window.requestAnimationFrame(() => {
          wheelFrame = 0
          const app = root.closest('.app')
          if (app instanceof HTMLElement && wheelSize != null) showSize(app, wheelSize)
        })
      }
      window.clearTimeout(wheelTimer)
      wheelTimer = window.setTimeout(() => {
        wheelSize = null
        if (Math.abs(size - zoomRef.current) < 0.05) return
        zoomApi.current.setZoom(size)
        zoomApi.current.persistZoom(size)
      }, 150)
    }

    function onWheel(event: WheelEvent) {
      if (!event.ctrlKey) return
      event.preventDefault()
      // A pinch sends many small steps, which follow the fingers. A mouse wheel sends
      // one large step per notch, which counts as a tenth.
      const delta = event.deltaMode === 0 ? event.deltaY : event.deltaY * 40
      const step = Math.abs(delta) < 50 ? delta : Math.sign(delta) * 10
      zoomTo((wheelSize ?? zoomRef.current) * Math.exp(-step / 100))
    }

    // Safari on a Mac reports a trackpad pinch with its own events instead.
    let gestureSize = 0
    function onMacGesture(event: Event) {
      event.preventDefault()
      const { scale } = event as Event & { scale: number }
      if (event.type === 'gesturestart') gestureSize = wheelSize ?? zoomRef.current
      else if (gestureSize > 0 && scale > 0) zoomTo(gestureSize * scale)
    }
    const macGestures = navigator.maxTouchPoints === 0

    function onStart(event: TouchEvent) {
      if (modalRef.current) return
      if (event.target instanceof Element && event.target.closest('.undo-mid, .solved, .lost-cover')) return
      const points = fingersOnBoard(event)
      if (points.length >= 2) {
        event.preventDefault()
        finishPress()
        pinching = true
        pinch = capturePinch(points)
        return
      }
      if (pinching || live || points.length !== 1) return
      const touch = points[0]!
      const index = indexFrom(touch.target)
      touchLock.current = Date.now() + 1000
      live = { id: touch.identifier, index, x: touch.clientX, y: touch.clientY, moved: false, held: false }
      if (index == null) return
      hoverRef.current = index
      setSurprised(true)
      showPress(index)
      timer = window.setTimeout(() => {
        if (!live || live.moved || live.index == null || stateRef.current.phase !== 'playing') return
        if (touchAction(cellAt(live.index), 'long') !== 'flag') return
        live.held = true
        flagHaptic = appleTouch
        touchApi.current.doFlag(live.index)
        setPressed(new Set())
        if (!appleTouch) navigator.vibrate?.(12)
      }, LONG_PRESS_MS)
    }

    function onMove(event: TouchEvent) {
      const points = fingersOnBoard(event)
      if (points.length >= 2) {
        event.preventDefault()
        const pair = pinchPair(points)
        if (!pair) return
        if (live) finishPress()
        pinching = true
        const key = pairKey(pair)
        if (!pinch || pinch.key !== key || pinch.dist <= 0) {
          commitPinch()
          pinch = capturePinch(points)
          return
        }
        paintPinch(pair)
        return
      }
      if (pinching) {
        event.preventDefault()
        return
      }
      if (!live) return
      const touch = Array.from(event.touches).find((item) => item.identifier === live!.id)
      if (!touch) return
      const dx = touch.clientX - live.x
      const dy = touch.clientY - live.y
      if (!live.moved && dx * dx + dy * dy <= TOUCH_SLOP * TOUCH_SLOP) return
      if (!live.moved) {
        live.moved = true
        window.clearTimeout(timer)
        setSurprised(false)
        setPressed(new Set())
      }
      event.preventDefault()
      touchLock.current = Date.now() + 1000
      const field = fieldOf()
      if (field) {
        field.scrollLeft += live.x - touch.clientX
        field.scrollTop += live.y - touch.clientY
      }
      live.x = touch.clientX
      live.y = touch.clientY
    }

    function onEnd(event: TouchEvent) {
      const points = fingersOnBoard(event)
      if (pinching) {
        event.preventDefault()
        if (points.length >= 2) return
        commitPinch()
        if (points.length === 0) pinching = false
        return
      }
      if (!live) return
      const touch = Array.from(event.changedTouches).find((item) => item.identifier === live!.id)
      if (!touch) return
      const current = live
      if (!(appleTouch && current.held)) event.preventDefault()
      touchLock.current = Date.now() + 700
      finishPress()
      if (current.held) {
        window.setTimeout(() => {
          flagHaptic = false
        }, 400)
      }
      if (current.moved || current.held || current.index == null || modalRef.current) return
      const phaseNow = stateRef.current.phase
      if (phaseNow === 'generating') return
      const action = touchAction(cellAt(current.index), 'tap')
      if (action === 'reveal') {
        if (phaseNow === 'ready') touchApi.current.doFirstClick(current.index)
        else if (phaseNow === 'playing') touchApi.current.doReveal(current.index)
      } else if (action === 'flag' && phaseNow === 'playing') {
        touchApi.current.doFlag(current.index)
      } else if (action === 'chord' && phaseNow === 'playing') {
        touchApi.current.doChord(current.index)
      }
    }

    function onCancel() {
      commitPinch()
      pinching = false
      flagHaptic = false
      finishPress()
    }

    function onClickCapture(event: MouseEvent) {
      if (!(event.target instanceof Element) || !event.target.closest('.cell-hit')) return
      if (flagHaptic) {
        flagHaptic = false
        event.stopPropagation()
        return
      }
      event.preventDefault()
      event.stopPropagation()
    }

    function onGesture(event: Event) {
      event.preventDefault()
    }

    const field = fieldOf() ?? root
    field.addEventListener('touchstart', onStart, { passive: false })
    field.addEventListener('touchmove', onMove, { passive: false })
    field.addEventListener('touchend', onEnd, { passive: false })
    field.addEventListener('touchcancel', onCancel)
    field.addEventListener('click', onClickCapture, true)
    field.addEventListener('gesturestart', onGesture, { passive: false })
    field.addEventListener('gesturechange', onGesture, { passive: false })
    window.addEventListener('wheel', onWheel, { passive: false })
    if (macGestures) {
      window.addEventListener('gesturestart', onMacGesture, { passive: false })
      window.addEventListener('gesturechange', onMacGesture, { passive: false })
    }
    return () => {
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('gesturestart', onMacGesture)
      window.removeEventListener('gesturechange', onMacGesture)
      window.clearTimeout(wheelTimer)
      if (wheelFrame) window.cancelAnimationFrame(wheelFrame)
      window.clearTimeout(timer)
      if (pinchFrame) window.cancelAnimationFrame(pinchFrame)
      field.removeEventListener('touchstart', onStart)
      field.removeEventListener('touchmove', onMove)
      field.removeEventListener('touchend', onEnd)
      field.removeEventListener('touchcancel', onCancel)
      field.removeEventListener('click', onClickCapture, true)
      field.removeEventListener('gesturestart', onGesture)
      field.removeEventListener('gesturechange', onGesture)
    }
  }, [])

  return (
    <div className="app" style={{ ['--cell' as string]: `${cellSize}px`, ['--head' as string]: headScale(cellSize) }}>
      <input
        id="ios-flag-switch"
        className="ios-switch"
        type="checkbox"
        tabIndex={-1}
        aria-hidden="true"
        ref={(node) => {
          node?.setAttribute('switch', '')
        }}
      />
      <div className="panel">
        <Header
          minesLeft={minesLeft}
          mood={mood}
          startedAt={startedAt}
          endedAt={undoOpen ? null : endedAt}
          running={phase === 'playing' || undoOpen}
          settingsOpen={settingsOpen}
          onNewGame={() => askFirst(() => newGame())}
          onFacePress={setFaceDown}
          onToggleSettings={() => setSettingsOpen((open) => !open)}
          fit={fit}
          onFit={() => {
            setFit(!fit)
            persist({ fit: !fit })
          }}
          canHint={phase === 'playing' && board != null}
          onHint={showHint}
          hintMines={hint?.mineCount ?? false}
          training={training}
        />
        {showBanner && (
          <p className="banner">
            {newBest != null && <span>New best · {newBest}s</span>}
            {unranked != null && <span className="unranked">{unranked}</span>}
            {topScore && !topScoreOpen && !topScoreSaved && (
              <button type="button" className="btn banner-add" onClick={() => setTopScoreOpen(true)}>
                Add to leaderboard
              </button>
            )}
          </p>
        )}
        <Board
          width={config.width}
          height={config.height}
          board={board}
          pressed={displayPressed}
          waiting={showWait && phase === 'generating'}
          onMouseDown={onBoardMouseDown}
          onMouseUp={onBoardMouseUp}
          onMouseOver={onBoardMouseOver}
          onMouseLeave={() => {
            hoverRef.current = null
            setPressed(new Set())
          }}
          gridRef={gridRef}
          solved={drillSolved}
          onNext={() => newGame()}
          pattern={pattern}
          finished={finished}
          auto={state.auto}
          trials={trials}
          current={step?.at ?? null}
          undo={canUndo}
          onUndo={undoLoss}
          covered={covered}
          onShowBoard={showBoard}
          timed={!training}
          ranked={!undoneRef.current}
        />
      </div>

      {training && board && hint && (hint.mineCount || hint.numbers.length > 0) && (
        <HintNote
          text={step ? stepText(board, told) : introText(hint)}
          progress={step ? `${reasons!.shown} of ${reasons!.steps.length}` : ''}
          gridRef={gridRef}
        />
      )}
      {settingsOpen && (
        <SettingsTray
          preset={config.preset}
          zoom={cellSize}
          zoomLimit={zoomLimit}
          onPreset={(name) => {
            setSettingsOpen(false)
            askFirst(() => choosePreset(name))
          }}
          onZoom={(next) => {
            setZoom(next)
            setFit(false)
            persist({ zoom: next, fit: false })
          }}
          training={trainingChoice}
          onTraining={chooseTraining}
          sound={sound}
          onSound={() => {
            const next = !sound
            if (next) {
              unlockSound()
              playCue('reveal')
            }
            setSound(next)
            persist({ sound: next })
          }}
          theme={theme}
          onTheme={(next) => {
            setTheme(next)
            persist({ theme: next })
          }}
          marks={marks}
          onMarks={() => {
            setMarks(!marks)
            persist({ marks: !marks })
          }}
          autocomplete={autocomplete}
          onAutocomplete={() => {
            setAutocomplete(!autocomplete)
            persist({ autocomplete: !autocomplete })
          }}
          onLeaderboard={() => {
            setSettingsOpen(false)
            setLeaderboardOpen(true)
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {leaderboardOpen && <LeaderboardDialog initial={config.preset} scores={scores} onClose={() => setLeaderboardOpen(false)} />}
      {topScore && phase === 'won' && (
        topScoreOpen && (
          <TopScoreDialog
            preset={topScore.preset}
            seconds={topScore.seconds}
            run={topScore.run}
            onClose={() => setTopScoreOpen(false)}
            onRetry={() => showTopScore(topScore.id, topScore.preset, topScore.seconds, confirmTime(topScore.id, topScore.preset, topScore.seconds))}
            onSaved={() => {
              setTopScoreSaved(true)
              saveClaim(null)
            }}
          />
        )
      )}

      {asking && (
        <Dialog title="Start a new game?" onClose={() => setAsk(null)}>
          <p className="dialog-note">Your current game will be lost.</p>
          <div className="dialog-actions">
            <button type="button" className="btn" autoFocus onClick={() => setAsk(null)}>
              Keep playing
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                // On a phone, the tap that opened this can also land on this button.
                if (Date.now() - ask.at <= 300) return
                setAsk(null)
                ask.start()
              }}
            >
              New game
            </button>
          </div>
        </Dialog>
      )}

      {failure && (
        <Dialog title="No board found" onClose={() => newGame()}>
          <p className="dialog-note">
            {training
              ? 'Couldn’t find a practice position. Try again?'
              : 'Couldn’t find a no-guess board — lower the mine count?'}
          </p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => newGame()}>
              Try again
            </button>
            {!training && (
              <button type="button" className="btn" onClick={playAnyway}>
                Play anyway
              </button>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}

function indexFrom(target: EventTarget | null): number | null {
  if (!(target instanceof Element)) return null
  const cell = target.closest('[data-i]')
  if (!cell) return null
  return Number(cell.getAttribute('data-i'))
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
}
