'use client'

import { useEffect } from 'react'

/** The client area never asks to be installed: the browser's own invitation is held back. */
export function HoldInstallPrompt() {
  useEffect(() => {
    const hold = (event: Event) => event.preventDefault()
    window.addEventListener('beforeinstallprompt', hold)
    return () => window.removeEventListener('beforeinstallprompt', hold)
  }, [])
  return null
}
