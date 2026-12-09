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
import { apiMessage, type FormatId } from './marketing-engine-model'
import { Chips } from './marketing-visuals'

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

const destinations: { id: FormatId; label: string }[] = [
  { id: 'portrait', label: 'Instagram · Feed' },
  { id: 'story', label: 'Instagram · Stories' },
  { id: 'square', label: 'WhatsApp · Post' },
  { id: 'banner', label: 'Banner do app' },
]

/** One promotion opened: everything that is on sale and the button that makes the flyer. */
export function PromotionModal({
  api,
  promotion,
  data,
  canCreate,
  onClose,
  onEdit,
  onCreated,
}: {
  api: ClinicApi
  promotion: Promotion
  data: Catalog
  canCreate: boolean
  onClose: () => void
  onEdit?: () => void
  onCreated?: () => void
}) {
  const [formats, setFormats] = useState<FormatId[]>(['portrait'])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID())
  const offers = promotionOffers(promotion, data)
  const state = promotionState(promotion, data.today)
  const live =
    promotion.status === 'active' && (!promotion.endsOn || promotion.endsOn >= data.today)

  async function create() {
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
      showToast('Criando o flyer. Ele aparece em “Suas artes” em cerca de um minuto.', 'info')
      onCreated?.()
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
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
          {canCreate && live ? (
            <Button
              className="promo-flyer-go"
              isDisabled={busy || !formats.length || !offers.length}
              onPress={() => void create()}
            >
              <Wand size={16} aria-hidden /> {busy ? 'Enviando…' : 'Criar divulgação'}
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
        {canCreate && live ? (
          <>
            <span className="mk-label">O flyer junta tudo isso numa imagem. Onde vai usar?</span>
            <Chips
              label="Formatos do flyer"
              multiple
              value={formats}
              options={destinations}
              onChange={(id) =>
                setFormats((current) =>
                  current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
                )
              }
            />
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
