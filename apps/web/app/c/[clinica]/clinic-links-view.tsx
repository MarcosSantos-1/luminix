import Image from 'next/image'
import Link from 'next/link'
import { Fragment, type CSSProperties } from 'react'
import {
  ArrowUpRight,
  CalendarDays,
  Images,
  Link2,
  ListChecks,
  MapPin,
  MessageCircle,
  Pencil,
  Trash2,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import { isMainSiteLink, resolveSiteLinks } from '@luminix/contracts/site-links'
import { heroFiles } from '@luminix/contracts/hero-art'
import { siteLayout } from '@luminix/contracts/site-layout'
import {
  defaultLinksBackground,
  dominantClinicCategory,
  serviceCategoryArt,
} from '../../../lib/clinic-categories'
import { Brand } from '../../../components/brand'
import {
  allGalleryPhotos,
  clinicServicePhotos,
  isEvaluation,
  publicLink,
  showcaseServices,
  whatsappLink,
  type PublicClinic,
} from '../../../lib/public-clinic'
import { ClinicBookingButton } from './clinic-booking'
import { ClinicSpaceLink } from './clinic-space-link'
import { ClinicGalleryGrid } from './clinic-gallery-grid'
import { WhatsAppIcon } from './clinic-services'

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
  // Without a photo of its own, the page takes one that matches the kind of space.
  const background =
    clinic.linksBgUrl ??
    heroFiles(clinic.hero).bg ??
    defaultLinksBackground(clinic.heroCategory || dominantClinicCategory(clinic.services))
  const layout = siteLayout(clinic.layout)
  const fit = background ? layout.bgFit : 'cover'
  const focus = { top: 'center top', center: 'center', bottom: 'center bottom' }[layout.bgFocus]
  const featured = layout.linksFeatured ? showcaseServices(clinic).slice(0, 6) : []
  const photos = clinicServicePhotos(clinic)
  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
  const gallery = allGalleryPhotos(clinic)
  const links = resolveSiteLinks(clinic.links)
  const kinds = new Set(links.map((item) => item.kind))
  const mainCount = links.filter((item) => isMainSiteLink(item.kind)).length
  const clientUrl = `/cliente?espaco=${slug}`
  // Without an evaluation to book, "Agendar avaliação" opens the client area.
  const canEvaluate = clinic.services.some(
    (service) => service.bookingMode !== 'manual_release' && isEvaluation(service),
  )
  const avatar = clinic.linksAvatarUrl ?? clinic.logoUrl
  // Icons only for networks that don't already have their own button.
  const socials = (['instagram', 'facebook', 'website'] as const).flatMap((kind) => {
    const url = kinds.has(kind) || hidden.has('socials') ? null : publicLink(clinic[kind], kind)
    return url ? [{ kind, url }] : []
  })
  const evaluationUrl = contact
    ? `${contact}?text=${encodeURIComponent('Olá! Gostaria de agendar uma avaliação.')}`
    : null

  const target = (kind: string, url?: string): string | null => {
    switch (kind) {
      case 'services':
        return `/c/${slug}/servicos`
      case 'gallery':
        // Same photos as the classic page: the gallery and the services' own photos.
        return gallery.length ? `/c/${slug}/galeria` : null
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
        return clientUrl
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
          {avatar ? (
            <Image src={avatar} alt="" width={104} height={104} unoptimized />
          ) : (
            <span>{clinic.name.trim().slice(0, 1).toLocaleUpperCase('pt-BR')}</span>
          )}
        </div>
        <h1>{clinic.name}</h1>
        {clinic.subtitle && <p className="clinic-links-subtitle">{clinic.subtitle}</p>}
        {socials.length > 0 && (
          <nav
            className="clinic-links-socials"
            aria-label="Redes sociais"
            {...(editing ? { 'data-link-target': 'socials' } : {})}
          >
            {editing ? <EditActions label="Ícones das redes" removable /> : null}
            {socials.map(({ kind, url }) => (
              <a key={kind} href={url} target="_blank" rel="noopener noreferrer" aria-label={kind}>
                <Image src={socialArt[kind]} alt="" width={22} height={22} unoptimized />
              </a>
            ))}
          </nav>
        )}
        <ul
          className="clinic-links-list"
          data-main={mainCount > 1 ? layout.linksMain : 'stack'}
          data-icon-size={layout.iconSize}
          data-icon-style={layout.iconStyle}
        >
          {links.map((item, index) => {
            const Icon = icons[item.kind]
            const art = socialArt[item.kind]
            const glyph =
              item.kind === 'whatsapp' ? (
                <WhatsAppIcon size={22} />
              ) : item.kind === 'location' ? (
                <GoogleMapsLogo />
              ) : art ? (
                <Image src={art} alt="" width={22} height={22} unoptimized />
              ) : Icon ? (
                <Icon size={20} aria-hidden />
              ) : null
            const { color, effect } = item as { color?: string; effect?: string }
            const compact = !isMainSiteLink(item.kind) && Boolean(item.compact)
            const className = [
              'clinic-link-item',
              isMainSiteLink(item.kind) ? 'is-primary' : '',
              color ? 'has-color' : '',
              effect ? `has-color fx-${effect}` : '',
            ]
              .filter(Boolean)
              .join(' ')
            const style =
              color || effect
                ? ({
                    ...(color ? { '--link-bg': color } : {}),
                    '--link-fg': color ? readableOn(color) : '#ffffff',
                  } as CSSProperties)
                : undefined
            const content = (
              <>
                <span className="clinic-link-icon" data-brand={item.kind}>
                  {glyph}
                </span>
                <span>{item.label}</span>
                {compact ? null : <ArrowUpRight size={17} aria-hidden />}
              </>
            )
            const url =
              item.kind === 'booking'
                ? canEvaluate
                  ? (evaluationUrl ?? '#topo')
                  : clientUrl
                : target(item.kind, item.url)
            if (!url && !editing) return null
            const external = url ? /^https?:/.test(url) : false
            let button
            if (!url)
              button = (
                <span className="clinic-link-item is-missing">
                  <span className="clinic-link-icon" data-brand={item.kind}>
                    {glyph}
                  </span>
                  <span>
                    {item.label}
                    <small>Sem dados: clique para completar</small>
                  </span>
                </span>
              )
            else if (item.kind === 'booking' && canEvaluate && !editing && !demo)
              button = (
                <ClinicBookingButton
                  slug={clinic.slug}
                  name={clinic.name}
                  services={clinic.services}
                  fallbackUrl={evaluationUrl}
                  logoUrl={clinic.logoUrl}
                  homeService={clinic.homeService ?? null}
                  className={className}
                  style={style}
                  label={item.label}
                />
              )
            else if (url === clientUrl && !editing)
              button = (
                <ClinicSpaceLink
                  className={className}
                  style={style}
                  href={url}
                  name={clinic.name}
                  logoUrl={clinic.logoUrl}
                >
                  {content}
                </ClinicSpaceLink>
              )
            else
              button = (
                <a
                  className={className}
                  style={style}
                  aria-label={compact ? item.label : undefined}
                  title={compact ? item.label : undefined}
                  href={url}
                  target={external ? '_blank' : undefined}
                  rel={external ? 'noopener noreferrer' : undefined}
                >
                  {content}
                </a>
              )
            return (
              <Fragment key={`${item.kind}-${index}`}>
                {/* The two main buttons stay apart from everything else. */}
                {index === mainCount && mainCount > 0 ? (
                  <li className="clinic-links-divider" aria-hidden="true" />
                ) : null}
                <li
                  className={compact ? 'is-compact' : isMainSiteLink(item.kind) ? 'is-main' : ''}
                  {...(editing ? { 'data-link-target': 'link', 'data-link-index': index } : {})}
                >
                  {button}
                  {editing ? (
                    <EditActions label={item.label} removable={item.kind !== 'client'} />
                  ) : null}
                </li>
              </Fragment>
            )
          })}
        </ul>
        {featured.length > 0 && (
          <section
            className="clinic-links-featured"
            aria-label="Serviços em destaque"
            {...(editing ? { 'data-link-target': 'featured' } : {})}
          >
            {editing ? <EditActions label="Destaques" removable /> : null}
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
        {layout.linksGallery && gallery.length > 0 && (
          <section
            className="clinic-links-featured clinic-links-gallery"
            aria-label="Galeria"
            {...(editing ? { 'data-link-target': 'gallery' } : {})}
          >
            {editing ? <EditActions label="Galeria" removable /> : null}
            <div className="clinic-links-featured-head">
              <strong>Galeria</strong>
              <a href={`/c/${slug}/galeria`}>
                Ver todas <ArrowUpRight size={14} aria-hidden />
              </a>
            </div>
            <ClinicGalleryGrid photos={gallery.slice(0, 6)} name={clinic.name} />
          </section>
        )}
        {address && !kinds.has('location') && (
          <a
            className="clinic-links-address"
            href={target('location') ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="clinic-link-icon">
              <MapPin size={18} aria-hidden />
            </span>
            <span>
              <strong>Localização</strong>
              <small>{address}</small>
            </span>
            <ArrowUpRight size={16} aria-hidden />
          </a>
        )}
      </main>
      <footer className="clinic-links-foot">
        <Link href="https://luminix.beauty" aria-label="Site do Luminix">
          <Brand variant="white" />
        </Link>
      </footer>
    </div>
  )
}

/** Hover actions of the editor preview; clicks are read by editor-preview.tsx. */
function EditActions({ label, removable }: { label: string; removable: boolean }) {
  return (
    <span className="clinic-link-edit">
      <button type="button" data-link-action="edit" aria-label={`Editar ${label}`}>
        <Pencil size={14} aria-hidden /> Editar
      </button>
      {removable ? (
        <button type="button" data-link-action="remove" aria-label={`Remover ${label}`}>
          <Trash2 size={14} aria-hidden /> Remover
        </button>
      ) : null}
    </span>
  )
}

/** Dark or white text, whichever reads better on the chosen button color. */
function readableOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#1f1720' : '#ffffff'
}

/** Google Maps pin, in its own colors. */
function GoogleMapsLogo() {
  return (
    <svg width="20" height="26" viewBox="0 0 92.3 132.3" aria-hidden>
      <path
        fill="#1a73e8"
        d="M60.2 2.2C55.8.8 51 0 46.1 0 32 0 19.3 6.4 10.8 16.5l21.8 18.3L60.2 2.2z"
      />
      <path
        fill="#ea4335"
        d="M10.8 16.5C4.1 24.5 0 34.9 0 46.1c0 8.7 1.7 15.7 4.6 22l28-33.3-21.8-18.3z"
      />
      <path
        fill="#4285f4"
        d="M46.2 28.5c9.8 0 17.7 7.9 17.7 17.7 0 4.3-1.6 8.3-4.2 11.4 0 0 13.9-16.6 27.5-32.7-5.6-10.8-15.3-19-27-22.7L32.6 34.8c3.3-3.8 8.1-6.3 13.6-6.3"
      />
      <path
        fill="#fbbc04"
        d="M46.2 63.8c-9.8 0-17.7-7.9-17.7-17.7 0-4.3 1.5-8.3 4.1-11.3l-28 33.3c4.8 10.6 12.8 19.2 21 29.9l34.1-40.5c-3.3 3.9-8.1 6.3-13.5 6.3"
      />
      <path
        fill="#34a853"
        d="M59.1 109.2c15.4-24.1 33.3-35 33.3-63 0-7.7-1.9-14.9-5.2-21.3L25.6 98c2.6 3.4 5.3 7.3 7.9 11.3 9.4 14.5 6.8 23.1 12.8 23.1s3.4-8.7 12.8-23.2"
      />
    </svg>
  )
}
