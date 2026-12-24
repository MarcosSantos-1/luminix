'use client'

import { useSyncExternalStore } from 'react'
import { COOKIE_KEY as KEY, COOKIE_MAX_AGE as YEAR } from './cookie-consent-boot'

/**
 * Escolha de cookies da pessoa (LGPD): 'all' liga as estatísticas (Google Analytics e Pixel da Meta),
 * 'essential' deixa só o necessário. Fica no aparelho por 12 meses e pode ser trocada a qualquer
 * momento em /cookies. Sem escolha ('none'), nada de estatística roda.
 */
export type CookieChoice = 'all' | 'essential'
/** 'pending' = ainda não leu o aparelho (servidor e primeira pintura). */
export type CookieState = CookieChoice | 'none' | 'pending'

const EVENT = 'luminix:cookie-consent-change'

function read(): CookieState {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return 'none'
    const saved = JSON.parse(raw) as { choice?: string; at?: number }
    if (!saved.at || Date.now() - saved.at > YEAR) return 'none'
    return saved.choice === 'all' || saved.choice === 'essential' ? saved.choice : 'none'
  } catch {
    return 'none'
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function useCookieState(): CookieState {
  return useSyncExternalStore(subscribe, read, () => 'pending' as const)
}

/** Apaga os cookies do Google Analytics (_ga*) e do Pixel da Meta (_fbp, _fbc) deste endereço. */
function clearAnalyticsCookies() {
  const host = window.location.hostname
  const parts = host.split('.')
  const domains = ['', host, `.${host}`]
  for (let i = 1; i < parts.length - 1; i++) domains.push(`.${parts.slice(i).join('.')}`)
  for (const entry of document.cookie.split(';')) {
    const name = entry.split('=')[0]?.trim()
    if (!name || !(name.startsWith('_ga') || name === '_fbp' || name === '_fbc')) continue
    for (const domain of domains)
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`
  }
}

function change(next: CookieChoice | null) {
  const before = read()
  if (next) localStorage.setItem(KEY, JSON.stringify({ choice: next, at: Date.now() }))
  else localStorage.removeItem(KEY)
  window.dispatchEvent(new Event(EVENT))
  // The Google and Meta scripts cannot be unloaded: when the person takes the permission back, clean up
  // and reload the page without it.
  if (before === 'all' && next !== 'all') {
    clearAnalyticsCookies()
    window.location.reload()
  }
}

export const saveCookieChoice = (choice: CookieChoice) => change(choice)
/** "Mudar minha escolha": apaga a escolha e o aviso volta a perguntar. */
export const resetCookieChoice = () => change(null)
