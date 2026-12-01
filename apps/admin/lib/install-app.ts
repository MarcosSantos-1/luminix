/**
 * "Baixar o app": the admin is a PWA (app/manifest.ts). Each browser installs it in a different
 * place, so we detect the device and the browser to show the right steps. Chrome/Edge/Samsung
 * on Android (and Chrome/Edge on computers) fire `beforeinstallprompt`: then one button installs
 * it directly. iPhone/iPad never do: the user adds it from the Share sheet.
 */

import { rememberAppInstalled } from './first-steps'

export type InstallOs = 'ios' | 'android' | 'macos' | 'windows' | 'linux' | 'other'
export type InstallBrowser =
  'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'opera' | 'other'
export type InstallDevice = {
  os: InstallOs
  browser: InstallBrowser
  mobile: boolean
  /** Already opened from the home screen / as an installed app. */
  standalone: boolean
  /** Instagram, Facebook, TikTok… built-in browsers cannot install: open in a real one. */
  inApp: string | null
}

type InstallChoice = { outcome: 'accepted' | 'dismissed' }
export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<InstallChoice>
}

let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
let listening = false

/** Starts listening once per page (the event fires early, usually before any modal opens). */
export function listenForInstallPrompt() {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferred = event as InstallPromptEvent
    listeners.forEach((notify) => notify())
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    rememberAppInstalled()
    listeners.forEach((notify) => notify())
  })
  // Chrome on Android installs a real app (WebAPK) only for pages with a service worker; the
  // push worker is the same file, registering it does not ask for notification permission.
  if ('serviceWorker' in navigator)
    void navigator.serviceWorker.register('/sw-push.js', { scope: '/' }).catch(() => null)
}

export function installPromptReady() {
  return deferred !== null
}

export function onInstallPromptChange(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}

/** Opens the browser's own install dialog. Resolves true when the user accepted. */
export async function promptInstall() {
  const event = deferred
  if (!event) return false
  deferred = null
  listeners.forEach((notify) => notify())
  await event.prompt()
  const choice = await event.userChoice.catch(() => ({ outcome: 'dismissed' as const }))
  return choice.outcome === 'accepted'
}

export function detectDevice(): InstallDevice {
  if (typeof navigator === 'undefined')
    return { os: 'other', browser: 'other', mobile: false, standalone: false, inApp: null }
  const ua = navigator.userAgent
  const touch = navigator.maxTouchPoints > 1
  // iPadOS reports itself as a Mac; touch gives it away.
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touch)
  const android = /Android/i.test(ua)
  const os: InstallOs = ios
    ? 'ios'
    : android
      ? 'android'
      : /Macintosh|Mac OS X/i.test(ua)
        ? 'macos'
        : /Windows/i.test(ua)
          ? 'windows'
          : /Linux|CrOS/i.test(ua)
            ? 'linux'
            : 'other'
  const browser: InstallBrowser = /SamsungBrowser/i.test(ua)
    ? 'samsung'
    : /EdgiOS|EdgA|Edg\//i.test(ua)
      ? 'edge'
      : /OPR\/|OPiOS|Opera/i.test(ua)
        ? 'opera'
        : /FxiOS|Firefox/i.test(ua)
          ? 'firefox'
          : /CriOS|Chrome|Chromium/i.test(ua)
            ? 'chrome'
            : /Safari/i.test(ua)
              ? 'safari'
              : 'other'
  const inApp = /Instagram/i.test(ua)
    ? 'Instagram'
    : /FBAN|FBAV|FB_IAB/i.test(ua)
      ? 'Facebook'
      : /musical_ly|TikTok|Bytedance/i.test(ua)
        ? 'TikTok'
        : /LinkedInApp/i.test(ua)
          ? 'LinkedIn'
          : null
  const narrow = window.matchMedia('(max-width: 820px)').matches
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  return {
    os,
    browser,
    // The OS decides first; on unknown systems a narrow touch screen counts as a phone.
    mobile: ios || android || (os === 'other' && narrow && touch),
    standalone,
    inApp,
  }
}

/** Browsers we can teach on each kind of device (the detected one comes first). */
export function browsersFor(os: InstallOs): InstallBrowser[] {
  if (os === 'ios') return ['safari', 'chrome', 'edge', 'firefox']
  if (os === 'android') return ['chrome', 'samsung', 'edge', 'firefox']
  if (os === 'macos') return ['chrome', 'safari', 'edge', 'firefox']
  return ['chrome', 'edge', 'firefox']
}

export const browserLabel: Record<InstallBrowser, string> = {
  safari: 'Safari',
  chrome: 'Chrome',
  edge: 'Edge',
  firefox: 'Firefox',
  samsung: 'Samsung Internet',
  opera: 'Opera',
  other: 'Outro navegador',
}

export type InstallGuide = {
  /** Can this browser install it at all? When not, `steps` explains where to go instead. */
  supported: boolean
  steps: string[]
  note?: string
}

/** Step-by-step, in the words each browser uses in Portuguese. */
export function installGuide(os: InstallOs, browser: InstallBrowser): InstallGuide {
  if (os === 'ios') {
    if (browser === 'safari')
      return {
        supported: true,
        steps: [
          'Toque em Compartilhar (o quadrado com a seta para cima), na barra de baixo.',
          'Role a lista e toque em “Adicionar à Tela de Início”.',
          'Confirme em “Adicionar”. O ícone do Luminix aparece junto dos seus apps.',
        ],
        note: 'Se não aparecer, toque em “Editar Ações” no fim da lista e ative “Adicionar à Tela de Início”.',
      }
    if (browser === 'chrome' || browser === 'edge')
      return {
        supported: true,
        steps: [
          `Toque em Compartilhar (o quadrado com a seta), ${browser === 'chrome' ? 'ao lado do endereço, no alto' : 'no menu ··· de baixo'}.`,
          'Toque em “Adicionar à Tela de Início”.',
          'Confirme em “Adicionar”.',
        ],
        note: 'Precisa do iOS 16.4 ou mais novo. Se a opção não aparecer, abra este endereço no Safari.',
      }
    return {
      supported: true,
      steps: [
        'Toque no menu (☰) no canto de baixo.',
        'Toque em Compartilhar e depois em “Adicionar à Tela de Início”.',
        'Confirme em “Adicionar”.',
      ],
      note: 'Se a opção não aparecer, abra este endereço no Safari: lá sempre funciona.',
    }
  }
  if (os === 'android') {
    if (browser === 'samsung')
      return {
        supported: true,
        steps: [
          'Toque no menu (☰), no canto de baixo.',
          'Toque em “Adicionar página a” e escolha “Tela inicial”.',
          'Confirme em “Adicionar”.',
        ],
      }
    if (browser === 'firefox')
      return {
        supported: true,
        steps: [
          'Toque no menu (⋮), ao lado do endereço.',
          'Toque em “Instalar” (ou “Adicionar à tela inicial”).',
          'Confirme em “Adicionar”.',
        ],
      }
    if (browser === 'edge')
      return {
        supported: true,
        steps: [
          'Toque no menu (···), na barra de baixo.',
          'Toque em “Adicionar ao telefone”.',
          'Confirme em “Instalar”.',
        ],
      }
    return {
      supported: true,
      steps: [
        'Toque no menu (⋮), no canto de cima, à direita.',
        'Toque em “Instalar app” (ou “Adicionar à tela inicial” → “Instalar”).',
        'Confirme em “Instalar”. O Luminix aparece na gaveta de apps.',
      ],
      note: 'Se aparecer só “Criar atalho”, atualize o Chrome na Play Store e tente de novo.',
    }
  }
  // Computers.
  if (browser === 'safari')
    return os === 'macos'
      ? {
          supported: true,
          steps: [
            'No menu do alto, clique em Arquivo.',
            'Clique em “Adicionar ao Dock”.',
            'Confirme em “Adicionar”. O Luminix abre como um app, fora do Safari.',
          ],
          note: 'Precisa do macOS Sonoma (14) ou mais novo.',
        }
      : { supported: false, steps: ['Use o Chrome ou o Edge para instalar.'] }
  if (browser === 'edge')
    return {
      supported: true,
      steps: [
        'Clique no ícone de instalar na barra de endereço (ou no menu ···).',
        'No menu, vá em “Aplicativos” → “Instalar este site como um aplicativo”.',
        'Confirme em “Instalar”.',
      ],
    }
  if (browser === 'chrome')
    return {
      supported: true,
      steps: [
        'Clique no ícone de instalar (um monitor com seta) no fim da barra de endereço.',
        'Ou abra o menu (⋮) → “Transmitir, salvar e compartilhar” → “Instalar página como app”.',
        'Confirme em “Instalar”.',
      ],
    }
  return {
    supported: false,
    steps: [
      `O ${browserLabel[browser]} não instala sites como app no computador.`,
      'Abra este endereço no Chrome ou no Edge e siga os passos de lá.',
    ],
  }
}

const dismissKey = 'lx-install-app-dismissed'
const askAgainDays = 7

/** Shown on its own only on phones, not installed yet, and not dismissed in the last days. */
export function shouldOfferInstall(device: InstallDevice) {
  if (!device.mobile || device.standalone) return false
  try {
    const last = Number(window.localStorage.getItem(dismissKey) ?? 0)
    return Date.now() - last > askAgainDays * 86_400_000
  } catch {
    return true
  }
}

export function rememberInstallDismissed() {
  try {
    window.localStorage.setItem(dismissKey, String(Date.now()))
  } catch {
    // Blocked storage: it may ask again next time, nothing else breaks.
  }
}
