'use client'

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import Image from 'next/image'

/**
 * Link to the client area ("Acessar Meu Espaço", "Agendar"). The page covers itself with the
 * space's loading screen before leaving, so the visitor never sees the login being prepared.
 */
export function ClinicSpaceLink({
  href,
  name,
  logoUrl,
  className,
  style,
  children,
}: {
  href: string
  name: string
  logoUrl: string | null
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  const [leaving, setLeaving] = useState(false)
  // Back from the client area (bfcache): the cover must not stay up.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => event.persisted && setLeaving(false)
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])
  return (
    <>
      <a
        className={className}
        style={style}
        href={href}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
          event.preventDefault()
          setLeaving(true)
          // One frame for the cover to paint, then the client area loads behind it.
          window.setTimeout(() => window.location.assign(href), 60)
        }}
      >
        {children}
      </a>
      {leaving ? <ClinicEntering name={name} logoUrl={logoUrl} /> : null}
    </>
  )
}

export function ClinicEntering({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  return (
    <div className="clinic-entering" role="status" aria-live="polite">
      <span className="clinic-entering-glow" aria-hidden />
      <span className="clinic-entering-logo">
        {logoUrl ? (
          <Image src={logoUrl} alt="" width={84} height={84} unoptimized />
        ) : (
          name.trim().slice(0, 1).toLocaleUpperCase('pt-BR')
        )}
      </span>
      <strong>{name}</strong>
      <p>Abrindo o seu espaço…</p>
      <span className="clinic-entering-bar" aria-hidden />
    </div>
  )
}
