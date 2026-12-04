/**
 * "Primeiros passos" on Início. Most items come from the clinic's real data (GET first-steps);
 * the few that only this device knows (link sent, app on the home screen) are kept here.
 */

export type FirstStepsData = {
  services: number
  hours: boolean
  published: boolean
  clients: number
  appointments: number
  /** Finished once on any device (0100): stays "Tudo pronto" everywhere. */
  completed?: boolean
}

/** Anything that may tick an item fires this so the checklist reads again. */
export const firstStepsEvent = 'luminix:first-steps'

export function notifyFirstSteps() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(firstStepsEvent))
}

type LocalFlag = 'link' | 'hidden'
const key = (scope: string, flag: LocalFlag) => `lx-first-steps/${scope}/${flag}`
const installedKey = 'lx-app-installed'

export function readFlag(scope: string, flag: LocalFlag) {
  try {
    return window.localStorage.getItem(key(scope, flag)) === '1'
  } catch {
    return false
  }
}

export function setFlag(scope: string, flag: LocalFlag, on = true) {
  try {
    if (on) window.localStorage.setItem(key(scope, flag), '1')
    else window.localStorage.removeItem(key(scope, flag))
  } catch {
    // Blocked storage: the item stays open, nothing else breaks.
  }
  notifyFirstSteps()
}

/** "Pronto, já adicionei" or the browser's own `appinstalled`: the app is on a home screen. */
export function rememberAppInstalled() {
  try {
    window.localStorage.setItem(installedKey, '1')
  } catch {
    // Same as above.
  }
  notifyFirstSteps()
}

export function appInstalled() {
  if (typeof window === 'undefined') return false
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (standalone) return true
  try {
    return window.localStorage.getItem(installedKey) === '1'
  } catch {
    return false
  }
}
