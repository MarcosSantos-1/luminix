import { formatMoney } from './format'

export type ClientVoucher = {
  id: string
  type: 'percent' | 'fixed' | 'service'
  value: number
  expiresOn: string
  serviceId: string | null
}

/** Same rule as the API (client_redeem_voucher): discounts the service, never the travel fee. */
export function voucherDiscount(voucher: ClientVoucher, baseCents: number) {
  if (voucher.type === 'service') return baseCents
  if (voucher.type === 'percent') return Math.round((baseCents * voucher.value) / 100)
  return Math.min(baseCents, voucher.value)
}

/** Her best voucher for this service on this day, if any. */
export function voucherFor(
  vouchers: ClientVoucher[],
  service: { id: string; priceType: string },
  baseCents: number,
  day: string | null,
) {
  if (service.priceType !== 'fixed' || baseCents <= 0) return null
  return (
    vouchers
      .filter(
        (item) =>
          (!day || item.expiresOn >= day.slice(0, 10)) &&
          (item.type !== 'service' || item.serviceId === service.id),
      )
      .sort((a, b) => voucherDiscount(b, baseCents) - voucherDiscount(a, baseCents))[0] ?? null
  )
}

export const voucherLabel = (voucher: ClientVoucher) =>
  voucher.type === 'service'
    ? 'Serviço grátis'
    : voucher.type === 'percent'
      ? `${voucher.value}% de desconto`
      : `${formatMoney(voucher.value)} de desconto`
