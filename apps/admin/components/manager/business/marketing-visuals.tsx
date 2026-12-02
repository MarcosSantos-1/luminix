'use client'

import { MapPin, MessageCircle, Music2 } from 'lucide-react'
import { Outfit } from 'next/font/google'
import type { CSSProperties, ReactNode } from 'react'
import { channelLabel } from './marketing-model'
import { safeMarketingColor } from './marketing-art'

/** Display face of the Marketing page (same family as the site headings). */
export const display = Outfit({ subsets: ['latin'], weight: ['600', '800'], display: 'swap' })

export const photos = {
  salon: '/marketing/foto-salao.webp',
  nails: '/marketing/foto-manicure.webp',
  skin: '/marketing/foto-estetica.webp',
  massage: '/marketing/foto-massagem.webp',
  room: '/marketing/foto-sala.webp',
} as const

/** Photo that fits a title or service name; falls back to the room. */
export function photoFor(text: string) {
  const value = text.toLocaleLowerCase('pt-BR')
  if (/unha|manicure|esmalt/.test(value)) return photos.nails
  if (/cabelo|corte|color|mecha|escova/.test(value)) return photos.salon
  if (/pele|facial|sobrancelha|c[ií]lio|laser|peeling/.test(value)) return photos.skin
  if (/massagem|corpo|drenagem|relax/.test(value)) return photos.massage
  return photos.room
}

export type PosterShape = 'arch' | 'split' | 'blob'

/**
 * A piece of art drawn with CSS: photo or brand color, an asymmetric shape and a strong title.
 * It scales with its own width, so the same piece works as thumbnail and as large preview.
 */
export function Poster({
  title,
  eyebrow,
  footer,
  color,
  photo,
  shape = 'arch',
  ratio = 'post',
  className,
}: {
  title: string
  eyebrow?: string
  footer?: string
  color?: string
  photo?: string | null
  shape?: PosterShape
  ratio?: 'post' | 'story' | 'wide' | 'square'
  className?: string
}) {
  return (
    <span
      className={['mk-poster', className].filter(Boolean).join(' ')}
      data-shape={shape}
      data-ratio={ratio}
      data-photo={photo ? true : undefined}
      style={{ '--poster': safeMarketingColor(color) } as CSSProperties}
    >
      <span className="mk-poster-art" aria-hidden>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- local or signed private URL
          <img src={photo} alt="" loading="lazy" decoding="async" />
        ) : null}
      </span>
      {eyebrow ? <span className="mk-poster-eyebrow">{eyebrow}</span> : null}
      <span className={`mk-poster-title ${display.className}`}>{title || 'Seu título aqui'}</span>
      {footer ? <span className="mk-poster-footer">{footer}</span> : null}
    </span>
  )
}

export function ChannelIcon({ id, size = 15 }: { id: string; size?: number }) {
  const common = { width: size, height: size, 'aria-hidden': true } as const
  if (id === 'instagram')
    return (
      <svg {...common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="18" height="18" rx="5.5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.3" cy="6.7" r="1" fill="currentColor" stroke="none" />
      </svg>
    )
  if (id === 'facebook')
    return (
      <svg {...common} viewBox="0 0 24 24" fill="currentColor">
        <path d="M13.6 21v-8h2.7l.4-3.1h-3.1V8c0-.9.3-1.5 1.6-1.5h1.7V3.7c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.5-4 4.1v2.2H7.8V13h2.7v8z" />
      </svg>
    )
  if (id === 'whatsapp') return <MessageCircle {...common} />
  if (id === 'tiktok') return <Music2 {...common} />
  return <MapPin {...common} />
}

export function Channels({ ids }: { ids: string[] }) {
  if (!ids.length) return <span className="mk-channels">Sem rede</span>
  return (
    <span className="mk-channels">
      {ids.map((id) => (
        <span key={id} title={channelLabel(id)}>
          <ChannelIcon id={id} />
          <span className="mk-sr">{channelLabel(id)}</span>
        </span>
      ))}
    </span>
  )
}

/** Choice chips: one choice (radio) or several (toggle), in the panel's own style. */
export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  multiple,
  disabled,
  scroll,
}: {
  label: string
  options: readonly { id: T; label: ReactNode }[]
  value: T | T[]
  onChange: (id: T) => void
  multiple?: boolean
  disabled?: boolean
  scroll?: boolean
}) {
  return (
    <div
      className={scroll ? 'mk-chips is-scroll' : 'mk-chips'}
      role={multiple ? 'group' : 'radiogroup'}
      aria-label={label}
    >
      {options.map((option) => {
        const on = Array.isArray(value) ? value.includes(option.id) : value === option.id
        return (
          <button
            key={option.id}
            type="button"
            role={multiple ? undefined : 'radio'}
            aria-checked={multiple ? undefined : on}
            aria-pressed={multiple ? on : undefined}
            disabled={disabled}
            onClick={() => onChange(option.id)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function Panel({
  title,
  hint,
  actions,
  children,
  className,
}: {
  title: ReactNode
  hint?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={['mk-panel', className].filter(Boolean).join(' ')}>
      <header className="mk-panel-head">
        <div>
          <h3 className={display.className}>{title}</h3>
          {hint ? <p>{hint}</p> : null}
        </div>
        {actions ? <div className="mk-panel-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  )
}
