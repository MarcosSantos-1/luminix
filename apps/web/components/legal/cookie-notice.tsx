'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'

const key = 'luminix:cookie-notice'
const year = 365 * 86_400_000

/** Essential-only notice: informs, links the policy and remembers for a year. */
export function CookieNotice() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const seen = Number(localStorage.getItem(key) ?? 0)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the device once
    if (!seen || Date.now() - seen > year) setOpen(true)
  }, [])
  if (!open) return null
  return (
    <aside className="cookie-notice" aria-label="Aviso de cookies">
      <p>
        Usamos só cookies essenciais para você entrar e o site funcionar. Nada de publicidade.{' '}
        <Link href="/cookies">Saiba mais</Link>
      </p>
      <button
        type="button"
        onClick={() => {
          localStorage.setItem(key, String(Date.now()))
          setOpen(false)
        }}
      >
        Entendi
      </button>
    </aside>
  )
}
