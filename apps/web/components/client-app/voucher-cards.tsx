'use client'

import { Check, Gift, TicketPercent } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { effectivePrice, formatMoney, priceLabel } from '../../lib/client-app/format'
import type { PublicService } from '../../lib/public-clinic'
import {
  voucherDiscount,
  voucherLabel,
  voucherUntil,
  type ClientVoucher,
} from '../../lib/client-app/voucher'

// The discount she switched on in a list stays on while she goes on to book (this visit only).
const KEY = 'luminix:discount-voucher'
const listeners = new Set<() => void>()
const read = () => {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function useChosenDiscount(vouchers: ClientVoucher[]) {
  const id = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    read,
    () => null,
  )
  const active = vouchers.find((item) => item.id === id && item.type !== 'service') ?? null
  function toggle(next: string) {
    try {
      if (next === id) sessionStorage.removeItem(KEY)
      else sessionStorage.setItem(KEY, next)
    } catch {
      return
    }
    for (const listener of listeners) listener()
  }
  return [active, toggle] as const
}

/** What her vouchers do to this service: free, discounted (switched on) or only available. */
export function serviceVoucher(
  vouchers: ClientVoucher[],
  service: PublicService,
  active: ClientVoucher | null,
) {
  const base = effectivePrice(service)
  if (service.priceType !== 'fixed' || base <= 0) return null
  const free = vouchers.find((item) => item.type === 'service' && item.serviceId === service.id)
  if (free) return { kind: 'free' as const, cents: 0 }
  if (active) return { kind: 'discount' as const, cents: base - voucherDiscount(active, base) }
  if (vouchers.some((item) => item.type !== 'service'))
    return { kind: 'available' as const, cents: base }
  return null
}
export type ServiceVoucher = ReturnType<typeof serviceVoucher>

export function VoucherBadge({ offer }: { offer: ServiceVoucher }) {
  if (!offer) return null
  return (
    <span className="ca-voucher-badge" data-kind={offer.kind}>
      {offer.kind === 'free' ? <Gift size={12} aria-hidden /> : null}
      {offer.kind === 'free' ? (
        'Serviço grátis'
      ) : (
        <>
          <TicketPercent size={12} aria-hidden />{' '}
          {offer.kind === 'discount' ? 'Desconto aplicado' : 'Voucher disponível'}
        </>
      )}
    </span>
  )
}

/** The price with her voucher: the old one struck in red, the new one in green. */
export function VoucherPrice({
  service,
  offer,
}: {
  service: PublicService
  offer: ServiceVoucher
}) {
  if (!offer || offer.kind === 'available') return <>{priceLabel(service)}</>
  return (
    <span className="ca-voucher-price">
      <s>{formatMoney(effectivePrice(service))}</s>
      <strong>{offer.cents <= 0 ? 'Grátis' : formatMoney(offer.cents)}</strong>
    </span>
  )
}

/** One card per discount voucher, with its date: tap to switch on, tap again to switch off. */
export function VoucherCards({
  vouchers,
  active,
  onToggle,
}: {
  vouchers: ClientVoucher[]
  active: ClientVoucher | null
  onToggle: (id: string) => void
}) {
  const discounts = vouchers.filter((item) => item.type !== 'service')
  if (!discounts.length) return null
  return (
    <div className="ca-voucher-cards">
      {discounts.map((voucher) => {
        const on = active?.id === voucher.id
        return (
          <button
            key={voucher.id}
            type="button"
            className="ca-voucher-card"
            aria-pressed={on}
            onClick={() => onToggle(voucher.id)}
          >
            <span className="ca-voucher-icon" aria-hidden>
              {on ? <Check size={20} /> : <TicketPercent size={20} />}
            </span>
            <span className="ca-voucher-copy">
              <strong>{voucherLabel(voucher)}</strong>
              <small>Válido até {voucherUntil(voucher)}</small>
            </span>
            <em>{on ? 'Aplicado' : 'Usar desconto'}</em>
          </button>
        )
      })}
    </div>
  )
}
