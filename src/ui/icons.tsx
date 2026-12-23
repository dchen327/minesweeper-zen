type IconProps = { crossed?: boolean }

export function MineIcon({ crossed = false }: IconProps) {
  return (
    <svg className="icon" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="6.2" fill="var(--icon)" />
      <path
        stroke="var(--icon)"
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

export function GearIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden>
      <path
        fill="var(--icon)"
        d="M13.2 3.2h5.6l.6 3.1a9 9 0 0 1 2.3 1.3l3-1.1 2.7 4.7-2.4 2.1a8.8 8.8 0 0 1 0 2.6l2.4 2.1-2.7 4.7-3-1.1a9 9 0 0 1-2.3 1.3l-.6 3.1h-5.6l-.6-3.1a9 9 0 0 1-2.3-1.3l-3 1.1-2.7-4.7 2.4-2.1a8.8 8.8 0 0 1 0-2.6l-2.4-2.1 2.7-4.7 3 1.1a9 9 0 0 1 2.3-1.3l.6-3.1z"
      />
      <circle cx="16" cy="16" r="4.1" fill="var(--panel)" />
    </svg>
  )
}

export function UndoIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden>
      <path
        fill="none"
        stroke="var(--icon)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M8 13h11.5a6.5 6.5 0 0 1 0 13H16"
      />
      <path fill="var(--icon)" d="M8 6.5 3.2 13 8 19.5V6.5z" />
    </svg>
  )
}

export function LightbulbIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden>
      <path
        fill="#f5c518"
        stroke="var(--icon)"
        strokeWidth="1.6"
        strokeLinejoin="round"
        d="M16 4.2a7.6 7.6 0 0 1 4.4 13.8c-.7.6-1.1 1.3-1.3 2.2H12.9c-.2-.9-.6-1.6-1.3-2.2A7.6 7.6 0 0 1 16 4.2z"
      />
      <path stroke="var(--icon)" strokeWidth="1.6" strokeLinecap="round" d="M13.2 22.6h5.6M13.8 24.8h4.4M14.5 27h3" />
    </svg>
  )
}

export function FlagIcon() {
  return (
    <svg className="icon" viewBox="0 0 32 32" aria-hidden>
      <path stroke="var(--icon)" strokeWidth="2" strokeLinecap="round" d="M9 4.5v23" />
      <path fill="var(--flag)" d="M10 5.5h13.5L18.2 11l5.3 5.5H10z" />
      <path stroke="var(--icon)" strokeWidth="2" strokeLinecap="round" d="M6.5 27.5h9" />
    </svg>
  )
}

export function FitIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path
        d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M4 4l6 6M20 4l-6 6M20 20l-6-6M4 20l6-6"
        fill="none"
        stroke="var(--icon)"
        strokeWidth="2.4"
      />
    </svg>
  )
}
