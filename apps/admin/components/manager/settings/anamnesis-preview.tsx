'use client'

import { Button } from '@heroui/react'
import { previewReady, previewScreens, type AnamnesisPreview } from '@luminix/contracts/anamnesis'
import { Globe, Smartphone, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clientAppOrigin, publicSiteOrigin } from '@/lib/public-site'
import './anamnesis-preview.css'

type Config = Omit<AnamnesisPreview, 'type' | 'step'>

/**
 * Every screen of the record as the client sees it. The frames run the app's and the site's own
 * wizard, so a change there shows here without anything to keep in sync.
 */
export function AnamnesisPreviewDialog({
  config,
  onClose,
}: {
  config: Config
  onClose: () => void
}) {
  const [device, setDevice] = useState<'app' | 'site'>('app')
  const [step, setStep] = useState('intro')
  const screens = previewScreens(config)
  const current = screens.some((screen) => screen.id === step) ? step : 'intro'
  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])

  return createPortal(
    <div className="anp" role="dialog" aria-modal="true" aria-label="Prévia da ficha">
      <div className="anp-box">
        <header>
          <strong>Como a cliente vê</strong>
          <div className="anp-switch" role="radiogroup" aria-label="Onde">
            <button role="radio" aria-checked={device === 'app'} onClick={() => setDevice('app')}>
              <Smartphone size={15} aria-hidden /> App
            </button>
            <button role="radio" aria-checked={device === 'site'} onClick={() => setDevice('site')}>
              <Globe size={15} aria-hidden /> Site
            </button>
          </div>
          <Button size="sm" variant="ghost" isIconOnly aria-label="Fechar" onPress={onClose}>
            <X size={18} />
          </Button>
        </header>
        <nav aria-label="Telas">
          {screens.map((screen, index) => (
            <button
              key={screen.id}
              aria-current={screen.id === current}
              onClick={() => setStep(screen.id)}
            >
              <span aria-hidden>{screen.emoji}</span>
              {index + 1}. {screen.title}
            </button>
          ))}
        </nav>
        <Frame
          key={device}
          origin={device === 'app' ? clientAppOrigin() : publicSiteOrigin()}
          path={device === 'app' ? '/previa-anamnese' : '/cliente/previa-anamnese'}
          message={{ ...config, type: 'luminix:anamnesis-preview', step: current }}
        />
      </div>
    </div>,
    document.body,
  )
}

function Frame({
  origin,
  path,
  message,
}: {
  origin: string
  path: string
  message: AnamnesisPreview
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(0)
  const payload = JSON.stringify(message)
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return
      if ((event.data as { type?: string })?.type === previewReady) setReady((count) => count + 1)
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [origin])
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage(JSON.parse(payload), origin)
  }, [ready, payload, origin])

  return (
    <div className="anp-phone">
      <iframe ref={frame} src={`${origin}${path}`} title="Prévia da ficha" />
    </div>
  )
}
