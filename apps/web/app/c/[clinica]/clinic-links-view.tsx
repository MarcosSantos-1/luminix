import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowUpRight,
  CalendarDays,
  Images,
  Link2,
  ListChecks,
  MapPin,
  MessageCircle,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import { defaultSiteLinks } from '@luminix/contracts/site-links'
import { heroFiles } from '@luminix/contracts/hero-art'
import { siteLayout } from '@luminix/contracts/site-layout'
import { serviceCategoryArt } from '../../../lib/clinic-categories'
import { Brand } from '../../../components/brand'
import {
  clinicServicePhotos,
  publicLink,
  showcaseServices,
  whatsappLink,
  type PublicClinic,
} from '../../../lib/public-clinic'
import { ClinicBookingButton } from './clinic-booking'

const icons: Record<string, LucideIcon> = {
  booking: CalendarDays,
  services: ListChecks,
  gallery: Images,
  whatsapp: MessageCircle,
  location: MapPin,
  client: UserRound,
  custom: Link2,
}
const socialArt: Record<string, string> = {
  instagram: '/clinic/social/instagram.webp',
  facebook: '/clinic/social/facebook.webp',
  website: '/clinic/social/website.webp',
}

function safeUrl(value: string | undefined) {
  if (!value) return null
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

/** "links" page style: one column of buttons over a full-screen background, like a link-in-bio. */
export function ClinicLinksView({
  clinic,
  theme,
  demo,
  editing,
}: {
  clinic: PublicClinic
  theme: string
  demo: boolean
  editing: boolean
}) {
  const hidden = new Set(clinic.hidden ?? [])
  const slug = encodeURIComponent(clinic.slug)
  const contact = whatsappLink(clinic.whatsapp)
  const location = clinic.location
  const address = location
    ? [location.line, location.number, location.district, location.city, location.state]
        .filter(Boolean)
        .join(', ')
    : ''
  const background = clinic.linksBgUrl ?? heroFiles(clinic.hero).bg
  const layout = siteLayout(clinic.layout)
  const fit = background ? layout.bgFit : 'cover'
  const focus = { top: 'center top', center: 'center', bottom: 'center bottom' }[layout.bgFocus]
  const featured = layout.linksFeatured ? showcaseServices(clinic).slice(0, 6) : []
  const photos = clinicServicePhotos(clinic)
  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
  const links = clinic.links?.length ? clinic.links : defaultSiteLinks
  const evaluationUrl = contact
    ? `${contact}?text=${encodeURIComponent('Olá! Gostaria de agendar uma avaliação.')}`
    : null

  const target = (kind: string, url?: string): string | null => {
    switch (kind) {
      case 'services':
        return `/c/${slug}/servicos`
      case 'gallery':
        return clinic.gallery?.length ? `/c/${slug}/galeria` : null
      case 'whatsapp':
        return contact
      case 'instagram':
      case 'facebook':
      case 'website':
        return publicLink(clinic[kind], kind)
      case 'location':
        return address
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
          : null
      case 'client':
        return `/cliente?espaco=${slug}`
      case 'custom':
        return safeUrl(url)
      default:
        return null
    }
  }

  return (
    <div
      className="clinic-site clinic-links"
      data-theme={theme}
      data-style="links"
      data-font={layout.font}
      data-radius={layout.radius}
      data-buttons={layout.buttons}
      data-fit={fit}
      id="topo"
    >
      <div className="clinic-links-bg" aria-hidden="true">
        {background ? (
          <Image
            src={background}
            alt=""
            fill
            sizes="100vw"
            preload
            unoptimized
            style={{ objectPosition: focus }}
          />
        ) : null}
      </div>
      {background && fit === 'split' ? (
        <div className="clinic-links-photo" aria-hidden="true">
          <Image
            src={background}
            alt=""
            fill
            sizes="(max-width: 860px) 100vw, 46vw"
            unoptimized
            style={{ objectPosition: focus }}
          />
        </div>
      ) : null}
      {demo && (
        <div className="clinic-demo">
          Página demonstrativa · Nenhum agendamento é realizado aqui.
        </div>
      )}
      <main className="clinic-links-main" {...(editing ? { 'data-edit': 'cover' } : {})}>
        <div className="clinic-links-avatar">
          {clinic.logoUrl ? (
            <Image src={clinic.logoUrl} alt="" width={104} height={104} unoptimized />
          ) : (
            <span>{clinic.name.trim().slice(0, 1).toLocaleUpperCase('pt-BR')}</span>
          )}
        </div>
        <h1>{clinic.name}</h1>
        {clinic.subtitle && <p className="clinic-links-subtitle">{clinic.subtitle}</p>}
        {!hidden.has('socials') && (
          <nav className="clinic-links-socials" aria-label="Redes sociais">
            {(['instagram', 'facebook', 'website'] as const).map((kind) => {
              const url = publicLink(clinic[kind], kind)
              return url ? (
                <a
                  key={kind}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={kind}
                >
                  <Image src={socialArt[kind]} alt="" width={22} height={22} unoptimized />
                </a>
              ) : null
            })}
          </nav>
        )}
        <ul className="clinic-links-list" {...(editing ? { 'data-edit': 'info' } : {})}>
          {links.map((item, index) => {
            const Icon = icons[item.kind]
            const art = socialArt[item.kind]
            const glyph = art ? (
              <Image src={art} alt="" width={22} height={22} unoptimized />
            ) : Icon ? (
              <Icon size={20} aria-hidden />
            ) : null
            if (item.kind === 'booking')
              return (
                <li key={`${item.kind}-${index}`}>
                  {editing || demo ? (
                    <a className="clinic-link-item is-primary" href={evaluationUrl ?? '#topo'}>
                      <span className="clinic-link-icon">{glyph}</span>
                      <span>{item.label}</span>
                      <ArrowUpRight size={17} aria-hidden />
                    </a>
                  ) : (
                    <ClinicBookingButton
                      slug={clinic.slug}
                      name={clinic.name}
                      services={clinic.services}
                      fallbackUrl={evaluationUrl}
                      logoUrl={clinic.logoUrl}
                      className="clinic-link-item is-primary"
                      label={item.label}
                    />
                  )}
                </li>
              )
            const url = target(item.kind, item.url)
            if (!url && !editing) return null
            const external = url ? /^https?:/.test(url) : false
            return (
              <li key={`${item.kind}-${index}`}>
                {url ? (
                  <a
                    className="clinic-link-item"
                    href={url}
                    target={external ? '_blank' : undefined}
                    rel={external ? 'noopener noreferrer' : undefined}
                  >
                    <span className="clinic-link-icon">{glyph}</span>
                    <span>{item.label}</span>
                    <ArrowUpRight size={17} aria-hidden />
                  </a>
                ) : (
                  <span className="clinic-link-item is-missing" title="Complete em Informações">
                    <span className="clinic-link-icon">{glyph}</span>
                    <span>
                      {item.label}
                      <small>Sem dados: complete em Informações</small>
                    </span>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {featured.length > 0 && (
          <section className="clinic-links-featured" aria-label="Serviços em destaque">
            <div className="clinic-links-featured-head">
              <strong>Destaques</strong>
              <a href={`/c/${slug}/servicos`}>
                Ver todos <ArrowUpRight size={14} aria-hidden />
              </a>
            </div>
            <div className="clinic-links-featured-row">
              {featured.map((service) => {
                const photo = photos.get(service.id) || serviceCategoryArt(service)
                return (
                  <a
                    key={service.id}
                    href={`/c/${slug}/servicos`}
                    className={`clinic-links-service${photos.get(service.id) ? '' : ' is-art'}`}
                  >
                    <span className="clinic-links-service-photo">
                      {photo ? (
                        <Image src={photo} alt="" width={220} height={220} unoptimized />
                      ) : null}
                    </span>
                    <strong>{service.name}</strong>
                    <small>
                      {service.priceType === 'quote'
                        ? 'Sob consulta'
                        : `${service.priceType === 'from' ? 'A partir de ' : ''}${money.format(
                            (service.promoPriceCents ?? service.priceCents) / 100,
                          )}`}
                    </small>
                  </a>
                )
              })}
            </div>
          </section>
        )}
        {address && (
          <p className="clinic-links-address">
            <MapPin size={14} aria-hidden /> {address}
          </p>
        )}
      </main>
      <footer className="clinic-links-foot">
        <Link href="/" aria-label="Luminix">
          <Brand variant="white" />
        </Link>
      </footer>
    </div>
  )
}
