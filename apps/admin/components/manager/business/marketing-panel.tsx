'use client'

import { BadgePercent, CalendarDays, Palette, Sun, Wand } from 'lucide-react'
import { Button } from '@heroui/react'
import { useState } from 'react'
import { useSearchFocus, type SearchFocus } from '../workspace/workspace-signals'
import { publicSiteUrl } from '@/lib/public-site'
import { ToastNotice } from '@/components/ui/toast-notice'
import { useClinicApi, useClinicResource } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import { promotionState, type Catalog } from './catalog-model'
import { MarketingAiStudio, type AiKind, type AiPrefill } from './marketing-ai'
import { MarketingBrand } from './marketing-brand'
import { InstagramButton } from './instagram'
import { MarketingCampaigns } from './marketing-campaigns'
import { MarketingHome, type MarketingData } from './marketing-home'
import {
  effectiveMarketingIdentity,
  MarketingIdentityEditor,
  type MarketingBrandResource,
} from './marketing-identity'
import type { MarketingPlanRequest } from './marketing-planner'
import { MarketingStudio } from './marketing-studio'
import { PromotionsSection } from './promotions'
import './business.css'
import './marketing.css'

type MarketingTab = 'today' | 'calendar' | 'campaigns' | 'brand'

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
  /** From Serviços → "Ver em Marketing": opens Campanhas at that promotion. */
  focus?: SearchFocus | null
  tourOpen?: boolean
}) {
  const api = useClinicApi(clinicId)
  const marketing = useClinicResource<MarketingData>(api, 'marketing')
  const catalog = useClinicResource<Catalog>(api, 'catalog')
  const brand = useClinicResource<MarketingBrandResource>(api, 'marketing/brand')
  const [tab, setTab] = useState<MarketingTab>(focus?.tab === 'promotions' ? 'campaigns' : 'today')
  const [highlight, setHighlight] = useState<string>()
  const [ai, setAi] = useState<{ kind: AiKind | null; prefill?: AiPrefill } | null>(null)
  const create = (kind: AiKind | null, prefill?: AiPrefill) => setAi({ kind, prefill })
  // Calendar and seasonal campaigns used to open the manual planner: now everything is AI.
  const fromPlan = (request: MarketingPlanRequest) =>
    request.mode === 'promotion'
      ? create('campaign', {
          objective: 'promotion',
          serviceId: request.promotion.serviceIds[0],
          promotionId: request.promotion.id,
        })
      : request.theme
        ? create('campaign', { objective: 'seasonal', occasion: request.theme.slice(0, 80) })
        : create(request.mode === 'week' ? 'campaign' : 'art', {
            objective: 'booking',
            eventDate: request.date || undefined,
          })
  const [brandEditor, setBrandEditor] = useState(false)
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  useSearchFocus(focus, (query) => {
    if (focus?.tab === 'studio') {
      setTab('today')
      setRevision((value) => value + 1)
      return
    }
    if (focus?.tab !== 'promotions') return
    setTab('campaigns')
    setHighlight(query || undefined)
  })
  if (marketing.error && !marketing.data)
    return <LoadError message={marketing.error} onRetry={marketing.reload} />
  if (!marketing.data) return <SettingsSkeleton cards={3} />
  const data = marketing.data
  const canManage = brand.data?.canManage === true
  const needsBrand = !tourOpen && canManage && !brand.data?.brand.variables['marca.nome']
  const identity = effectiveMarketingIdentity(brand.data, clinicName)
  const url = publicSiteUrl(data.site.slug)

  const live = (catalog.data?.promotions ?? []).filter(
    (item) => promotionState(item, catalog.data!.today).tone !== 'off',
  ).length
  const services = (catalog.data?.services ?? [])
    .filter((service) => service.status === 'active')
    .sort((a, b) => b.bookings90d - a.bookings90d)
  const serviceNames = services.map((service) => service.name)
  const lowerNames = serviceNames.map((name) => name.toLocaleLowerCase('pt-BR'))

  const tabs = [
    ['today', Sun, 'Hoje', 0],
    ['calendar', CalendarDays, 'Calendário', 0],
    ['campaigns', BadgePercent, 'Campanhas', live],
    ['brand', Palette, 'Marca', 0],
  ] as const

  return (
    <div className="mk">
      <div className="mk-nav">
        <div role="tablist" aria-label="Marketing">
          {tabs.map(([id, Icon, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
            >
              <Icon size={17} aria-hidden />
              <span>{label}</span>
              {count ? <em title="Promoções no ar">{count}</em> : null}
            </button>
          ))}
        </div>
        {canManage ? (
          <div className="mk-nav-actions">
            <InstagramButton api={api} />
            <Button onPress={() => create(null)}>
              <Wand size={16} aria-hidden /> Criar com IA
            </Button>
          </div>
        ) : null}
      </div>

      <ToastNotice message={notice} onShown={() => setNotice('')} />

      {needsBrand && tab === 'today' ? (
        <div className="mk-invite">
          <span className="mk-invite-mark" style={{ background: identity.color }} aria-hidden>
            <Palette size={20} />
          </span>
          <span>
            <strong>Deixe as peças com a sua cara</strong>
            <small>Confira nome, cor, logo e jeito de falar. Leva um minuto.</small>
          </span>
          <Button size="sm" variant="secondary" onPress={() => setBrandEditor(true)}>
            Personalizar marca
          </Button>
        </div>
      ) : null}

      {brandEditor && brand.data ? (
        <MarketingIdentityEditor
          api={api}
          resource={brand.data}
          clinicName={clinicName}
          onClose={() => setBrandEditor(false)}
          onSaved={() => {
            setBrandEditor(false)
            brand.reload()
            setNotice('Marca salva.')
          }}
        />
      ) : null}
      {ai ? (
        <MarketingAiStudio
          api={api}
          kind={ai.kind}
          prefill={ai.prefill}
          today={data.today}
          onClose={() => setAi(null)}
          onCreated={() => {
            setAi(null)
            setRevision((value) => value + 1)
            setTab('today')
          }}
        />
      ) : null}
      {tab === 'today' ? (
        <MarketingHome
          key={revision}
          api={api}
          data={data}
          clinicName={clinicName}
          brandName={identity.name}
          color={identity.color}
          logoUrl={identity.logoUrl}
          siteUrl={url}
          canCreate={canManage}
          onAi={create}
          onOpenCalendar={() => setTab('calendar')}
          onEditSite={onOpen ? () => onOpen('Vitrine e site') : undefined}
        />
      ) : null}

      {tab === 'calendar' ? (
        <MarketingStudio
          key={revision}
          api={api}
          clinicName={clinicName}
          today={data.today}
          logoUrl={identity.logoUrl}
          onPlan={canManage ? fromPlan : undefined}
          onCreateArt={canManage ? () => create('art') : undefined}
          promotions={(catalog.data?.promotions ?? [])
            .filter((item) => item.status === 'active')
            .map(({ id, name, startsOn, endsOn }) => ({ id, name, startsOn, endsOn }))}
          onOpenPromotion={(id) => {
            setHighlight(id)
            setTab('campaigns')
          }}
          services={lowerNames}
        />
      ) : null}

      {tab === 'campaigns' ? (
        <>
          {catalog.data ? (
            <PromotionsSection
              api={api}
              data={catalog.data}
              highlightId={highlight}
              onChanged={catalog.reload}
              onCreative={
                canManage
                  ? (promotion) =>
                      create('campaign', {
                        objective: 'promotion',
                        serviceId: promotion.serviceIds[0],
                        promotionId: promotion.id,
                      })
                  : undefined
              }
            />
          ) : (
            <SettingsSkeleton cards={1} />
          )}
          <MarketingCampaigns
            today={data.today}
            color={identity.color}
            brandName={identity.name}
            onPlan={canManage ? fromPlan : undefined}
          />
        </>
      ) : null}

      {tab === 'brand' ? (
        <MarketingBrand
          key={brand.data?.brand.updatedAt ?? 'brand'}
          api={api}
          clinicName={clinicName}
          services={serviceNames}
          onEditIdentity={canManage ? () => setBrandEditor(true) : undefined}
          onSaved={brand.reload}
        />
      ) : null}
    </div>
  )
}
