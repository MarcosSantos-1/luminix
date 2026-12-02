'use client'

import {
  BadgePercent,
  Brain,
  Cake,
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Globe,
  HeartHandshake,
  Layers,
  MessageCircle,
  Pencil,
  Send,
  Sparkles,
  Sun,
} from 'lucide-react'
import { useState } from 'react'
import { useSearchFocus, type SearchFocus } from '../workspace/workspace-signals'
import { publicSiteUrl } from '@/lib/public-site'
import { useClinicApi, useClinicResource } from '../settings/clinic-api'
import { LoadError, SettingsCard, SettingsSkeleton, StatusPill } from '../settings/settings-kit'
import { dateBr, whatsapp } from './format'
import { promotionState, type Catalog } from './catalog-model'
import { MarketingBrand } from './marketing-brand'
import { MarketingCreatives } from './marketing-creatives'
import { MarketingStudio } from './marketing-studio'
import { MarketingPlanner, type MarketingPlanRequest } from './marketing-planner'
import { MarketingIdentityEditor, type MarketingBrandResource } from './marketing-identity'
import { PromotionsSection } from './promotions'
import './business.css'
import './marketing.css'

type Person = { id: string; name: string; phone: string | null }
type Marketing = {
  today: string
  site: { slug: string; published: boolean }
  birthdays: (Person & { day: number })[]
  inactive: (Person & { lastVisit: string | null })[]
}
type MarketingTab = 'today' | 'calendar' | 'creatives' | 'promotions' | 'brand'

function first(name: string) {
  return name.trim().split(/\s+/)[0]
}

function ContactList({
  people,
  meta,
  message,
}: {
  people: Person[]
  meta: (person: Person) => string
  message: (person: Person) => string
}) {
  return (
    <ul className="biz-list is-compact">
      {people.map((person) => {
        const link = whatsapp(person.phone, message(person))
        return (
          <li key={person.id}>
            <div className="biz-row-main">
              <strong>{person.name}</strong>
              <span className="biz-row-meta">{meta(person)}</span>
            </div>
            <div className="biz-actions">
              {link ? (
                <a className="biz-whatsapp" href={link} target="_blank" rel="noopener noreferrer">
                  <MessageCircle size={15} aria-hidden /> Mandar mensagem
                </a>
              ) : (
                <small className="settings-muted">Sem WhatsApp</small>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function MarketingPanel({
  clinicId,
  clinicName,
  onOpen,
  focus,
  tourOpen = false,
}: {
  clinicId: string
  clinicName: string
  /** Opens another page (Vitrine e site). */
  onOpen?: (label: string) => void
  /** From Serviços → "Ver em Marketing": opens Promoções at that promotion. */
  focus?: SearchFocus | null
  tourOpen?: boolean
}) {
  const api = useClinicApi(clinicId)
  const marketing = useClinicResource<Marketing>(api, 'marketing')
  const catalog = useClinicResource<Catalog>(api, 'catalog')
  const brand = useClinicResource<MarketingBrandResource>(api, 'marketing/brand')
  const [copied, setCopied] = useState(false)
  const [tab, setTab] = useState<MarketingTab>(focus?.tab === 'promotions' ? 'promotions' : 'today')
  const [highlight, setHighlight] = useState<string>()
  const [plan, setPlan] = useState<MarketingPlanRequest | null>(null)
  const [brandEditor, setBrandEditor] = useState(false)
  const [dismissedBrand, setDismissedBrand] = useState(false)
  const [planDate, setPlanDate] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  useSearchFocus(focus, (query) => {
    if (focus?.tab !== 'promotions') return
    setTab('promotions')
    setHighlight(query || undefined)
  })
  if (marketing.error && !marketing.data)
    return <LoadError message={marketing.error} onRetry={marketing.reload} />
  if (!marketing.data) return <SettingsSkeleton cards={3} />
  const data = marketing.data
  const canManage = brand.data?.canManage === true
  const showBrandSetup =
    !tourOpen &&
    tab === 'today' &&
    canManage &&
    !brand.loading &&
    !dismissedBrand &&
    !brand.data?.brand.variables['marca.nome'] &&
    !plan
  const url = publicSiteUrl(data.site.slug)
  const shareText = `Conheça o ${clinicName}! Veja nossos serviços e horários: ${url}`

  const live = (catalog.data?.promotions ?? []).filter(
    (item) => promotionState(item, catalog.data!.today).tone !== 'off',
  ).length
  const services = (catalog.data?.services ?? [])
    .filter((service) => service.status === 'active')
    .sort((a, b) => b.bookings90d - a.bookings90d)
  const serviceNames = services.map((service) => service.name)

  return (
    <div className="biz-stack">
      <div className="svc-tabs mk-tabs" role="tablist" aria-label="Marketing">
        {(
          [
            ['today', <Sun key="t" size={18} />, 'Hoje', null],
            ['calendar', <CalendarDays key="c" size={18} />, 'Calendário', null],
            ['creatives', <Layers key="r" size={18} />, 'Criativos', null],
            ['promotions', <BadgePercent key="p" size={18} />, 'Promoções', live],
            ['brand', <Brain key="b" size={18} />, 'Marca e IA', null],
          ] as const
        ).map(([id, icon, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            <span className="svc-tab-icon" aria-hidden>
              {icon}
            </span>
            <span className="svc-tab-label">{label}</span>
            {count ? <em>{count}</em> : null}
          </button>
        ))}
      </div>

      {notice ? (
        <p className="mk-plan-notice" role="status">
          {notice}
        </p>
      ) : null}
      {(brandEditor || showBrandSetup) && brand.data ? (
        <MarketingIdentityEditor
          api={api}
          resource={brand.data}
          clinicName={clinicName}
          onClose={() => {
            setBrandEditor(false)
            setDismissedBrand(true)
          }}
          onSaved={() => {
            const firstAccess = !brandEditor
            setBrandEditor(false)
            setDismissedBrand(true)
            brand.reload()
            if (firstAccess) setPlan({ mode: 'week', date: data.today })
            setNotice('Marca do Marketing salva.')
          }}
        />
      ) : null}
      {plan ? (
        <MarketingPlanner
          api={api}
          request={plan}
          brand={brand.data}
          clinicName={clinicName}
          today={data.today}
          services={services}
          onClose={() => setPlan(null)}
          onSaved={(date, count) => {
            const current = plan.mode
            setPlan(null)
            setRevision((value) => value + 1)
            setNotice(
              count > 1
                ? `${count} criativos salvos no calendário.`
                : date
                  ? 'Criativo salvo no calendário.'
                  : 'Criativo guardado na biblioteca.',
            )
            if (date) {
              setPlanDate(date)
              if (tab !== 'today' || current === 'week' || date !== data.today) setTab('calendar')
            } else setTab('creatives')
          }}
        />
      ) : null}

      {tab === 'promotions' ? (
        catalog.data ? (
          <PromotionsSection
            api={api}
            data={catalog.data}
            highlightId={highlight}
            onChanged={catalog.reload}
            onCreative={
              canManage
                ? (promotion) =>
                    setPlan({
                      mode: 'promotion',
                      date: promotion.startsOn > data.today ? promotion.startsOn : data.today,
                      promotion,
                    })
                : undefined
            }
          />
        ) : (
          <SettingsSkeleton cards={1} />
        )
      ) : null}

      {tab === 'calendar' ? (
        <MarketingStudio
          key={revision}
          api={api}
          clinicName={clinicName}
          today={data.today}
          initialDate={planDate}
          logoUrl={brand.data?.identity?.logoUrl}
          onPlan={canManage ? setPlan : undefined}
          services={serviceNames.map((name) => name.toLocaleLowerCase('pt-BR'))}
        />
      ) : null}

      {tab === 'creatives' ? (
        <MarketingCreatives
          key={revision}
          api={api}
          logoUrl={brand.data?.identity?.logoUrl}
          onCompose={canManage ? () => setPlan({ mode: 'photos', date: '' }) : undefined}
        />
      ) : null}

      {tab === 'brand' ? (
        <MarketingBrand
          key={brand.data?.brand.updatedAt ?? 'brand'}
          api={api}
          services={serviceNames}
          onOpenShowcase={onOpen ? () => onOpen('Vitrine e site') : undefined}
          onEditIdentity={canManage ? () => setBrandEditor(true) : undefined}
        />
      ) : null}

      {tab === 'today' ? (
        <>
          <MarketingStudio
            key={revision}
            api={api}
            clinicName={clinicName}
            today={data.today}
            logoUrl={brand.data?.identity?.logoUrl}
            onPlan={canManage ? setPlan : undefined}
            view="today"
            services={serviceNames.map((name) => name.toLocaleLowerCase('pt-BR'))}
            onOpenCalendar={() => setTab('calendar')}
          />

          {canManage ? (
            <SettingsCard
              icon={<Sparkles size={20} />}
              title="Prepare os próximos dias"
              description="Crie uma campanha temática ou monte um antes e depois com duas fotos."
            >
              <div className="mk-plan-actions">
                <button type="button" onClick={() => setPlan({ mode: 'week', date: data.today })}>
                  Planejar minha semana
                </button>
                <button type="button" onClick={() => setPlan({ mode: 'photos', date: '' })}>
                  Montar antes e depois
                </button>
              </div>
            </SettingsCard>
          ) : null}

          <details className="mk-site">
            <summary>
              <span className="mk-site-icon" aria-hidden>
                <Globe size={20} />
              </span>
              <span className="mk-site-copy">
                <strong>Divulgue seu site</strong>
                <small>{url.replace(/^https?:\/\//, '')}</small>
              </span>
              <StatusPill tone={data.site.published ? 'on' : 'off'}>
                {data.site.published ? 'No ar' : 'Fora do ar'}
              </StatusPill>
              <ChevronDown className="mk-site-chevron" size={19} aria-hidden />
            </summary>
            <div className="mk-site-body">
              <p className="settings-muted">
                Coloque o link na bio do Instagram e mande para as clientes. Elas veem os serviços e
                agendam sozinhas.
              </p>
              <div className="mk-site-actions">
                <button
                  type="button"
                  className="mk-site-action is-main"
                  onClick={() =>
                    void navigator.clipboard?.writeText(url).then(() => {
                      setCopied(true)
                      setTimeout(() => setCopied(false), 2000)
                    })
                  }
                >
                  {copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
                  <span>{copied ? 'Copiado!' : 'Copiar link'}</span>
                </button>
                <a
                  className="mk-site-action is-whats"
                  href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Send size={18} aria-hidden />
                  <span>Enviar no WhatsApp</span>
                </a>
                {data.site.published ? (
                  <a
                    className="mk-site-action"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={18} aria-hidden />
                    <span>Ver site</span>
                  </a>
                ) : null}
                {onOpen ? (
                  <button
                    type="button"
                    className="mk-site-action"
                    onClick={() => onOpen('Vitrine e site')}
                  >
                    <Pencil size={18} aria-hidden />
                    <span>Editar site</span>
                  </button>
                ) : null}
              </div>
            </div>
          </details>

          <div className="biz-columns">
            <SettingsCard
              icon={<Cake size={20} />}
              title="Aniversariantes do mês"
              description="Um carinho no dia certo faz a cliente voltar."
              help={{
                title: 'Por que não aparece ninguém?',
                text: 'Só aparecem clientes com data de nascimento no cadastro. Você pode completar a data na ficha da cliente.',
              }}
              badge={<StatusPill tone="info">{data.birthdays.length}</StatusPill>}
            >
              {data.birthdays.length ? (
                <ContactList
                  people={data.birthdays}
                  meta={(person) =>
                    `Dia ${String((person as Person & { day: number }).day).padStart(2, '0')}`
                  }
                  message={(person) =>
                    `Feliz aniversário, ${first(person.name)}! 🎉 Todo o time do ${clinicName} deseja um dia lindo. Tem um mimo esperando por você aqui!`
                  }
                />
              ) : (
                <p className="settings-muted">
                  Ninguém faz aniversário este mês, ou as datas ainda não foram cadastradas.
                </p>
              )}
            </SettingsCard>

            <SettingsCard
              icon={<HeartHandshake size={20} />}
              title="Sentimos sua falta"
              description="Clientes que não vêm há mais de 60 dias. Uma mensagem simples costuma trazer de volta."
              badge={<StatusPill tone="info">{data.inactive.length}</StatusPill>}
            >
              {data.inactive.length ? (
                <ContactList
                  people={data.inactive}
                  meta={(person) => {
                    const last = (person as Person & { lastVisit: string | null }).lastVisit
                    return last
                      ? `Última visita em ${dateBr(last)}`
                      : 'Ainda não veio desde o cadastro'
                  }}
                  message={(person) =>
                    `Oi, ${first(person.name)}! Que saudade de você aqui no ${clinicName}. Que tal marcar um horário? ${url}`
                  }
                />
              ) : (
                <p className="settings-muted">
                  Todas as clientes vieram nos últimos 60 dias. Que ótimo!
                </p>
              )}
            </SettingsCard>
          </div>
          <p className="settings-footnote">
            Envio automático de mensagens e campanhas por e-mail: em preparação.
          </p>
        </>
      ) : null}
    </div>
  )
}
