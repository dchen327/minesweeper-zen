const SHAPES: Record<string, number> = {
  '0': 0b1111110,
  '1': 0b0110000,
  '2': 0b1101101,
  '3': 0b1111001,
  '4': 0b0110011,
  '5': 0b1011011,
  '6': 0b1011111,
  '7': 0b1110000,
  '8': 0b1111111,
  '9': 0b1111011,
  '-': 0b0000001,
}

const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const

/** Pads to three digits; values above 999 (up to `max`) grow a fourth. */
export function formatCounter(value: number, max = 999): string {
  const clamped = Math.max(-99, Math.min(max, value | 0))
  if (clamped < 0) return `-${String(-clamped).padStart(2, '0')}`
  return String(clamped).padStart(3, '0')
}

function Digit({ char }: { char: string }) {
  const bits = SHAPES[char] ?? 0
  return (
    <span className="digit" aria-hidden>
      {SEGMENTS.map((name, index) => (
        <span key={name} className={`seg ${name}${bits & (1 << (6 - index)) ? ' on' : ''}`} />
      ))}
    </span>
  )
}

export function Counter({ value, label, max, highlighted }: { value: number; label: string; max?: number; highlighted?: boolean }) {
  const shown = formatCounter(value, max)
  return (
    <div className={highlighted ? 'counter pattern' : 'counter'} role="img" aria-label={`${label}: ${value}${highlighted ? ', highlighted' : ''}`}>
      {[...shown].map((char, index) => <Digit key={index} char={char} />)}
    </div>
  )
}
