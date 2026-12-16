'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Bell,
  CalendarDays,
  ChevronDown,
  Gift,
  Clock,
  History,
  LayoutGrid,
  MapPin,
  Megaphone,
  MessageCircle,
  RefreshCw,
  Search,
  Tag,
  X,
} from 'lucide-react'
import {
  durationLabel,
  visitLength,
  firstName,
  priceLabel,
  relativeDay,
  timeLabel,
} from '../../lib/client-app/format'
import {
  bookableServices,
  clinicServicePhotos,
  homeServices,
  whatsappLink,
} from '../../lib/public-clinic'
import { serviceCategoryArt, spaceCategoryOf } from '../../lib/clinic-categories'
import Image from 'next/image'
import type { PublicClinic } from '../../lib/public-clinic'
import type { Appointment, OwnPackage, SpaceSummary } from '../../lib/client-app/types'
import {
  voucherHref,
  voucherTitle,
  voucherUntil,
  type ClientVoucher,
} from '../../lib/client-app/voucher'
import { Avatar, Lines, SpaceLogo, StatusBadge, displayStatus } from './ui'

type Slide = {
  key: string
  kind: 'banner' | 'next' | 'promo' | 'notice' | 'app' | 'gift'
  node: React.ReactNode
}

function Slider({ slides }: { slides: Slide[] }) {
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  useEffect(() => {
    const element = track.current
    if (!element) return
    const onScroll = () =>
      setIndex(Math.round(element.scrollLeft / Math.max(1, element.clientWidth * 0.9)))
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => element.removeEventListener('scroll', onScroll)
  }, [])

  // Moves on by itself every few seconds (promotions and the space's cards live here). Pauses
  // while the person points at it, focuses it or prefers reduced motion; loops at the end.
  const paused = useRef(false)
  useEffect(() => {
    const element = track.current
    if (!element || slides.length < 2) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setInterval(() => {
      if (paused.current || document.hidden) return
      const current = Math.round(element.scrollLeft / Math.max(1, element.clientWidth * 0.9))
      const target = element.children[(current + 1) % slides.length] as HTMLElement | undefined
      if (!target) return
      // Horizontal only: never pulls the page up or down.
      const left =
        target.getBoundingClientRect().left -
        element.getBoundingClientRect().left +
        element.scrollLeft -
        parseFloat(getComputedStyle(element).paddingLeft || '0')
      element.scrollTo({ left, behavior: 'smooth' })
    }, 5000)
    return () => clearInterval(timer)
  }, [slides.length])

  return (
    <section
      className="ca-slider"
      aria-label="Destaques"
      aria-roledescription="carrossel"
      onPointerEnter={() => (paused.current = true)}
      onPointerLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
      onTouchStart={() => (paused.current = true)}
      onTouchEnd={() => setTimeout(() => (paused.current = false), 4000)}
    >
      <div className="ca-slider-track" ref={track}>
        {slides.map((slide) => (
          <article key={slide.key} className="ca-slide" data-kind={slide.kind}>
            {slide.kind !== 'notice' && slide.kind !== 'banner' && <Lines />}
            {slide.node}
          </article>
        ))}
      </div>
      {slides.length > 1 && (
        <div className="ca-dots">
          {slides.map((slide, position) => (
            <button
              key={slide.key}
              type="button"
              aria-label={`Destaque ${position + 1} de ${slides.length}`}
              aria-current={position === Math.min(index, slides.length - 1)}
              onClick={() =>
                track.current?.children[position]?.scrollIntoView({
                  behavior: 'smooth',
                  inline: 'start',
                  block: 'nearest',
                })
              }
            />
          ))}
        </div>
      )}
    </section>
  )
}

export type HomeViewProps = {
  name: string
  photo?: string | null
  summary: SpaceSummary
  appointments: Appointment[]
  unread: number
  clinic: PublicClinic | null
  /** Draw of the services rail (homeServices). */
  seed: number
  /** Gifts she got with sessions left (ADR-049): a banner of their own, first. */
  gifts?: OwnPackage[]
  /** Section of the gifts she bought, above "Próximos horários". */
  boughtGifts?: ReactNode
  /** Vouchers she can still use: each one gets a banner of its own. */
  vouchers?: ClientVoucher[]
  /** Editor preview: the service cards can be dragged, swapped and removed. */
  editing?: boolean
}

/**
 * Client area home. Rendered by /cliente with the signed-in account and by /cliente/previa
 * (the admin's client area editor) with sample data.
 */
/**
 * A banner opens the first step with the search already typed (the service family it announces,
 * e.g. "Depilação a laser"), never the time step of one single service.
 */
function bannerHref(
  banner: { title: string; serviceId: string | null },
  services: { id: string; name: string }[],
) {
  const service = banner.serviceId ? services.find((item) => item.id === banner.serviceId) : null
  const term = (service?.name ?? '').split(/\s[-–—:]\s|\s\(/)[0].trim()
  return term.length >= 3 ? `/cliente/servicos?q=${encodeURIComponent(term)}` : '/cliente/servicos'
}

export function HomeView({
  name,
  photo,
  summary,
  appointments,
  unread,
  clinic,
  seed,
  gifts = [],
  boughtGifts,
  vouchers = [],
  editing = false,
}: HomeViewProps) {
  const space = { summary, appointments }
  const account = { name }
  const anamnesis = { photo }

  const upcoming = space.appointments
    .filter((item) => ['confirmed', 'requested'].includes(displayStatus(item)))
    .sort((a, b) => a.start.localeCompare(b.start))
  const next = upcoming[0]
  const services = bookableServices(clinic?.services ?? [])
  const promos = services.filter((service) => service.promoPercent)
  const contact = whatsappLink(clinic?.whatsapp ?? null)
  const photos = clinic ? clinicServicePhotos(clinic) : new Map<string, string>()
  const address = [space.summary.address, space.summary.city].filter(Boolean).join(' · ')

  const gift = gifts[0]
  const giftSlide: Slide[] = gift
    ? [
        {
          key: 'gift',
          kind: 'gift',
          node: (
            <>
              <span className="ca-gift-art" aria-hidden>
                <span className="ca-gift-bow" />
                <span className="ca-gift-lid" />
                <span className="ca-gift-box" />
              </span>
              <p className="ca-slide-kicker">
                <Gift size={14} aria-hidden />{' '}
                {gifts.length > 1
                  ? `${gifts.length} presentes para você`
                  : `Presente de ${gift.giftFrom}`}
              </p>
              <h2>{gifts.length > 1 ? 'Seus presentes estão esperando' : `${gift.name} é seu`}</h2>
              <p className="ca-slide-meta">
                {gift.sessionsLeft}{' '}
                {gift.sessionsLeft === 1 ? 'sessão já paga' : 'sessões já pagas'} ·{' '}
                {gift.expiresOn
                  ? `use até ${new Date(`${gift.expiresOn}T12:00:00Z`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`
                  : 'sem prazo para usar'}
              </p>
              <div className="ca-slide-foot">
                <Link
                  href={
                    gifts.length > 1 || !gift.items.find((part) => part.left > 0)
                      ? '/cliente/servicos?meus-pacotes=1'
                      : `/cliente/agendar?meu-pacote=${gift.id}&servico=${gift.items.find((part) => part.left > 0)!.serviceId}`
                  }
                  className="ca-chip-button"
                >
                  {gifts.length > 1 ? 'Ver presentes' : 'Agendar meu presente'}{' '}
                  <ArrowRight size={16} aria-hidden />
                </Link>
              </div>
            </>
          ),
        },
      ]
    : []

  const voucherSlides: Slide[] = vouchers.slice(0, 3).map((voucher) => {
    const service = services.find((item) => item.id === voucher.serviceId)
    return {
      key: `voucher-${voucher.id}`,
      kind: 'gift',
      node: (
        <>
          <span className="ca-gift-art" aria-hidden>
            <span className="ca-gift-bow" />
            <span className="ca-gift-lid" />
            <span className="ca-gift-box" />
          </span>
          <p className="ca-slide-kicker">
            <Gift size={14} aria-hidden /> Voucher para você
          </p>
          <h2>{voucherTitle(voucher, service?.name)}</h2>
          <p className="ca-slide-meta">Válido até {voucherUntil(voucher)}</p>
          <div className="ca-slide-foot">
            <Link href={voucherHref(voucher)} className="ca-chip-button">
              Usar voucher <ArrowRight size={16} aria-hidden />
            </Link>
          </div>
        </>
      ),
    }
  })

  const slides: Slide[] = [
    // A gift waiting to be used comes first: it is hers and already paid.
    ...giftSlide,
    ...voucherSlides,
    // What the space is announcing comes first.
    ...(clinic?.banners ?? []).map((banner): Slide => ({
      key: `banner-${banner.id}`,
      kind: 'banner',
      node: (
        <Link
          href={bannerHref(banner, clinic?.services ?? [])}
          aria-label={`Agendar: ${banner.title}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={banner.imageUrl} alt={banner.title} />
        </Link>
      ),
    })),
    ...(next || !gift
      ? [
          {
            key: 'next',
            kind: 'next' as const,
            node: next ? (
              <>
                <p className="ca-slide-kicker">Seu próximo horário</p>
                <h2>{next.serviceName}</h2>
                <p className="ca-slide-meta">
                  <span>
                    <CalendarDays size={15} aria-hidden /> {relativeDay(next.start)}
                  </span>
                  <span>
                    <Clock size={15} aria-hidden /> {timeLabel(next.start)} · {visitLength(next)}
                  </span>
                </p>
                <div className="ca-slide-foot">
                  <StatusBadge appointment={next} />
                  <Link
                    href={`/cliente/agenda?horario=${next.id}`}
                    className="ca-round"
                    aria-label="Ver na agenda"
                  >
                    <ArrowRight size={18} aria-hidden />
                  </Link>
                </div>
              </>
            ) : (
              <>
                <p className="ca-slide-kicker">Nenhum horário marcado</p>
                <h2>Que tal reservar um tempo para você?</h2>
                <div className="ca-slide-foot">
                  <Link href="/cliente/servicos" className="ca-chip-button">
                    Agendar agora <ArrowRight size={16} aria-hidden />
                  </Link>
                </div>
              </>
            ),
          },
        ]
      : []),
    // One promotion card (ADR-044): opens the services filtered to the ones on sale.
    ...(promos.length
      ? [
          {
            key: 'promo',
            kind: 'promo',
            node: (
              <>
                <span className="ca-promo-art" aria-hidden>
                  <Megaphone size={64} strokeWidth={1.5} />
                </span>
                <p className="ca-slide-kicker">
                  <Tag size={14} aria-hidden /> Promoções ativas
                </p>
                <h2>
                  {promos.length === 1
                    ? `${promos[0].name} com ${promos[0].promoPercent}% off`
                    : `${promos.length} serviços com desconto`}
                </h2>
                <p className="ca-slide-meta">
                  Até {Math.max(...promos.map((item) => item.promoPercent ?? 0))}% de desconto por
                  tempo limitado.
                </p>
                <div className="ca-slide-foot">
                  <Link href="/cliente/servicos?promocao=1" className="ca-chip-button">
                    Ver promoções <ArrowRight size={16} aria-hidden />
                  </Link>
                </div>
              </>
            ),
          } satisfies Slide,
        ]
      : []),
  ]

  const actions = [
    { href: '/cliente/servicos', label: 'Serviços', icon: LayoutGrid, tone: 'primary' },
    { href: '/cliente/agenda', label: 'Meus horários', icon: CalendarDays, tone: 'violet' },
    { href: '/cliente/historico', label: 'Histórico', icon: History, tone: 'amber' },
  ]

  return (
    <div className="ca-home">
      <header className="ca-hero">
        <Lines />
        <div className="ca-hero-top">
          <Link href="/cliente/espacos" className="ca-space-chip" aria-label="Trocar de espaço">
            <SpaceLogo space={space.summary} size={30} />
            <span>{space.summary.name}</span>
            <ChevronDown size={15} aria-hidden />
          </Link>
          {address || space.summary.mapQuery ? (
            <Link href="/cliente/localizacao" className="ca-hero-pill">
              <MapPin size={15} aria-hidden /> <span>Ver localização</span>
            </Link>
          ) : null}
          <Link
            href="/cliente/notificacoes"
            className="ca-bell"
            aria-label={unread ? `Notificações, ${unread} não lidas` : 'Notificações'}
          >
            <Bell size={19} aria-hidden />
            {unread > 0 && <b>{unread > 9 ? '9+' : unread}</b>}
          </Link>
          <Link href="/cliente/perfil" aria-label="Seu perfil">
            <Avatar name={account.name} photo={anamnesis?.photo} size={42} />
          </Link>
        </div>
        <p className="ca-hero-hello">Olá, {firstName(account.name)}</p>
        <h1>O que vamos cuidar hoje?</h1>
        <form className="ca-search" action="/cliente/servicos">
          <Search size={18} aria-hidden />
          <input name="q" placeholder="Buscar serviço" aria-label="Buscar serviço" />
        </form>
      </header>

      <div className="ca-home-grid">
        <div>
          <Slider slides={slides} />
          <nav className="ca-actions" aria-label="Atalhos">
            {actions.map(({ href, label, icon: Icon, tone }) => (
              <Link key={href} href={href} data-tone={tone}>
                <span>
                  <Icon size={20} aria-hidden />
                </span>
                {label}
              </Link>
            ))}
            {contact && (
              <a href={contact} target="_blank" rel="noopener noreferrer" data-tone="green">
                <span>
                  <MessageCircle size={20} aria-hidden />
                </span>
                Falar com o espaço
              </a>
            )}
          </nav>
        </div>

        <div className="ca-home-lists">
          {boughtGifts}
          <section className="ca-section">
            <header>
              <h2>Próximos horários</h2>
              <Link href="/cliente/agenda" className="ca-more">
                Ver agenda <ArrowRight size={15} aria-hidden />
              </Link>
            </header>
            {upcoming.length ? (
              <ul className="ca-list">
                {upcoming.slice(0, 3).map((item) => (
                  <li key={item.id}>
                    <Link href={`/cliente/agenda?horario=${item.id}`}>
                      <span className="ca-date-tile">
                        <b>{item.start.slice(8, 10)}</b>
                        {new Date(item.start)
                          .toLocaleDateString('pt-BR', { month: 'short' })
                          .replace('.', '')}
                      </span>
                      <span className="ca-list-text">
                        <strong>{item.serviceName}</strong>
                        <small>
                          {timeLabel(item.start)} · {visitLength(item)}
                          {item.presenceConfirmed ? '' : ' · confirme sua presença'}
                        </small>
                      </span>
                      <StatusBadge appointment={item} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ca-muted">Quando você marcar um horário, ele aparece aqui.</p>
            )}
          </section>
        </div>
      </div>

      <section className="ca-section">
        <header>
          <h2>Serviços</h2>
          <Link href="/cliente/servicos" className="ca-more">
            Ver todos <ArrowRight size={15} aria-hidden />
          </Link>
        </header>
        <div className="ca-rail">
          {(clinic ? homeServices({ ...clinic, services }, 10, seed) : []).map(
            (service, position) => {
              const photo = photos.get(service.id)
              const image =
                photo ?? serviceCategoryArt(service, clinic ? spaceCategoryOf(clinic) : null)
              return (
                <Link
                  key={service.id}
                  href={`/cliente/agendar?servico=${service.id}`}
                  className="ca-rail-card"
                  data-tone={position === 0 ? 'dark' : 'light'}
                  {...(editing ? { 'data-home-id': service.id, draggable: true } : {})}
                >
                  {editing && (
                    <span className="ca-rail-edit">
                      <span role="button" tabIndex={0} data-home-action="replace" title="Trocar">
                        <RefreshCw size={14} aria-label="Trocar serviço" />
                      </span>
                      <span role="button" tabIndex={0} data-home-action="remove" title="Tirar">
                        <X size={15} aria-label="Tirar serviço" />
                      </span>
                    </span>
                  )}
                  <span className="ca-rail-art" aria-hidden>
                    {image ? (
                      <Image
                        src={image}
                        alt=""
                        width={160}
                        height={110}
                        data-category-art={photo ? undefined : true}
                        unoptimized
                      />
                    ) : (
                      <b>{service.name.slice(0, 1)}</b>
                    )}
                    {service.promoPercent ? <em>-{service.promoPercent}%</em> : null}
                  </span>
                  <small>{service.category}</small>
                  <strong>{service.name}</strong>
                  <span>
                    {priceLabel(service)} · {durationLabel(service.durationMinutes)}
                  </span>
                  <i aria-hidden>
                    <ArrowRight size={17} />
                  </i>
                </Link>
              )
            },
          )}
          {!clinic && <span className="ca-rail-card ca-skeleton" aria-hidden />}
        </div>
      </section>
    </div>
  )
}
