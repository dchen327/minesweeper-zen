export type Mode = 'light' | 'dark'

/** Each id has its colors in classic.css. The first in each list is the default. */
export const THEMES = {
  light: {
    classic: 'Classic',
    soft: 'Soft classic',
    stone: 'Stone',
    clay: 'Clay',
    mushroom: 'Mushroom',
    dusk: 'Dusk',
  },
  dark: { charcoal: 'Charcoal', graphite: 'Graphite', midnight: 'Midnight', warm: 'Warm night', dim: 'Low contrast' },
} as const satisfies Record<Mode, Record<string, string>>

/** The player's theme for each mode, so switching modes and back keeps both choices. */
export type ThemeChoice = { mode: Mode; light: string; dark: string }

export const DEFAULT_THEME: ThemeChoice = { mode: 'light', light: 'classic', dark: 'charcoal' }

/** Reads a saved choice, replacing anything unknown with the default. */
export function readTheme(value: unknown): ThemeChoice {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Partial<ThemeChoice>
  const pick = (mode: Mode) => {
    // Soft gray was replaced by Soft classic.
    const id = saved[mode] === 'gray' ? 'soft' : saved[mode]
    return typeof id === 'string' && Object.hasOwn(THEMES[mode], id) ? id : DEFAULT_THEME[mode]
  }
  return { mode: saved.mode === 'dark' ? 'dark' : 'light', light: pick('light'), dark: pick('dark') }
}
