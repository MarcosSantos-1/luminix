'use client'

import { useSyncExternalStore } from 'react'

/**
 * "Modo tour": enquanto o tour guiado está aberto, telas que mudam a agenda de verdade
 * (configurar um dia, criar um agendamento) deixam mexer, mas não salvam nada.
 */
let active = false
const listeners = new Set<() => void>()

export function setTourMode(next: boolean) {
  if (active === next) return
  active = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useTourMode() {
  return useSyncExternalStore(
    subscribe,
    () => active,
    () => false,
  )
}
