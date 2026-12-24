import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowUpRight,
  BellRing,
  CalendarDays,
  CalendarCheck,
  Wallet,
  Clock3,
  MapPin,
  Map as MapIcon,
  UserRound,
  Flower2,
} from 'lucide-react'
import { heroFiles } from '@luminix/contracts/hero-art'
import { siteLayout } from '@luminix/contracts/site-layout'
import { Brand } from '../../../components/brand'
import {
  clinicCategories,
  dominantClinicCategory,
  type ClinicCategory,
  serviceDisplayPhotos,
} from '../../../lib/clinic-categories'
import { demoOptions } from '../../../lib/preview-clinic'
import { ClinicBookingButton } from './clinic-booking'
import { ClinicDemoDebugger } from './clinic-demo-debugger'
import { ClinicLinksView } from './clinic-links-view'
import { ClinicAppStores, ClinicMiniMap, ClinicSpaceCode } from './clinic-interactions'
import { ClinicGalleryGrid } from './clinic-gallery-grid'
import { ClinicPackages } from './clinic-packages'
import { ClinicServices, ClinicWhatsAppButton } from './clinic-services'
import { ClinicSpaceLink } from './clinic-space-link'
import {
  allGalleryPhotos,
  clinicTheme,
  publicLink,
  showcaseServices,
  whatsappLink,
  type PublicClinic,
} from '../../../lib/public-clinic'

/**
 * Pure rendering of a clinic page. Used by the public route (server) and by the editor
 * preview (client), so both always show the same layout.
 */
export function ClinicSiteView({
  clinic,
  demo = false,
  previewTheme = null,
  editing = false,
}: {
  clinic: PublicClinic
  demo?: boolean
  previewTheme?: string | null
  /** Editor preview: marks editable blocks and keeps optional blocks visible as placeholders. */
  editing?: boolean
}) {
  const hidden = new Set(clinic.hidden ?? [])
  const foundedYear = hidden.has('foundedYear') ? null : clinic.foundedYear
  const hours = hidden.has('hours') ? [] : clinic.hours
  const edit = (section: string) => (editing ? { 'data-edit': section } : {})
  const theme = previewTheme ?? clinicTheme(clinic.theme)
  const themeQuery = previewTheme ? `?tema=${previewTheme}` : ''
  const category =
    clinic.heroCategory === undefined
      ? clinic.style === 'hair-salon'
        ? 'cabelo'
        : dominantClinicCategory(clinic.services)
      : clinic.heroCategory
  // Chosen artwork (Site) wins; without a choice, the category portrait as before.
  const custom = heroFiles(clinic.hero)
  const hero = custom.solo
    ? null
    : (custom.art ??
      (category && Object.hasOwn(clinicCategories, category)
        ? clinicCategories[category as ClinicCategory].hero
        : null))
  const style =
    clinic.style === 'standard'
      ? 'standard'
      : clinic.style === 'hair-salon' || category === 'cabelo'
        ? 'hair-salon'
        : 'classic'
  const gallery = allGalleryPhotos(clinic)
  const layout = siteLayout(clinic.layout)
  const featured = showcaseServices(clinic)
  const servicePhotos = serviceDisplayPhotos(clinic)
  const contact = whatsappLink(clinic.whatsapp)
  const socials = (
    [
      ['instagram', 'Instagram'],
      ['facebook', 'Facebook'],
      ['website', 'Website'],
    ] as const
  ).flatMap(([kind, label]) => {
    if (hidden.has('socials')) return []
    const url = publicLink(clinic[kind], kind)
    return url ? [{ kind, label, url }] : []
  })
  const location = clinic.location
  const address = location
    ? [
        location.line,
        location.number,
        location.district,
        location.city,
        location.state,
        location.postalCode,
      ]
        .filter(Boolean)
        .join(', ')
    : ''
  const mapAddress = demo ? 'Praça da Sé, São Paulo, SP' : address
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapAddress)}`
  // The API returns the space code; older projections derived it from code-shaped slugs.
  const spaceCode = demo
    ? 'DEMO'
    : (clinic.code ?? (/^[a-z]{2}-[0-9]{4}$/.test(clinic.slug) ? clinic.slug.toUpperCase() : null))
  const evaluationUrl = contact
    ? `${contact}?text=${encodeURIComponent('Olá! Gostaria de agendar uma avaliação.')}`
    : null
  const city = location ? [location.city, location.state].filter(Boolean).join(' · ') : ''
  const days = [
    'Domingo',
    'Segunda-feira',
    'Terça-feira',
    'Quarta-feira',
    'Quinta-feira',
    'Sexta-feira',
    'Sábado',
  ]
  const packagesSection =
    layout.packages !== 'hidden' && (clinic.packages?.length ?? 0) > 0 ? (
      <ClinicPackages
        packages={clinic.packages ?? []}
        slug={clinic.slug}
        name={clinic.name}
        logoUrl={clinic.logoUrl}
        whatsapp={contact}
        edit={edit('services')}
      />
    ) : null
  if (clinic.style === 'links')
    return <ClinicLinksView clinic={clinic} theme={theme} demo={demo} editing={editing} />
  return (
    <div
      className="clinic-site"
      data-theme={theme}
      data-style={style}
      data-category={category ?? undefined}
      data-surface={layout.surface}
      data-font={layout.font}
      data-radius={layout.radius}
      id="topo"
    >
      {demo && (
        <div className="clinic-demo">
          Página demonstrativa · Serviços e valores ilustrativos. Nenhum agendamento é realizado
          aqui.{socials.length > 0 && ' Links sociais de exemplo.'}
        </div>
      )}
      <main>
        <section
          className={`clinic-cover${hero ? ' clinic-cover-has-portrait' : ''}${custom.bg ? ' clinic-cover-has-bg' : ''}${custom.art ? ` clinic-cover-cutout${custom.wide ? ' clinic-cover-cutout-wide' : ''}` : ''}`}
          aria-labelledby="clinic-title"
          {...edit('cover')}
        >
          {custom.bg && (
            <div className="clinic-cover-bg" aria-hidden="true">
              <Image src={custom.bg} alt="" fill sizes="100vw" preload unoptimized />
            </div>
          )}
          <header className="clinic-header">
            <a className="clinic-wordmark" href="#topo" aria-label="Voltar ao início">
              <Brand variant="white" />
            </a>
            <nav aria-label="Navegação do espaço">
              <Link href={`/c/${encodeURIComponent(clinic.slug)}/servicos${themeQuery}`}>
                Serviços
              </Link>
              <a href="#visita">Informações</a>
              {gallery.length > 0 && (
                <Link href={`/c/${encodeURIComponent(clinic.slug)}/galeria${themeQuery}`}>
                  Galeria
                </Link>
              )}
            </nav>
          </header>
          <div className="clinic-hero">
            {!custom.solo && (
              <div className="clinic-hero-art" aria-hidden="true">
                {hero ? (
                  <Image
                    className="clinic-portrait"
                    src={hero}
                    alt=""
                    fill
                    sizes="(max-width: 700px) 66vw, 600px"
                    preload
                    unoptimized
                  />
                ) : (
                  <div className="clinic-seal">
                    <span className="clinic-monogram">
                      {clinic.name.trim().slice(0, 1).toLocaleUpperCase('pt-BR')}
                    </span>
                    <Flower2 size={22} />
                  </div>
                )}
              </div>
            )}
            <div className="clinic-hero-copy">
              <div className="clinic-hero-identity" aria-hidden="true">
                {clinic.logoUrl ? (
                  <Image src={clinic.logoUrl} alt="" width={72} height={72} unoptimized />
                ) : (
                  <span>{clinic.name.trim().slice(0, 1).toLocaleUpperCase('pt-BR')}</span>
                )}
              </div>
              <h1 id="clinic-title">{clinic.name}</h1>
              {clinic.subtitle && <p>{clinic.subtitle}</p>}
              {(city || foundedYear) && (
                <div className="clinic-cover-details">
                  {city && (
                    <span>
                      <MapPin size={15} aria-hidden />
                      {city}
                    </span>
                  )}
                  {foundedYear && <span>Desde {foundedYear}</span>}
                </div>
              )}
              <div className="clinic-actions">
                {editing || demo ? (
                  <a
                    className="clinic-button"
                    href={evaluationUrl ?? '#visita'}
                    target={evaluationUrl ? '_blank' : undefined}
                    rel={evaluationUrl ? 'noopener noreferrer' : undefined}
                  >
                    <CalendarDays size={17} aria-hidden />
                    {evaluationUrl ? 'Agendar avaliação' : 'Consultar atendimento'}
                  </a>
                ) : (
                  <ClinicBookingButton
                    slug={clinic.slug}
                    name={clinic.name}
                    services={clinic.services}
                    fallbackUrl={evaluationUrl}
                    logoUrl={clinic.logoUrl}
                    homeService={clinic.homeService ?? null}
                  />
                )}
                <ClinicSpaceLink
                  className="clinic-contact"
                  href={`/cliente?espaco=${encodeURIComponent(clinic.slug)}`}
                  name={clinic.name}
                  logoUrl={clinic.logoUrl}
                >
                  <UserRound size={17} aria-hidden /> Acessar Meu Espaço
                </ClinicSpaceLink>
              </div>
              {socials.length > 0 && (
                <nav className="clinic-social-links" aria-label="Redes sociais e site do espaço">
                  {socials.map(({ kind, label, url }) => (
                    <a
                      key={kind}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={label}
                      title={label}
                    >
                      <Image
                        src={`/clinic/social/${kind}.webp`}
                        alt=""
                        width={26}
                        height={26}
                        unoptimized
                      />
                    </a>
                  ))}
                </nav>
              )}
            </div>
          </div>
          <svg
            className="clinic-cover-wave"
            viewBox="0 0 1440 120"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M0 92C243 133 433 87 657 66C1007 33 1174 132 1440 20V120H0Z" />
            <path d="M0 108C279 136 451 76 714 82C1035 90 1150 135 1440 49V120H0Z" />
          </svg>
        </section>
        {layout.packages === 'above' ? packagesSection : null}
        <section
          className="clinic-services"
          id="servicos"
          aria-labelledby="service-title"
          {...edit('services')}
        >
          <div className="clinic-showcase-heading">
            <div className="clinic-section-heading">
              <span className="clinic-kicker">VITRINE DO ESPAÇO</span>
              <h2 id="service-title">Serviços em destaque</h2>
            </div>
            {featured.length > 0 && (
              <Link
                className="clinic-view-all"
                href={`/c/${encodeURIComponent(clinic.slug)}/servicos${themeQuery}`}
              >
                Ver todos <ArrowUpRight size={16} aria-hidden />
              </Link>
            )}
          </div>
          {featured.length ? (
            <ClinicServices
              services={featured}
              photos={Object.fromEntries(servicePhotos)}
              slug={clinic.slug}
              name={clinic.name}
              logoUrl={clinic.logoUrl}
              whatsapp={contact}
              layout={layout.services}
              showCategory
            />
          ) : (
            <p className="clinic-empty">O catálogo está sendo preparado.</p>
          )}
        </section>
        {layout.packages !== 'above' ? packagesSection : null}
        <section
          className="clinic-visit"
          id="visita"
          aria-labelledby="visit-title"
          {...edit('info')}
        >
          <div className="clinic-location">
            {mapAddress && !hidden.has('map') && (
              <ClinicMiniMap address={mapAddress} autoLoad={!demo} />
            )}
            <div className="clinic-location-details">
              <h2 id="visit-title">
                <MapPin size={21} aria-hidden /> Localização
              </h2>
              {mapAddress ? (
                <address>{demo ? `Localização ilustrativa: ${mapAddress}` : address}</address>
              ) : (
                <p>Consulte o espaço para confirmar o endereço do atendimento.</p>
              )}
            </div>
            {mapAddress && (
              <a
                className="clinic-map-link"
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MapIcon size={17} aria-hidden /> Ver no Google Maps
              </a>
            )}
          </div>
          {hours.length > 0 && (
            <section
              className="clinic-opening-hours"
              aria-labelledby="hours-title"
              {...edit('info')}
            >
              <h2 id="hours-title">
                <Clock3 size={20} aria-hidden /> Horários do espaço
              </h2>
              <dl className="clinic-hours">
                {hours.map((day) => (
                  <div key={day.weekday}>
                    <dt>{days[day.weekday]}</dt>
                    <dd>
                      {day.available && day.periods.length
                        ? day.periods.map((period) => `${period.start}–${period.end}`).join(' / ')
                        : 'Fechado'}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </section>
        {gallery.length > 0 && (
          <section
            className="clinic-gallery"
            id="galeria"
            aria-labelledby="gallery-title"
            {...edit('gallery')}
          >
            <div className="clinic-showcase-heading">
              <div className="clinic-section-heading">
                <span className="clinic-kicker">PORTFÓLIO</span>
                <h2 id="gallery-title">Galeria</h2>
                <p>
                  {demo
                    ? 'Imagens ilustrativas da demonstração.'
                    : 'Veja o espaço e conheça de perto o trabalho da equipe.'}
                </p>
              </div>
              <Link
                className="clinic-view-all"
                href={`/c/${encodeURIComponent(clinic.slug)}/galeria${themeQuery}`}
              >
                Ver todas <ArrowUpRight size={16} aria-hidden />
              </Link>
            </div>
            <ClinicGalleryGrid photos={gallery.slice(0, 4)} name={clinic.name} />
          </section>
        )}
        {!hidden.has('app') && (
          <aside className="clinic-app-card" aria-labelledby="clinic-app-title" {...edit('info')}>
            <div className="clinic-app-visual" aria-hidden="true">
              <div className="clinic-app-device">
                <span className="clinic-app-notch" />
                <Image src="/brand/logo-letter.png" alt="" width={84} height={28} />
                <span className="clinic-app-line" />
                <span className="clinic-app-line is-short" />
                <span className="clinic-app-slot" />
                <span className="clinic-app-slot" />
              </div>
              <span className="clinic-app-bubble">
                <BellRing size={14} /> Lembrete: amanhã, 14h
              </span>
            </div>
            <div className="clinic-app-copy">
              <span className="clinic-kicker">APP LUMINIX</span>
              <h2 id="clinic-app-title">Seus horários na palma da mão</h2>
              <ul className="clinic-app-perks">
                <li>
                  <CalendarCheck size={16} aria-hidden /> Agende e remarque
                </li>
                <li>
                  <BellRing size={16} aria-hidden /> Receba lembretes
                </li>
                <li>
                  <Wallet size={16} aria-hidden /> Pague pelo app
                </li>
              </ul>
              <ClinicAppStores />
              <a
                className="clinic-app-web"
                href="https://luminix-client.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
              >
                Usar no navegador <ArrowUpRight size={15} aria-hidden />
              </a>
            </div>
            {spaceCode && !hidden.has('code') && <ClinicSpaceCode code={spaceCode} />}
          </aside>
        )}
        {editing && gallery.length === 0 && (
          <button type="button" className="clinic-edit-placeholder" data-edit="gallery">
            + Adicionar galeria de fotos
          </button>
        )}
      </main>
      {contact && !demo && !editing ? <ClinicWhatsAppButton href={contact} /> : null}
      {demo && <ClinicDemoDebugger slug={clinic.slug} theme={theme} options={demoOptions} />}
      <footer className="clinic-footer">
        <span>{clinic.name}</span>
        <p>
          Uma experiência com <Link href="/">Luminix</Link>
        </p>
        <nav aria-label="Informações">
          <Link href="/acesso">Orientações para clientes</Link>
          <Link href="/termos">Termos</Link>
          <Link href="/privacidade">Privacidade</Link>
        </nav>
      </footer>
    </div>
  )
}
