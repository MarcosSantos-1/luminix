'use client'

import { useSyncExternalStore } from 'react'

// Luminix news (home banner, "Atualização Luminix", product notices) stay hidden until the
// owner's dashboard publishes them. The manager's Debug menu shows them on this device.
const key = 'luminix:debug-news'
const event = 'luminix:debug-news'

export function setDebugNews(on: boolean) {
  if (on) localStorage.setItem(key, '1')
  else localStorage.removeItem(key)
  window.dispatchEvent(new Event(event))
}

function subscribe(listener: () => void) {
  window.addEventListener(event, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(event, listener)
    window.removeEventListener('storage', listener)
  }
}

export function useDebugNews() {
  return useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key) === '1',
    () => false,
  )
}
