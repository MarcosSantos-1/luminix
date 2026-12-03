import type { ReactNode } from 'react'

const icon = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" width="20" height="20">
    {children}
  </svg>
)

/** Simple marks for "Como você descobriu?"; sources without one use their emoji. */
export const brandIcons: Record<string, ReactNode> = {
  instagram: icon(
    <g fill="none" stroke="#e1306c" strokeWidth="2">
      <rect x="3" y="3" width="18" height="18" rx="5.5" />
      <circle cx="12" cy="12" r="4.2" />
      <path d="M17.2 6.8h.01" strokeLinecap="round" strokeWidth="2.8" />
    </g>,
  ),
  google: icon(
    <g fill="none" strokeWidth="3.6">
      <path stroke="#ea4335" d="M18.4 6.2A8.6 8.6 0 0 0 4.4 7.9" />
      <path stroke="#fbbc05" d="M4.4 7.9a8.6 8.6 0 0 0 0 8.2" />
      <path stroke="#34a853" d="M4.4 16.1a8.6 8.6 0 0 0 13.9 1.8" />
      <path stroke="#4285f4" d="M18.3 17.9c1.7-1.6 2.5-3.9 2.2-6.1H12" />
    </g>,
  ),
  facebook: icon(
    <>
      <circle cx="12" cy="12" r="10" fill="#1877f2" />
      <path
        fill="#fff"
        d="M13.4 22v-7.2h2.4l.4-2.9h-2.8V10c0-.8.3-1.4 1.5-1.4h1.4V6.1a17 17 0 0 0-2.1-.1c-2.2 0-3.5 1.3-3.5 3.6v2.3H8.4v2.9h2.3V22z"
      />
    </>,
  ),
  tiktok: icon(
    <path
      fill="#111"
      d="M13.5 3h3a5 5 0 0 0 4 4.4v3a8 8 0 0 1-4-1.3v6.4a5.8 5.8 0 1 1-5.8-5.8c.3 0 .6 0 .9.1v3.1a2.8 2.8 0 1 0 1.9 2.6z"
    />,
  ),
  whatsapp: icon(
    <>
      <path
        fill="none"
        stroke="#1faf54"
        strokeWidth="2"
        strokeLinejoin="round"
        d="M3.5 20.5l1.3-4.3a8.6 8.6 0 1 1 3.1 3.1z"
      />
      <path
        fill="#1faf54"
        d="M8.6 7.9c.5-.5 1.2-.4 1.4.1l.8 1.9-.8 1c.8 1.6 1.9 2.6 3.4 3.4l.9-1 1.9.9c.4.3.3 1.3-.4 1.8-.9.7-2.3.6-4.1-.4a10 10 0 0 1-3.4-3.6c-.6-1.3-.5-3 .3-4.1z"
      />
    </>,
  ),
}
