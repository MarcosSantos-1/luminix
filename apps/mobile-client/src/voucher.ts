import { formatMoney } from './api'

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

export const voucherTitle = (voucher: ClientVoucher, serviceName?: string) =>
  voucher.type === 'service' ? `${serviceName ?? 'Um serviço'} grátis` : voucherLabel(voucher)

export const voucherUntil = (voucher: ClientVoucher) =>
  voucher.expiresOn.slice(0, 10).split('-').reverse().join('/')

/** Opens booking: on the voucher's own service when it pays for one. */
export const voucherHref = (voucher: ClientVoucher) =>
  voucher.serviceId
    ? (`/agendar?servico=${encodeURIComponent(voucher.serviceId)}` as const)
    : ('/servicos' as const)

/** What her vouchers do to this service: free, discounted (switched on) or only available. */
export function serviceVoucher(
  vouchers: ClientVoucher[],
  service: { id: string; priceType: string; priceCents: number; promoPriceCents?: number | null },
  active: ClientVoucher | null,
) {
  const base = service.promoPriceCents ?? service.priceCents
  if (service.priceType !== 'fixed' || base <= 0) return null
  if (vouchers.some((item) => item.type === 'service' && item.serviceId === service.id))
    return { kind: 'free' as const, cents: 0 }
  if (active) return { kind: 'discount' as const, cents: base - voucherDiscount(active, base) }
  if (vouchers.some((item) => item.type !== 'service'))
    return { kind: 'available' as const, cents: base }
  return null
}
export type ServiceVoucher = ReturnType<typeof serviceVoucher>
