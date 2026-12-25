export type PresetName = 'beginner' | 'intermediate' | 'expert'

export type Config = {
  width: number
  height: number
  mines: number
  preset: PresetName
}

export const PRESETS: Record<PresetName, { width: number; height: number; mines: number; label: string }> = {
  beginner: { width: 9, height: 9, mines: 10, label: 'Beginner' },
  intermediate: { width: 16, height: 16, mines: 40, label: 'Intermediate' },
  expert: { width: 30, height: 16, mines: 99, label: 'Expert' },
}

export function configFromPreset(preset: PresetName): Config {
  const entry = PRESETS[preset]
  return { width: entry.width, height: entry.height, mines: entry.mines, preset }
}

export function presetOf(width: number, height: number, mines: number): PresetName | null {
  for (const name of Object.keys(PRESETS) as PresetName[]) {
    const preset = PRESETS[name]
    if (preset.width === width && preset.height === height && preset.mines === mines) return name
  }
  return null
}

/** Training on a phone held upright deals boards that are all in view, so there is nothing to pan to. */
const PHONE: Record<'intermediate' | 'expert', { width: number; height: number; mines: number }> = {
  intermediate: { width: 11, height: 17, mines: 30 },
  expert: { width: 11, height: 17, mines: 36 },
}

export function trainingConfig(preset: 'intermediate' | 'expert', phone: boolean): Config {
  return phone ? { ...PHONE[preset], preset } : configFromPreset(preset)
}

/** The level of a training board of either size. */
export function trainingPresetOf(width: number, height: number, mines: number): PresetName | null {
  for (const name of ['intermediate', 'expert'] as const) {
    const phone = PHONE[name]
    if (phone.width === width && phone.height === height && phone.mines === mines) return name
  }
  return presetOf(width, height, mines)
}
