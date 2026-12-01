'use client'

import { useState } from 'react'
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
