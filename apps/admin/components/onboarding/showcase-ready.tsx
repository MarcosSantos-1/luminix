'use client'

import { Checkbox, Label } from '@heroui/react'
import { ExternalLink, Flower2, Settings2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DaySchedule, Payload } from '@/components/onboarding/model'
import { publicSiteOrigin } from '@/lib/public-site'

/** Open periods of a day: the opening hours minus its breaks. */
function periods(day: DaySchedule) {
  if (!day.enabled) return []
  const breaks = [...day.breaks].sort((left, right) => left.start.localeCompare(right.start))
  const result: { start: string; end: string }[] = []
  let cursor = day.start
  for (const pause of breaks) {
    if (pause.start > cursor) result.push({ start: cursor, end: pause.start })
    if (pause.end > cursor) cursor = pause.end
  }
  if (day.end > cursor) result.push({ start: cursor, end: day.end })
  return result
}

/**
 * What the public site will show once the onboarding is completed, in the same shape the site
 * receives from the API (`PublicClinic`), built from the draft so it works before publishing.
 */
export function showcaseFromPayload(
  payload: Payload,
  code: string,
  publication: { address: boolean; contacts: boolean },
) {
  const clinic = payload.clinic
  const year = Number(clinic.foundedYear)
  return {
    slug: code,
    code,
    name: payload.name.trim() || 'Seu espaço',
    theme: clinic.theme || 'rosa',
    foundedYear: Number.isInteger(year) && year >= 1890 ? year : null,
    logoUrl: clinic.logoUrl ?? null,
    whatsapp: publication.contacts ? clinic.whatsapp || null : null,
    instagram: publication.contacts ? clinic.instagram || null : null,
    facebook: publication.contacts ? clinic.facebook || null : null,
    website: publication.contacts ? clinic.website || null : null,
    location: publication.address
      ? {
          line: clinic.addressLine || null,
          number: clinic.addressNumber || null,
          district: clinic.addressDistrict || null,
          city: clinic.city || null,
          state: clinic.state || null,
          postalCode: clinic.postalCode || null,
        }
      : null,
    hours: payload.businessHours.map((day) => ({
      weekday: day.weekday,
      available: day.enabled,
      periods: periods(day),
    })),
    services: payload.services.map((service) => ({
      id: service.id,
      name: service.name,
      category: service.category,
      description: service.description || null,
      priceCents: service.priceCents,
      priceType: service.priceType,
      durationMinutes: service.durationMinutes,
      bookingMode: service.bookingMode,
    })),
    // What the space gets on day one: the "links" page (migrations 0108/0135).
    style: 'links',
    layout: { linksFeatured: false, linksGallery: false },
    // The category chosen in "Espaço" picks the background; empty follows the services.
    heroCategory: clinic.category,
    links: [
      {
        kind: 'booking',
        label: payload.services.some((service) => service.evaluation)
          ? 'Agendar avaliação'
          : 'Agendar horário',
      },
      { kind: 'client', label: 'Acessar Minha área' },
      { kind: 'services', label: 'Serviços e valores' },
      // Only what was filled in: an empty button never shows on the site.
      ...[
        { kind: 'whatsapp', label: 'Falar no WhatsApp', filled: clinic.whatsapp },
        { kind: 'instagram', label: 'Instagram', filled: clinic.instagram },
        { kind: 'facebook', label: 'Facebook', filled: clinic.facebook },
        { kind: 'website', label: 'Site', filled: clinic.website },
      ]
        .filter((link) => publication.contacts && link.filled.trim())
        .map(({ kind, label }) => ({ kind, label })),
      ...(publication.address ? [{ kind: 'location', label: 'Como chegar' }] : []),
    ],
    featured: [],
    gallery: [],
    servicePhotos: [],
    hidden: [],
  }
}

/** The address only goes public for a space with a real storefront address. */
export function defaultPublication(payload: Payload) {
  const clinic = payload.clinic
  return {
    address: !clinic.homeService && Boolean(clinic.addressLine?.trim()),
    contacts: true,
  }
}

/**
 * Last step: the site is already built from the previous steps and goes live on completion.
 * A small live preview (the site's own /c/previa page, fed by postMessage); a click opens the
 * same preview in a new tab. Fine-tuning lives in Configurações → Site.
 */
export function ShowcaseReady({
  payload,
  code,
  preview = false,
  sendLink,
  onSendLinkChange,
}: {
  payload: Payload
  code: string
  preview?: boolean
  sendLink: boolean
  onSendLinkChange: (send: boolean) => void
}) {
  const origin = publicSiteOrigin()
  const frame = useRef<HTMLIFrameElement>(null)
  const [frameReady, setFrameReady] = useState(false)
  const clinic = useMemo(
    () => showcaseFromPayload(payload, code, defaultPublication(payload)),
    [payload, code],
  )
  const opened = useRef<Window | null>(null)
  const screen = useRef<HTMLSpanElement>(null)

  // The site renders at a phone's width (how clients open it) and is scaled to the card.
  useEffect(() => {
    const element = screen.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      element.style.setProperty('--ob2-showcase-scale', String(entry.contentRect.width / 390))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const sendTo = useCallback(
    (target: Window | null | undefined) =>
      target?.postMessage({ type: 'luminix:preview', clinic }, origin),
    [clinic, origin],
  )

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin) return
      if ((event.data as { type?: string })?.type !== 'luminix:preview-ready') return
      if (event.source === frame.current?.contentWindow) setFrameReady(true)
      else if (event.source && event.source === opened.current) sendTo(opened.current)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [origin, sendTo])

  useEffect(() => {
    if (frameReady) sendTo(frame.current?.contentWindow)
  }, [frameReady, sendTo])

  function openInNewTab() {
    // Not `noopener`: the new tab announces itself and receives the preview from this page.
    opened.current = window.open(`${origin}/c/previa`, '_blank')
  }

  return (
    <section className="ob2-showcase" aria-labelledby="ob2-showcase-title">
      <div className="ob2-showcase-copy">
        <span className="ob2-showcase-eyebrow">
          <Flower2 size={14} aria-hidden /> Site gratuito
        </span>
        <h3 id="ob2-showcase-title">Seu site já está pronto</h3>
        <p>
          Uma página de links com o que você preencheu: logo, cores, serviços com preços,
          agendamento, área da cliente e os seus contatos.{' '}
          {preview ? 'Aqui ele aparece como prévia.' : 'Entra no ar assim que você concluir.'}
        </p>
        <p className="ob2-showcase-note">
          <Settings2 size={15} aria-hidden />
          <span>
            Quer outro formato, fotos ou galeria? Ou não quer aparecer no Google? Depois é só ir em{' '}
            <strong>Configurações → Site</strong>.
          </span>
        </p>
        {preview ? null : (
          <Checkbox className="ob2-showcase-send" isSelected={sendLink} onChange={onSendLinkChange}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>
                Enviar no meu WhatsApp o link e uma mensagem pronta para as clientes, ao concluir
              </Label>
            </Checkbox.Content>
          </Checkbox>
        )}
      </div>
      <button
        type="button"
        className="ob2-showcase-preview"
        onClick={openInNewTab}
        aria-label="Abrir a prévia do site em outra aba"
      >
        <span className="ob2-showcase-screen" aria-hidden ref={screen}>
          <iframe ref={frame} src={`${origin}/c/previa`} title="" tabIndex={-1} />
          {!frameReady ? <span className="ob2-showcase-loading">Montando a prévia…</span> : null}
        </span>
        <span className="ob2-showcase-open">
          <ExternalLink size={15} aria-hidden /> Ver o site em outra aba
        </span>
      </button>
    </section>
  )
}
