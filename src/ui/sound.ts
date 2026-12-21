export type Cue = 'reveal' | 'flood' | 'flag' | 'win' | 'lose'

let context: AudioContext | null = null
let master: GainNode | null = null

/** Browsers only start audio inside a user gesture, so call this from one. */
export function unlockSound(): void {
  if (!context) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    context = new Ctor()
    master = context.createGain()
    master.gain.value = 0.18
    master.connect(context.destination)
  }
  if (context.state === 'suspended') void context.resume()
}

function tone(frequency: number, start: number, length: number, peak: number, type: OscillatorType = 'sine') {
  if (!context || !master) return
  const at = context.currentTime + start
  const osc = context.createOscillator()
  const gain = context.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(frequency, at)
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(peak, at + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  osc.connect(gain)
  gain.connect(master)
  osc.start(at)
  osc.stop(at + length + 0.02)
}

export function playCue(cue: Cue): void {
  if (!context || context.state !== 'running') return
  switch (cue) {
    case 'reveal':
      tone(880, 0, 0.08, 0.35)
      break
    case 'flood':
      tone(660, 0, 0.12, 0.3)
      tone(990, 0.04, 0.14, 0.22)
      break
    case 'flag':
      tone(392, 0, 0.1, 0.4, 'triangle')
      break
    case 'win':
      tone(523.25, 0, 0.5, 0.35)
      tone(659.25, 0.12, 0.5, 0.3)
      tone(783.99, 0.24, 0.8, 0.3)
      break
    case 'lose':
      tone(220, 0, 0.5, 0.35, 'triangle')
      tone(164.81, 0.18, 0.7, 0.3, 'triangle')
      break
  }
}
