import { useEffect, useMemo, useReducer, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { flagCount, neighborTable } from '../engine/board'
import type { GenerateRequest, GenerateResult } from '../engine/generator'
import { spaceAction, touchAction } from '../engine/input'
import { placeMines } from '../engine/placement'
import { mulberry32, randomSeed } from '../engine/rng'
import { PRESETS, configFromPreset, type PresetName } from '../presets'
import { loadSave, recordBest, writeSave, type BestTimes, type SaveData } from '../storage'
import { BestTimesDialog } from './BestTimesDialog'
import { Board } from './Board'
import { Dialog } from './Dialog'
import { Header } from './Header'
import { initialState, reducer } from './reducer'
import type { Mood } from './Face'

const PRESET_NAMES: PresetName[] = ['beginner', 'intermediate', 'expert']
const LONG_PRESS_MS = 450
const TOUCH_SLOP = 12

export function Game() {
  const saved = useRef(loadSave())
  const [state, dispatch] = useReducer(reducer, saved.current.last, initialState)
  const [zoom, setZoom] = useState(saved.current.zoom)
  const [best, setBest] = useState<BestTimes>(saved.current.best)
  const [newBest, setNewBest] = useState<number | null>(null)
  const [timesOpen, setTimesOpen] = useState(false)
  const [faceDown, setFaceDown] = useState(false)
  const [surprised, setSurprised] = useState(false)
  const [pressed, setPressed] = useState<ReadonlySet<number>>(() => new Set())
  const [showWait, setShowWait] = useState(false)
  const [viewport, setViewport] = useState(readViewport)

  const stateRef = useRef(state)
  stateRef.current = state
  const saveRef = useRef<SaveData>(saved.current)
  const tokenRef = useRef(0)
  const workerRef = useRef<Worker | null>(null)
  const hoverRef = useRef<number | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const touchLock = useRef(0)
  const gesture = useRef({ left: false, right: false, middle: false, chord: false, acted: false, fromBoard: false })
  const scored = useRef<number | null>(null)
  const bestRef = useRef(best)
  bestRef.current = best
  const modalRef = useRef(false)

  const { config, phase, board, startedAt, endedAt, pendingClick, failure } = state
  modalRef.current = timesOpen || failure

  useEffect(() => {
    function onResize() {
      setViewport(readViewport())
    }
    onResize()
    window.addEventListener('resize', onResize)
    window.visualViewport?.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.visualViewport?.removeEventListener('resize', onResize)
    }
  }, [])

  useEffect(() => {
    if (phase !== 'generating') {
      setShowWait(false)
      return
    }
    const id = window.setTimeout(() => setShowWait(true), 150)
    return () => window.clearTimeout(id)
  }, [phase])

  useEffect(() => {
    if (phase !== 'won' || startedAt == null || endedAt == null) return
    if (scored.current === endedAt) return
    scored.current = endedAt
    const seconds = Math.min(999, Math.floor((endedAt - startedAt) / 1000))
    const result = recordBest(bestRef.current, config.preset, seconds)
    if (!result.improved) return
    setBest(result.best)
    setNewBest(seconds)
    persist({ best: result.best })
  }, [phase, startedAt, endedAt, config.preset])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isTyping(event.target) || event.target instanceof HTMLButtonElement) return
      if (event.key === 'F2') {
        event.preventDefault()
        setTimesOpen(false)
        newGame()
        return
      }
      if (event.code !== 'Space') return
      event.preventDefault()
      if (event.repeat || modalRef.current || stateRef.current.phase !== 'playing') return
      const index = hoverRef.current
      if (index == null) return
      const action = spaceAction(cellInfo(index), false)
      if (action === 'flag') doFlag(index)
      else if (action === 'chord') doChord(index)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => () => workerRef.current?.terminate(), [])

  const cellSize = useMemo(() => {
    const byWidth = Math.floor((viewport.w - 72) / config.width)
    const byHeight = Math.floor((viewport.h - 200) / config.height)
    const phone = viewport.w <= 520 || viewport.h <= 520
    if (phone) return Math.min(40, Math.max(24, zoom))
    return Math.max(16, Math.min(zoom, byWidth, byHeight))
  }, [viewport, config.width, config.height, zoom])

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

  function newGame(next = stateRef.current.config) {
    tokenRef.current += 1
    workerRef.current?.terminate()
    scored.current = null
    setNewBest(null)
    clearGesture()
    dispatch({ type: 'new', config: next })
  }

  function choosePreset(name: PresetName) {
    const next = configFromPreset(name)
    persist({ last: next })
    newGame(next)
  }

  function runGenerate(token: number, index: number, seed: number, attempt: number) {
    workerRef.current?.terminate()
    const worker = new Worker(new URL('../engine/generator.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    const current = stateRef.current.config
    worker.onmessage = (event: MessageEvent<GenerateResult>) => {
      if (token !== tokenRef.current) return
      if (!event.data.ok) {
        if (attempt === 0) {
          runGenerate(token, index, randomSeed(), 1)
          return
        }
        dispatch({ type: 'failed' })
        return
      }
      dispatch({ type: 'generated', mines: event.data.mines, now: Date.now() })
    }
    const request: GenerateRequest = {
      width: current.width,
      height: current.height,
      mineCount: current.mines,
      firstClick: index,
      seed,
      budgetMs: 1500,
    }
    worker.postMessage(request)
  }

  function doFirstClick(index: number) {
    const token = ++tokenRef.current
    dispatch({ type: 'begin', index })
    runGenerate(token, index, randomSeed(), 0)
  }

  function doReveal(index: number) {
    dispatch({ type: 'reveal', index, now: Date.now() })
  }

  function doFlag(index: number) {
    if (stateRef.current.phase !== 'playing') return
    dispatch({ type: 'flag', index })
  }

  function doChord(index: number) {
    dispatch({ type: 'chord', index, now: Date.now() })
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
  }

  function cellInfo(index: number) {
    const current = stateRef.current.board
    if (!current) return { revealed: false, count: 0 }
    return { revealed: current.revealed[index] === 1, count: current.counts[index]! }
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
    if (g.left && !info.revealed) {
      const flagged = stateRef.current.board?.flagged[index] === 1
      if (!flagged) return new Set([index])
    }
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
      } else if (button === 0 && !g.chord && !info.revealed && stateRef.current.board?.flagged[index] !== 1) {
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

  useEffect(() => {
    const grid = gridRef.current
    if (!grid) return
    let live: { id: number; index: number; x: number; y: number; moved: boolean; held: boolean } | null = null
    let timer = 0

    function cellAt(index: number) {
      const board = stateRef.current.board
      return {
        revealed: board ? board.revealed[index] === 1 : false,
        flagged: board ? board.flagged[index] === 1 : false,
        count: board ? board.counts[index]! : 0,
      }
    }

    function showPress(index: number) {
      const cell = cellAt(index)
      if (cell.revealed && cell.count > 0) {
        setPressed(touchApi.current.neighborPress(index))
        return
      }
      if (!cell.revealed && !cell.flagged) {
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

    function onStart(event: TouchEvent) {
      if (live || event.touches.length !== 1 || modalRef.current) return
      const touch = event.touches[0]!
      const index = indexFrom(event.target)
      if (index == null) return
      touchLock.current = Date.now() + 1000
      live = { id: touch.identifier, index, x: touch.clientX, y: touch.clientY, moved: false, held: false }
      hoverRef.current = index
      setSurprised(true)
      showPress(index)
      timer = window.setTimeout(() => {
        if (!live || live.moved || stateRef.current.phase !== 'playing') return
        if (touchAction(cellAt(live.index), 'long') !== 'flag') return
        live.held = true
        touchApi.current.doFlag(live.index)
        setPressed(new Set())
        navigator.vibrate?.(12)
      }, LONG_PRESS_MS)
    }

    function onMove(event: TouchEvent) {
      if (!live) return
      const touch = Array.from(event.touches).find((item) => item.identifier === live!.id)
      if (!touch) return
      touchLock.current = Date.now() + 1000
      const dx = touch.clientX - live.x
      const dy = touch.clientY - live.y
      if (dx * dx + dy * dy <= TOUCH_SLOP * TOUCH_SLOP) return
      live.moved = true
      window.clearTimeout(timer)
      setPressed(new Set())
    }

    function onEnd(event: TouchEvent) {
      if (!live) return
      const touch = Array.from(event.changedTouches).find((item) => item.identifier === live!.id)
      if (!touch) return
      event.preventDefault()
      touchLock.current = Date.now() + 700
      const current = live
      finishPress()
      if (current.moved || current.held || modalRef.current) return
      const phaseNow = stateRef.current.phase
      if (phaseNow === 'generating') return
      const action = touchAction(cellAt(current.index), 'tap')
      if (action === 'reveal') {
        if (phaseNow === 'ready') touchApi.current.doFirstClick(current.index)
        else if (phaseNow === 'playing') touchApi.current.doReveal(current.index)
      } else if (action === 'chord' && phaseNow === 'playing') {
        touchApi.current.doChord(current.index)
      }
    }

    grid.addEventListener('touchstart', onStart, { passive: false })
    grid.addEventListener('touchmove', onMove, { passive: false })
    grid.addEventListener('touchend', onEnd, { passive: false })
    grid.addEventListener('touchcancel', finishPress)
    return () => {
      window.clearTimeout(timer)
      grid.removeEventListener('touchstart', onStart)
      grid.removeEventListener('touchmove', onMove)
      grid.removeEventListener('touchend', onEnd)
      grid.removeEventListener('touchcancel', finishPress)
    }
  }, [])

  return (
    <div className="app" data-theme="classic" style={{ ['--cell' as string]: `${cellSize}px` }}>
      <header className="top">
        <h1>Minesweeper</h1>
        <p>No guessing. Every board can be solved by logic.</p>
      </header>

      <div className="toolbar">
        {PRESET_NAMES.map((name) => (
          <button
            key={name}
            type="button"
            className="btn"
            aria-pressed={config.preset === name}
            onClick={() => choosePreset(name)}
          >
            {PRESETS[name].label}
          </button>
        ))}
        <button type="button" className="btn" onClick={() => setTimesOpen(true)}>
          Best times
        </button>
      </div>

      <div className="panel">
        <Header
          minesLeft={minesLeft}
          mood={mood}
          startedAt={startedAt}
          endedAt={endedAt}
          running={phase === 'playing'}
          onNewGame={() => newGame()}
          onFacePress={setFaceDown}
        />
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
        />
      </div>

      {newBest != null && phase === 'won' && <p className="banner">New best · {newBest}s</p>}

      <label className="zoom">
        Zoom
        <input
          type="range"
          min={16}
          max={40}
          step={2}
          value={zoom}
          aria-label="Zoom"
          onChange={(event) => {
            const next = Number(event.target.value)
            setZoom(next)
            persist({ zoom: next })
          }}
        />
        <span>{cellSize}px</span>
      </label>
      <p className="help">
        Tap or click to reveal. Hold, right-click, or Space to flag. Tap or Space a number to clear around it.
      </p>

      {timesOpen && (
        <BestTimesDialog
          best={best}
          onClose={() => setTimesOpen(false)}
          onReset={() => {
            const cleared = { beginner: null, intermediate: null, expert: null }
            setBest(cleared)
            persist({ best: cleared })
          }}
        />
      )}
      {failure && (
        <Dialog title="No board found" onClose={() => newGame()}>
          <p className="hint">Couldn’t find a no-guess board — lower the mine count?</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => newGame()}>
              Try again
            </button>
            <button type="button" className="btn" onClick={playAnyway}>
              Play anyway
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function readViewport() {
  return {
    w: Math.min(window.innerWidth, document.documentElement.clientWidth),
    h: Math.min(window.innerHeight, document.documentElement.clientHeight),
  }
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
