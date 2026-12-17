'use client'

import { CircleAlert, Info, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './dialog.css'

export type DialogTone = 'info' | 'warning' | 'danger'

type Action = { label: string; onPress: () => void; disabled?: boolean }

/**
 * A confirmation or warning in the client area: a window over the screen the client cannot miss,
 * never a card lost inside a page. `danger` is for what loses money or cannot be undone.
 * Escape and the backdrop choose the safe answer (the secondary action).
 */
export function AppDialog({
  open,
  tone = 'info',
  title,
  children,
  primary,
  secondary,
  busy = false,
  onClose,
}: {
  open: boolean
  tone?: DialogTone
  title: string
  children: ReactNode
  /** The answer that goes ahead (cancel, confirm). */
  primary: Action
  /** The safe way out (keep, go back). Without it a single "Entendi" button closes it. */
  secondary?: Action
  busy?: boolean
  onClose: () => void
}) {
  const titleId = useId()
  const bodyId = useId()
  const safe = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && !busy && onClose()
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    safe.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, busy, onClose])
  if (!open || typeof document === 'undefined') return null
  const Icon = tone === 'danger' ? TriangleAlert : tone === 'warning' ? CircleAlert : Info
  return createPortal(
    <div className="ca-dialog-wrap" onClick={() => !busy && onClose()}>
      <div
        className="ca-dialog"
        data-tone={tone}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onClick={(event) => event.stopPropagation()}
      >
        <span className="ca-dialog-icon" aria-hidden>
          <Icon size={28} />
        </span>
        <h2 id={titleId}>{title}</h2>
        <div id={bodyId} className="ca-dialog-body">
          {children}
        </div>
        <div className="ca-dialog-actions">
          {secondary ? (
            <button
              ref={safe}
              type="button"
              className="ca-dialog-secondary"
              disabled={busy || secondary.disabled}
              onClick={secondary.onPress}
            >
              {secondary.label}
            </button>
          ) : null}
          <button
            ref={secondary ? undefined : safe}
            type="button"
            className="ca-dialog-primary"
            data-tone={tone}
            disabled={busy || primary.disabled}
            onClick={primary.onPress}
          >
            {primary.label}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
