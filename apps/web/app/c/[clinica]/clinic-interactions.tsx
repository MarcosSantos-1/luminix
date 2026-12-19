'use client'

import Image from 'next/image'
import { useState, useSyncExternalStore } from 'react'
import { Check, Copy, MapPin } from 'lucide-react'

export function ClinicMiniMap({ address, autoLoad }: { address: string; autoLoad: boolean }) {
  const [loaded, setLoaded] = useState(false)

  return autoLoad || loaded ? (
    <iframe
      className="clinic-map-frame"
      title="Minimapa da localização no Google Maps"
      src={`https://maps.google.com/maps?q=${encodeURIComponent(address)}&output=embed`}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  ) : (
    <button className="clinic-map-preview" type="button" onClick={() => setLoaded(true)}>
      <MapPin size={25} aria-hidden />
      <span>Carregar minimapa</span>
    </button>
  )
}

export function ClinicSpaceCode({ code }: { code: string }) {
  const [state, setState] = useState<'' | 'copied' | 'manual'>('')
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setState('copied')
      window.setTimeout(() => setState(''), 2200)
    } catch {
      setState('manual')
    }
  }
  return (
    <div className="clinic-app-code" data-state={state || undefined}>
      <span>Código do espaço</span>
      <button type="button" onClick={() => void copyCode()} aria-label="Copiar código do espaço">
        <code>{code}</code>
        {state === 'copied' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
      </button>
      <small role="status">
        {state === 'copied'
          ? 'Copiado! Use no app para achar o espaço.'
          : state === 'manual'
            ? 'Selecione e copie o código acima.'
            : 'Toque para copiar e use no app.'}
      </small>
    </div>
  )
}

type Device = 'android' | 'ios' | 'other'
function readDevice(): Device {
  const agent = navigator.userAgent
  if (/android/i.test(agent)) return 'android'
  // iPadOS reports a Mac user agent; touch points tell it apart.
  if (/iphone|ipad|ipod/i.test(agent) || (/macintosh/i.test(agent) && navigator.maxTouchPoints > 1))
    return 'ios'
  return 'other'
}
const stores = {
  android: { image: '/clinic/google-play.webp', small: 'Em breve no', name: 'Google Play' },
  ios: { image: '/clinic/app-store.webp', small: 'Em breve na', name: 'App Store' },
} as const

/**
 * App store buttons. On a phone, only the store of that phone; on a computer (or before the
 * device is known, as on the server), both stores. The apps are not in the stores yet, so the
 * buttons stay disabled and always say "Em breve" (without it, a phone showed a dead button).
 */
export function ClinicAppStores() {
  const device = useSyncExternalStore(
    () => () => {},
    readDevice,
    () => 'other' as Device,
  )
  const shown = device === 'other' ? (['android', 'ios'] as const) : [device]
  return (
    <div className="clinic-app-stores" data-device={device} aria-label="Lojas de aplicativos">
      {shown.map((kind) => (
        <button
          key={kind}
          className="clinic-app-store"
          type="button"
          disabled
          aria-label={`${stores[kind].small} ${stores[kind].name}`}
        >
          <Image src={stores[kind].image} alt="" width={24} height={24} unoptimized />
          <span>
            <small>{stores[kind].small}</small>
            <strong>{stores[kind].name}</strong>
          </span>
        </button>
      ))}
    </div>
  )
}
