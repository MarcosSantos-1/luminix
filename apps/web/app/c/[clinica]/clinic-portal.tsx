'use client'

import { useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const noop = () => () => {}

/**
 * Draws a dialog straight under the site's root (.clinic-site, which carries the theme), above everything.
 * Entry animations leave a transform on page sections, and a fixed dialog inside a transformed
 * box stays trapped in the page flow instead of covering the screen.
 */
export function ClinicPortal({ children }: { children: ReactNode }) {
  const host = useSyncExternalStore(
    noop,
    () => document.querySelector<HTMLElement>('.clinic-site') ?? document.body,
    () => null,
  )
  return host ? createPortal(children, host) : null
}
