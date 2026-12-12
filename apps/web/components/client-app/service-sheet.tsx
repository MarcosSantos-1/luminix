'use client'

import Link from 'next/link'
import { ArrowRight, CalendarClock, Gift, ShieldCheck } from 'lucide-react'
import { durationLabel, formatMoney, priceLabel } from '../../lib/client-app/format'
import type { PublicService } from '../../lib/public-clinic'
import { Sheet, depositOf } from './ui'
import { VoucherBadge, VoucherPrice, type ServiceVoucher } from './voucher-cards'

/** The card of a service, with "Escolher horário" and "Dar de presente". Services and Agendar. */
export function ServiceSheet({
  service,
  policy,
  canGift,
  offer = null,
  onChoose,
  onClose,
}: {
  service: PublicService
  policy: Parameters<typeof depositOf>[1]
  /** The space takes payments in the app, so this service can be given as a present. */
  canGift: boolean
  /** What her voucher does to this service. */
  offer?: ServiceVoucher
  /** Already booking: picks the service in place instead of opening Agendar again. */
  onChoose?: () => void
  onClose: () => void
}) {
  return (
    <Sheet title={service.name} onClose={onClose}>
      <div className="ca-detail">
        <small>{service.category}</small>
        <VoucherBadge offer={offer} />
        {service.description && <p>{service.description}</p>}
        <dl>
          <div>
            <dt>Duração</dt>
            <dd>{durationLabel(service.durationMinutes)}</dd>
          </div>
          <div>
            <dt>Valor</dt>
            <dd>
              {offer && offer.kind !== 'available' ? (
                <VoucherPrice service={service} offer={offer} />
              ) : (
                <>
                  {service.promoPriceCents != null && service.priceType !== 'quote' && (
                    <s>{formatMoney(service.priceCents)}</s>
                  )}{' '}
                  {priceLabel(service)}
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>Reserva</dt>
            <dd>
              {service.bookingMode === 'manual_release'
                ? 'Agenda especial'
                : service.bookingMode === 'instant'
                  ? 'Confirmação na hora'
                  : 'O espaço confirma'}
            </dd>
          </div>
          {depositOf(service, policy) ? (
            <div>
              <dt>Sinal</dt>
              <dd>{formatMoney(depositOf(service, policy)!)}</dd>
            </div>
          ) : null}
        </dl>
        {service.bookingMode === 'manual_release' ? (
          <p className="ca-flag-note">
            <CalendarClock size={16} aria-hidden />
            <span>
              Serviço com agenda específica: só pode ser marcado nos dias em que o espaço abre essa
              agenda
              {service.rentalDates?.length
                ? ` (${service.rentalDates
                    .slice(0, 4)
                    .map((date) => date.slice(8, 10) + '/' + date.slice(5, 7))
                    .join(', ')}${service.rentalDates.length > 4 ? '…' : ''})`
                : ''}
              .
            </span>
          </p>
        ) : null}
        {depositOf(service, policy) ? (
          <p className="ca-flag-note is-strong">
            <ShieldCheck size={16} aria-hidden />
            <span>
              Para reservar, este serviço pede um sinal. O restante você paga no espaço, ou paga
              tudo de uma vez se preferir.
            </span>
          </p>
        ) : null}
      </div>
      {onChoose ? (
        <button type="button" className="ca-button" onClick={onChoose}>
          Escolher horário <ArrowRight size={18} aria-hidden />
        </button>
      ) : (
        <Link className="ca-button" href={`/cliente/agendar?servico=${service.id}`}>
          Escolher horário <ArrowRight size={18} aria-hidden />
        </Link>
      )}
      {canGift && service.priceType === 'fixed' && service.priceCents > 0 && (
        <Link className="ca-button ghost" href={`/cliente/presentes?servico=${service.id}`}>
          <Gift size={18} aria-hidden /> Dar de presente
        </Link>
      )}
    </Sheet>
  )
}
