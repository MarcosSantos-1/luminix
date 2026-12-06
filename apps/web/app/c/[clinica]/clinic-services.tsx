'use client'

import { useEffect, useState } from 'react'
import { ClinicPortal } from './clinic-portal'
import Image from 'next/image'
import { CalendarDays, Clock3, Tag, X } from 'lucide-react'
import { serviceCategoryArt } from '../../../lib/clinic-categories'
import type { PublicService } from '../../../lib/public-clinic'
import { ClinicServiceCard } from './clinic-service-card'
import { ClinicSpaceLink } from './clinic-space-link'

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function servicePrice(service: PublicService) {
  if (service.priceType === 'quote') return 'Sob consulta'
  const cents = service.promoPriceCents ?? service.priceCents
  return `${service.priceType === 'from' ? 'A partir de ' : ''}${money.format(cents / 100)}`
}

/** Service cards that open a detail sheet with "Agendar" and "Falar com o espaço". */
export function ClinicServices({
  services,
  photos,
  slug,
  name,
  logoUrl,
  whatsapp,
  layout,
  showCategory = false,
}: {
  services: PublicService[]
  photos: Record<string, string | null | undefined>
  slug: string
  name: string
  logoUrl: string | null
  /** wa.me link, only when the space publishes its contacts. */
  whatsapp: string | null
  layout?: string
  showCategory?: boolean
}) {
  const [open, setOpen] = useState<PublicService | null>(null)
  return (
    <>
      <div className="clinic-service-grid" data-layout={layout}>
        {services.map((service) => (
          // A div with the button role: the card is an <article>, which a <button> cannot hold.
          <div
            key={service.id}
            role="button"
            tabIndex={0}
            className="clinic-service-open"
            onClick={() => setOpen(service)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                setOpen(service)
              }
            }}
            aria-label={`Ver detalhes de ${service.name}`}
          >
            <ClinicServiceCard
              service={service}
              photoUrl={photos[service.id]}
              showCategory={showCategory}
            />
          </div>
        ))}
      </div>
      {open ? (
        <ServiceSheet
          service={open}
          photo={photos[open.id] ?? null}
          slug={slug}
          name={name}
          logoUrl={logoUrl}
          whatsapp={whatsapp}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  )
}

function ServiceSheet({
  service,
  photo,
  slug,
  name,
  logoUrl,
  whatsapp,
  onClose,
}: {
  service: PublicService
  photo: string | null
  slug: string
  name: string
  logoUrl: string | null
  whatsapp: string | null
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose])
  const art = photo || serviceCategoryArt(service)
  const message = `Olá! Vi no site e quero saber mais sobre ${service.name}.`
  return (
    <ClinicPortal>
      <div className="clinic-sheet-backdrop" onClick={onClose}>
        <div
          className="clinic-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={service.name}
          onClick={(event) => event.stopPropagation()}
        >
          <div className={`clinic-sheet-photo${photo ? '' : ' is-art'}`}>
            {art ? (
              <Image src={art} alt="" fill sizes="(max-width: 600px) 100vw, 560px" unoptimized />
            ) : null}
            <button
              type="button"
              className="clinic-sheet-close"
              onClick={onClose}
              aria-label="Fechar"
            >
              <X size={20} aria-hidden />
            </button>
          </div>
          <div className="clinic-sheet-body">
            <span className="clinic-sheet-category">
              <Tag size={13} aria-hidden /> {service.category}
            </span>
            <h2>{service.name}</h2>
            {service.description ? <p>{service.description}</p> : null}
            <div className="clinic-sheet-facts">
              <span>
                <Clock3 size={16} aria-hidden /> {service.durationMinutes} min
              </span>
              <strong>
                {service.promoPriceCents != null && service.priceType !== 'quote' ? (
                  <s>{money.format(service.priceCents / 100)}</s>
                ) : null}
                {servicePrice(service)}
              </strong>
            </div>
            {service.homeAvailable ? (
              <small className="clinic-sheet-note">
                Também atendemos na sua casa. Escolha ao agendar.
              </small>
            ) : null}
            {service.bookingMode === 'manual_release' ? (
              <small className="clinic-sheet-note">
                Disponibilidade sob consulta com a equipe.
              </small>
            ) : null}
            <div className="clinic-sheet-actions">
              <ClinicSpaceLink
                className="clinic-sheet-primary"
                href={`/cliente?espaco=${encodeURIComponent(slug)}`}
                name={name}
                logoUrl={logoUrl}
              >
                <CalendarDays size={18} aria-hidden /> Agendar este serviço
              </ClinicSpaceLink>
              {whatsapp ? (
                <a
                  className="clinic-sheet-whatsapp"
                  href={`${whatsapp}?text=${encodeURIComponent(message)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <WhatsAppIcon /> Falar com o espaço
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </ClinicPortal>
  )
}

export function WhatsAppIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.79-1.47-1.76-1.65-2.05-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.6-.92-2.2-.24-.58-.49-.5-.67-.5h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.07.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.22 1.36.19 1.87.12.57-.09 1.75-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.5h-.01a9.43 9.43 0 0 1-4.8-1.31l-.35-.2-3.57.93.96-3.48-.23-.36a9.4 9.4 0 0 1-1.44-5.02c0-5.2 4.24-9.44 9.45-9.44a9.4 9.4 0 0 1 6.68 2.77 9.38 9.38 0 0 1 2.76 6.68c0 5.21-4.24 9.44-9.45 9.44m8.04-17.48A11.3 11.3 0 0 0 12.05.7C5.78.7.68 5.8.68 12.06c0 2 .52 3.96 1.52 5.68L.58 23.7l6.1-1.6a11.33 11.33 0 0 0 5.37 1.37h.01c6.26 0 11.36-5.1 11.37-11.36a11.3 11.3 0 0 0-3.34-8.04" />
    </svg>
  )
}

/** Floating "Falar no WhatsApp", only when the space publishes its contacts. */
export function ClinicWhatsAppButton({ href }: { href: string }) {
  return (
    <a
      className="clinic-whatsapp-fab"
      href={`${href}?text=${encodeURIComponent('Olá! Vim pelo site e gostaria de falar com vocês.')}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Falar com o espaço no WhatsApp"
    >
      <WhatsAppIcon size={26} />
      <span>Fale conosco</span>
    </a>
  )
}
