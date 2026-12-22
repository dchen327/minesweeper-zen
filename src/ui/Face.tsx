export type Mood = 'happy' | 'wow' | 'cool' | 'dead'

type Props = {
  mood: Mood
  onClick: () => void
  onPressChange: (pressed: boolean) => void
}

export function Face({ mood, onClick, onPressChange }: Props) {
  // Start the new game on release rather than on click. Pressing the face
  // re-renders it (the surprised look), and phones sometimes drop the click
  // that should follow a re-render between finger down and finger up.
  return (
    <button
      type="button"
      className="face"
      aria-label="New game"
      title="New game (F2)"
      onClick={(event) => {
        // Keyboard activation (Enter/Space) fires click with detail 0.
        if (event.detail === 0) onClick()
      }}
      onPointerDown={() => onPressChange(true)}
      onPointerUp={(event) => {
        onPressChange(false)
        if (event.button === 0) onClick()
      }}
      onPointerCancel={() => onPressChange(false)}
      onPointerLeave={() => onPressChange(false)}
    >
      <svg viewBox="0 0 32 32" className="face-art" aria-hidden>
        <circle cx="16" cy="16" r="14" fill="#f6d32b" stroke="#c4a20a" strokeWidth="1" />
        {mood === 'dead' ? (
          <>
            <path stroke="#1a1a1a" strokeWidth="2" strokeLinecap="round" d="M9 10.5 14 15.5 M14 10.5 9 15.5 M18 10.5 23 15.5 M23 10.5 18 15.5" />
            <path d="M10 23c1.8-2.4 3.8-3.4 6-3.4s4.2 1 6 3.4" fill="none" stroke="#1a1a1a" strokeWidth="1.7" strokeLinecap="round" />
          </>
        ) : mood === 'cool' ? (
          <>
            <path fill="#1a1a1a" d="M6 11.5h20v6.2H6z" />
            <path fill="#7ec8ff" d="M7.2 12.6h7.2v4H7.2zM17.6 12.6H24.8v4H17.6z" />
            <path d="M10 22.5c1.6 2 3.6 3 6 3s4.4-1 6-3" fill="none" stroke="#1a1a1a" strokeWidth="1.7" strokeLinecap="round" />
          </>
        ) : mood === 'wow' ? (
          <>
            <circle cx="11.5" cy="13" r="2" fill="#1a1a1a" />
            <circle cx="20.5" cy="13" r="2" fill="#1a1a1a" />
            <ellipse cx="16" cy="22" rx="3.2" ry="3.6" fill="#1a1a1a" />
          </>
        ) : (
          <>
            <circle cx="11.5" cy="13.2" r="1.7" fill="#1a1a1a" />
            <circle cx="20.5" cy="13.2" r="1.7" fill="#1a1a1a" />
            <path d="M10 20.2c1.6 2.5 3.6 3.6 6 3.6s4.4-1.1 6-3.6" fill="none" stroke="#1a1a1a" strokeWidth="1.7" strokeLinecap="round" />
          </>
        )}
      </svg>
    </button>
  )
}
