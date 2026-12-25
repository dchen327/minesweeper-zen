import { DEFAULT_THEME, readTheme, type ThemeChoice } from './themes/themes'
import type { Practice } from './engine/focus'
import { validSize } from './engine/placement'
import { configFromPreset, presetOf, type Config, type PresetName } from './presets'

const KEY = 'minesweeper-zen.v1'

export const ZOOM_MIN = 16
/** Desktop boards are also held to the window, so this only matters on huge screens. */
export const ZOOM_MAX = 240
/** Phones scroll a board larger than the screen, so there the limit is a usable size. */
export const ZOOM_MAX_TOUCH = 112
/** The cell size shown as 100%. */
export const ZOOM_BASE = 28

export function zoomPercent(size: number): number {
  return Math.round((size / ZOOM_BASE) * 100)
}

export function sizeFromPercent(percent: number): number {
  return clampZoom((percent / 100) * ZOOM_BASE)
}

export function clampZoom(size: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(size * 100) / 100))
}

export const MAX_SECONDS = 9999

export type BestTimes = Record<PresetName, number | null>
export type BestLists = Record<PresetName, number[]>

export type SaveData = {
  theme: ThemeChoice
  zoom: number
  /** Size the cells to fill the window instead of using `zoom`. */
  fit: boolean
  best: BestTimes
  last: Config
  training: boolean
  /** Training plays the easy moves. */
  autocomplete: boolean
  practice: Practice
  sound: boolean
  marks: boolean
  scores: BestLists
}

export function defaultSave(): SaveData {
  return {
    theme: DEFAULT_THEME,
    zoom: ZOOM_BASE,
    fit: false,
    best: { beginner: null, intermediate: null, expert: null },
    last: configFromPreset('intermediate'),
    training: false,
    autocomplete: true,
    practice: 'mixed',
    sound: false,
    marks: false,
    scores: { beginner: [], intermediate: [], expert: [] },
  }
}

/** Adds a finished time and keeps the best 10, fastest first. */
export function recordScore(scores: BestLists, preset: PresetName, seconds: number): BestLists {
  return { ...scores, [preset]: cleanScores([...scores[preset], seconds]) }
}

function cleanScores(list: unknown[]): number[] {
  return list
    .filter((value): value is number => typeof value === 'number' && value >= 0 && value <= 9999)
    .map((value) => Math.floor(value))
    .sort((a, b) => a - b)
    .slice(0, 10)
}

export function recordBest(
  best: BestTimes,
  preset: PresetName,
  seconds: number,
): { best: BestTimes; improved: boolean } {
  const previous = best[preset]
  if (previous != null && previous <= seconds) return { best, improved: false }
  return { best: { ...best, [preset]: seconds }, improved: true }
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultSave()
    return sanitize(JSON.parse(raw))
  } catch {
    return defaultSave()
  }
}

export function writeSave(save: SaveData): void {
  localStorage.setItem(KEY, JSON.stringify(save))
}

function sanitize(value: unknown): SaveData {
  const base = defaultSave()
  if (!value || typeof value !== 'object') return base
  const record = value as Partial<SaveData>
  const zoom = record.zoom
  if (typeof zoom === 'number' && Number.isFinite(zoom)) base.zoom = clampZoom(zoom)
  if (record.best && typeof record.best === 'object') {
    for (const name of ['beginner', 'intermediate', 'expert'] as const) {
      const time = record.best[name]
      if (time == null) base.best[name] = null
      else if (typeof time === 'number' && time >= 0 && time <= MAX_SECONDS) base.best[name] = Math.floor(time)
    }
  }
  const last = readConfig(record.last)
  if (last) base.last = last
  if (record.training === true) base.training = true
  if (record.autocomplete === false) base.autocomplete = false
  // Endgame had a setting of its own before the other kinds came.
  if ((record as { endgame?: unknown }).endgame === true) base.practice = 'endgame'
  if (record.practice && ['mixed', 'endgame', 'tangles', 'counting'].includes(record.practice)) base.practice = record.practice
  base.theme = readTheme(record.theme)
  if (record.fit === true) base.fit = true
  if (record.sound === true) base.sound = true
  if (record.marks === true) base.marks = true
  if (record.scores && typeof record.scores === 'object') {
    for (const name of ['beginner', 'intermediate', 'expert'] as const) {
      const list = record.scores[name]
      if (Array.isArray(list)) base.scores[name] = cleanScores(list)
    }
  }
  // Older saves kept only the single best time.
  for (const name of ['beginner', 'intermediate', 'expert'] as const) {
    const best = base.best[name]
    if (best != null && !base.scores[name].includes(best)) base.scores[name] = cleanScores([...base.scores[name], best])
  }
  return base
}

function readConfig(value: unknown): Config | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<Config>
  const { width, height, mines } = record
  if (typeof width !== 'number' || typeof height !== 'number' || typeof mines !== 'number') return null
  const preset = presetOf(width, height, mines)
  if (!preset || !validSize(width, height, mines)) return null
  return { width, height, mines, preset }
}
