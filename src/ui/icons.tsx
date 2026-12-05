type IconProps = { crossed?: boolean }

export function MineIcon({ crossed = false }: IconProps) {
  return (
    <svg className="icon" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="6.2" fill="#1a1a1a" />
      <path
        stroke="#1a1a1a"
        strokeWidth="2.2"
        strokeLinecap="round"
        d="M16 3.5v6.2M16 22.3v6.2M3.5 16h6.2M22.3 16h6.2M6.4 6.4l4.4 4.4M21.2 21.2l4.4 4.4M6.4 25.6l4.4-4.4M21.2 10.8l4.4-4.4"
      />
      <circle cx="13.6" cy="13.4" r="1.7" fill="#fff" />
      {crossed && (
        <path stroke="#e10600" strokeWidth="3" strokeLinecap="round" d="M7 7 L25 25 M25 7 L7 25" />
      )}
    </svg>
  )
}

export function FlagIcon() {
  return (
    <svg className="icon" viewBox="0 0 32 32" aria-hidden>
      <path stroke="#1a1a1a" strokeWidth="2" strokeLinecap="round" d="M9 4.5v23" />
      <path fill="#de1b1b" d="M10 5.5h13.5L18.2 11l5.3 5.5H10z" />
      <path stroke="#1a1a1a" strokeWidth="2" strokeLinecap="round" d="M6.5 27.5h9" />
    </svg>
  )
}
