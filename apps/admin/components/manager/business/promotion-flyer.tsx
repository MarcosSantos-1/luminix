'use client'

import { Button } from '@heroui/react'
import { CalendarRange, Copy, Pencil, Wand } from 'lucide-react'
import { useState } from 'react'
import { TextAreaField } from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { QuickModal } from '../quick-modal'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'
import {
  copyText,
  promotionState,
  promotionText,
  type Catalog,
  type Promotion,
} from './catalog-model'
import { dateBr, money } from './format'
import { apiMessage, pending, statusText, type FormatId } from './marketing-engine-model'
import { ZoomImage } from './marketing-lightbox'
import { promotionFormats, type PromotionArt } from './marketing-promotion-arts'

/** What is on sale, with old and new price (the same lines the flyer will show). */
export function promotionOffers(promotion: Promotion, data: Catalog) {
  return promotion.serviceIds.flatMap((id) => {
    const service = data.services.find((item) => item.id === id)
    if (!service || service.status !== 'active' || service.priceType === 'quote') return []
    const custom = promotion.kind === 'custom' ? promotion.prices[id] : undefined
    const price = custom ?? Math.round((service.priceCents * (100 - promotion.percent)) / 100)
    return [
      {
        id,
        name: service.name,
        minutes: service.durationMinutes,
        from: service.priceType === 'from',
        full: service.priceCents,
        price,
      },
    ]
  })
}

/** One promotion opened: everything that is on sale and the button that makes the flyer. */
export function PromotionModal({
  api,
  promotion,
  data,
  canCreate,
  arts,
  onClose,
  onEdit,
  onCreated,
}: {
  api: ClinicApi
  promotion: Promotion
  data: Catalog
  canCreate: boolean
  /** Images already made for this promotion. */
  arts: PromotionArt[]
  onClose: () => void
  onEdit?: () => void
  onCreated?: () => void
}) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID())
  const offers = promotionOffers(promotion, data)
  const state = promotionState(promotion, data.today)
  const live =
    promotion.status === 'active' && (!promotion.endsOn || promotion.endsOn >= data.today)

  const missing = promotionFormats.filter((format) => !arts.some((art) => art.format === format.id))

  async function create(formats: FormatId[]) {
    setBusy(true)
    try {
      await api.post('marketing/ai/campaigns', {
        requestKey,
        objective: 'promotion',
        promotionId: promotion.id,
        serviceId: null,
        formats,
        mode: 'integral',
        showContact: true,
        instructions: note.trim(),
      })
      showToast('Criando a imagem. Ela aparece aqui em cerca de um minuto.', 'info')
      onCreated?.()
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
    } finally {
      setRequestKey(crypto.randomUUID())
      setBusy(false)
    }
  }

  return (
    <QuickModal
      isOpen
      size="lg"
      className="mk-modal"
      onOpenChange={(open) => !open && onClose()}
      title={promotion.name}
      subtitle={`${state.label} · ${offers.length} ${offers.length === 1 ? 'serviço' : 'serviços'}`}
      footer={
        <>
          {onEdit ? (
            <Button variant="secondary" onPress={onEdit}>
              <Pencil size={15} aria-hidden /> Editar
            </Button>
          ) : null}
          <Button
            variant="secondary"
            onPress={() =>
              void copyText(promotionText(promotion, data.services)).then((ok) =>
                showToast(ok ? 'Lista copiada.' : 'Não foi possível copiar.'),
              )
            }
          >
            <Copy size={15} aria-hidden /> Copiar lista
          </Button>
          {canCreate && live && missing.length ? (
            <Button
              className="promo-flyer-go"
              isDisabled={busy || !offers.length}
              onPress={() => void create(missing.map((format) => format.id))}
            >
              <Wand size={16} aria-hidden />
              {busy
                ? 'Enviando…'
                : missing.length === promotionFormats.length
                  ? 'Criar todos os formatos'
                  : `Criar os ${missing.length} que faltam`}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="mk-form">
        <div className="promo-sheet">
          <header>
            <strong>
              {promotion.kind === 'custom' ? `até ${promotion.percent}%` : `${promotion.percent}%`}{' '}
              OFF
            </strong>
            <span>
              <CalendarRange size={14} aria-hidden /> {dateBr(promotion.startsOn)}
              {promotion.endsOn ? ` até ${dateBr(promotion.endsOn)}` : ' · sem data para acabar'}
            </span>
          </header>
          <ul>
            {offers.map((offer) => (
              <li key={offer.id}>
                <span>
                  <b>{offer.name}</b>
                  {offer.minutes ? <small>{offer.minutes} min</small> : null}
                </span>
                <span className="promo-sheet-price">
                  <s>{money(offer.full)}</s>
                  <strong>
                    {offer.from ? <small>a partir de </small> : null}
                    {money(offer.price)}
                  </strong>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <span className="mk-label">Imagens da promoção</span>
        <div className="promo-formats">
          {promotionFormats.map((format) => {
            const here = arts.filter((art) => art.format === format.id)
            const making = here.some((art) => pending(art.status))
            return (
              <section key={format.id} aria-label={format.label}>
                <header>
                  <strong>{format.label}</strong>
                  <small>
                    {making
                      ? 'Gerando…'
                      : here.length
                        ? `✓ ${here.length === 1 ? 'Já tem uma pronta' : `${here.length} prontas`}`
                        : 'Ainda não tem'}
                  </small>
                </header>
                {here.length ? (
                  <ul>
                    {here.map((art) => (
                      <li key={art.id} style={{ aspectRatio: format.ratio }}>
                        {art.thumbUrl ? (
                          <ZoomImage
                            src={art.thumbUrl}
                            full={art.imageUrl}
                            alt={`${promotion.name} · ${format.label}`}
                          />
                        ) : (
                          <span>{statusText[art.status]}</span>
                        )}
                        {art.appBanner === 'approved' && !art.archived ? <em>No app</em> : null}
                        {art.archived ? <em>Arquivado</em> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {canCreate && live ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={busy || making || !offers.length}
                    onPress={() => void create([format.id])}
                  >
                    <Wand size={14} aria-hidden /> {here.length ? 'Gerar outra' : 'Gerar'}
                  </Button>
                ) : null}
              </section>
            )
          })}
        </div>
        {canCreate && live ? (
          <>
            {offers.length > 8 ? (
              <p className="mk-muted">
                A imagem mostra os 8 primeiros e avisa que há mais {offers.length - 8}.
              </p>
            ) : null}
            <TextAreaField
              label="Algum pedido para o visual? (opcional)"
              rows={2}
              maxLength={600}
              placeholder="Ex.: clima de verão, fundo escuro, com flores"
              value={note}
              onChange={setNote}
            />
          </>
        ) : !live ? (
          <p className="mk-muted">Ative a promoção para criar a divulgação.</p>
        ) : null}
      </div>
    </QuickModal>
  )
}
